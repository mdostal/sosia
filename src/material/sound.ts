// Local sound becomes timed, unclaimed passages. Heavy work belongs to the
// sound worker; only the final rename and database writes take sosia.lock.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { backupLetsGo } from "../automatic-backup.ts";
import { openTwin } from "../home.ts";
import { metadataOf, reindexRecording } from "../index-recordings.ts";
import { keptOut, namesOf, write } from "../record.ts";
import { ForgottenError } from "../choices.ts";
import { parseTranscript, recordingPrint, sameCall, writeTranscript, type Turn } from "../recordings.ts";
import { checkSoundStop, soundKnown, soundPosition, pendingSound, discardSound, unreadableSound, SoundRefused, dropProgress, soundHash, soundQueue, SoundChanged, SoundError, speechTools, unchanged, inspectSound, transcribeSound, type Media, trackSound, stageSoundArchive } from "./sound-worker.ts";
import type { DatabaseSync } from "node:sqlite";

export const SOUND = new Set([".opus", ".m4a", ".mp3", ".wav", ".mp4", ".mov", ".mkv", ".webm"]);
const words = (text: string) => text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
function agrees(body: string, turns: Turn[]): boolean {
  // Conservative: at least twelve words, the entire available opening (up
  // to sixty words), in the same order. Uncertain matches stay separate.
  const a = words(turns.filter(t => (t.atSeconds ?? 0) < 300).map(t => t.text).join(" ")).slice(0, 60);
  const b = words(parseTranscript(body).map(t => t.text).join(" ")).slice(0, a.length);
  return a.length >= 12 && a.length === b.length && a.every((word, i) => word === b[i]);
}
function existing(db: DatabaseSync, media: Media, turns: Turn[]): number | undefined {
  const exact = db.prepare("SELECT id FROM episodes WHERE source='transcript' AND external_id=?").get(media.hash);
  if (exact) return Number(exact.id);
  const attached = db.prepare("SELECT id, metadata FROM episodes WHERE source='circleback'").all();
  const sameHash = attached.find(row => metadataOf(String(row.metadata)).audioHash === media.hash);
  if (sameHash) return Number(sameHash.id);
  const rows = db.prepare(`SELECT id, occurred_at, metadata, body FROM episodes WHERE source='circleback'
    AND file_path IS NULL AND abs(julianday(occurred_at)-julianday(?)) <= 1.001/86400`).all(media.date);
  const matches = rows.filter(row => !metadataOf(String(row.metadata)).audioHash
    && sameCall(String(row.occurred_at), metadataOf(String(row.metadata)).durationSeconds, media)
    && agrees(String(row.body), turns));
  return matches.length === 1 ? Number(matches[0]!.id) : undefined;
}

export interface SoundOptions {
  signal?: AbortSignal;
  allowed?: () => boolean;
}
export function addSound(home: string, file: string, stat: fs.Stats, archive: boolean, now: string, opts: SoundOptions = {}) {
  file = path.resolve(file);
  return soundQueue(home, async () => {
    let hash: string | undefined;
    let work: string | undefined;
    let published: string | undefined;
    const marker = pendingSound(home, file);
    const allowed = () => { if (opts.allowed && !opts.allowed()) throw new SoundRefused(); };
    try {
      allowed();
      soundKnown(null);
      soundPosition(file, 0);
      unchanged(file, stat);
      hash = await soundHash(file);
      trackSound(home, file, stat, archive, hash);
      keptOut(home, "recording", [hash, recordingPrint("transcript", hash)]);
      const tools = speechTools(home);
      const media = await inspectSound(file, stat, hash, tools);
      work = fs.mkdtempSync(path.join(home, ".decode-" + process.pid + "-"));
      fs.chmodSync(work, 0o700);
      const reader = openTwin(home);
      let known: number | undefined;
      try { known = existing(reader, media, []); } finally { reader.close(); }
      const turns = known ? [] : await transcribeSound(home, file, stat, media, work, tools, () => {
        allowed();
        keptOut(home, "recording", [hash!, recordingPrint("transcript", hash!)]);
      });
      const body = writeTranscript(turns);
      const content = createHash("sha256").update(body).digest("hex");
      const staged = archive ? await stageSoundArchive(file, work) : null;
      unchanged(file, stat);
      if (await soundHash(file) !== hash) throw new SoundChanged();
      unchanged(file, stat);
      checkSoundStop();
      allowed();
      keptOut(home, "recording", [hash, content, recordingPrint("transcript", hash)]);
      await backupLetsGo(home);
      checkSoundStop();
      unchanged(file, stat);
      const result = write(home, db => {
        keptOut(home, "recording", [hash!, content, recordingPrint("transcript", hash!)]);
        allowed();
        const found = existing(db, media, turns);
        if (!found && !turns.length) throw new SoundChanged();
        const id = found ?? Number(db.prepare(`INSERT INTO episodes
          (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
          VALUES ('transcript', ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(hash!, media.date, path.basename(file),
            JSON.stringify(turns.map(turn => turn.speaker)), body, JSON.stringify({ localMedia: true, durationSeconds: media.duration }), content, now, now).lastInsertRowid);
        const row = db.prepare("SELECT metadata, file_path FROM episodes WHERE id=?").get(id)!;
        db.prepare("UPDATE episodes SET metadata=? WHERE id=?").run(JSON.stringify({ ...metadataOf(String(row.metadata)), audioHash: hash }), id);
        if (archive && !row.file_path) {
          const kept = hash + path.extname(file).toLowerCase();
          const dir = path.join(home, "files");
          fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
          const destination = path.join(dir, kept);
          if (!fs.existsSync(destination)) {
            fs.renameSync(staged!, destination);
            published = destination;
          }
          db.prepare("UPDATE episodes SET file_path=? WHERE id=?").run(kept, id);
        }
        const { held } = reindexRecording(db, id, namesOf(db));
        return { id, added: !found, held, link: "sosia:recording/" + id };
      });
      published = undefined; // The database committed; later cleanup must not remove its archive.
      dropProgress(home, hash);
      fs.rmSync(marker, { force: true });
      return result;
    } catch (error) {
      if (published) fs.rmSync(published, { force: true });
      if (error instanceof SoundChanged || error instanceof ForgottenError
        || (error instanceof SoundError && !error.retryable)
        || unreadableSound(error)) {
        dropProgress(home, hash);
        discardSound(home, marker);
      }
      throw error;
    } finally {
      if (work) fs.rmSync(work, { recursive: true, force: true });
    }
  }, opts.signal);
}
