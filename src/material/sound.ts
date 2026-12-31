// A local decoder and whisper.cpp. Only private scratch files cross the
// process boundary. Neither a model name nor a URL is resolved online.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { openTwin } from "../home.ts";
import { metadataOf, reindexRecording } from "../index-recordings.ts";
import { keptOut, namesOf, write } from "../record.ts";
import { recordingPrint, sameCall, writeTranscript, type Turn } from "../recordings.ts";
import { ReadError } from "./read.ts";
import type { DatabaseSync } from "node:sqlite";

export const SOUND = new Set([".opus", ".m4a", ".mp3", ".wav", ".mp4", ".mov", ".mkv", ".webm"]);
const run = promisify(execFile);
const chunk = 300;
const input = ["-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "ogg,mov,mp4,m4a,3gp,3g2,mj2,mp3,wav,matroska,webm"];

async function local(program: string, args: string[]) {
  try {
    return (await run(program, args, { timeout: 1800000, maxBuffer: 1024 * 1024, windowsHide: true })).stdout;
  } catch (error) {
    throw new ReadError((error as NodeJS.ErrnoException).code === "ENOENT"
      ? `Waiting for ${program}. Install it on this computer and read again.`
      : `${program} could not read this recording. Read again to retry.`);
  }
}

interface Media { date: string; duration: number; hash: string }
async function inspect(file: string, stat: fs.Stats): Promise<Media> {
  const info = await local("ffprobe", [...input, "-show_entries", "format=duration:format_tags=creation_time", "-of", "json", file]);
  const format = JSON.parse(info).format;
  const duration = Number(format?.duration);
  if (!Number.isFinite(duration) || duration <= 0) throw new ReadError("Cannot tell how long this recording is.");
  const start = Date.parse(format.tags?.creation_time);
  const hash = createHash("sha256");
  for await (const bytes of fs.createReadStream(file)) hash.update(bytes);
  return { date: Number.isFinite(start) ? new Date(start).toISOString() : stat.mtime.toISOString(), duration, hash: hash.digest("hex") };
}

function existing(db: DatabaseSync, media: Media): number | undefined {
  const exact = db.prepare("SELECT id FROM episodes WHERE source='transcript' AND external_id=?").get(media.hash);
  if (exact) return Number(exact.id);
  const rows = db.prepare(`SELECT id, occurred_at, metadata FROM episodes WHERE source = 'circleback'
    AND abs(julianday(occurred_at)-julianday(?)) <= 1.001/86400`).all(media.date);
  const matches = rows.filter(row => sameCall(String(row.occurred_at), metadataOf(String(row.metadata)).durationSeconds, media));
  return matches.length === 1 ? Number(matches[0]!.id) : undefined;
}

async function transcribe(home: string, file: string, media: Media, progress: string): Promise<Turn[]> {
  const model = path.join(home, "speech.bin");
  if (!fs.statSync(model, { throwIfNoEntry: false })?.isFile()) {
    throw new ReadError("Waiting for a local speech model. Put a whisper.cpp model named speech.bin in the twin folder and read again.");
  }
  const state: { next: number; turns: Turn[] } = fs.existsSync(progress)
    ? JSON.parse(fs.readFileSync(progress, "utf8")) : { next: 0, turns: [] };
  const work = fs.mkdtempSync(path.join(home, ".decode-"));
  const wav = path.join(work, "audio.wav");
  const out = path.join(work, "words");
  try {
    for (let at = state.next; at < media.duration; at += chunk) {
      await local("ffmpeg", [...input, "-nostdin", "-y", "-ss", String(at), "-i", file, "-t", String(chunk), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
      await local("whisper-cli", ["-m", model, "-f", wav, "-l", "auto", "-t", "2", "-oj", "-of", out]);
      const result = JSON.parse(fs.readFileSync(out + ".json", "utf8"));
      fs.unlinkSync(out + ".json");
      for (const segment of result.transcription) {
        const ms = segment.offsets.from;
        const text = segment.text.trim();
        if (!text) continue;
        if (!Number.isFinite(ms) || ms < 0 || ms >= chunk * 1000) throw new ReadError("Missing or invalid speech time.");
        state.turns.push({ atSeconds: at + Math.floor(ms / 1000), speaker: "Voice " + (state.turns.length + 1), text });
      }
      state.next = at + chunk;
      fs.writeFileSync(progress + ".part", JSON.stringify(state), { mode: 0o600 });
      fs.renameSync(progress + ".part", progress);
    }
    if (!state.turns.length) {
      fs.rmSync(progress, { force: true });
      throw new ReadError("No speech found in this recording.");
    }
    return state.turns;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export async function addSound(home: string, file: string, stat: fs.Stats, archive: boolean, now: string) {
  const media = await inspect(file, stat).catch(error => {
    if (error instanceof ReadError && !fs.existsSync(path.join(home, "speech.bin"))) {
      throw new ReadError(error.message + " A local whisper.cpp speech model (speech.bin) is also missing.");
    }
    throw error;
  });
  const { hash, date, duration } = media;
  keptOut(home, "recording", [hash, recordingPrint("transcript", hash)]);
  const progress = path.join(home, ".speech-" + hash + ".json");
  const reader = openTwin(home);
  let known;
  try { known = existing(reader, media); } finally { reader.close(); }
  const turns = known ? [] : await transcribe(home, file, media, progress);
  const current = fs.lstatSync(file);
  if (!current.isFile() || current.size !== stat.size || current.mtimeMs !== stat.mtimeMs) throw new ReadError("Recording changed. Read again.");
  const body = writeTranscript(turns);
  const content = createHash("sha256").update(body).digest("hex");
  keptOut(home, "recording", [hash, content, recordingPrint("transcript", hash)]);
  const result = write(home, db => {
    const found = existing(db, media);
    if (!found && !turns.length) throw new ReadError("Recording changed. Read again.");
    const id = found ?? Number(db.prepare(`INSERT INTO episodes
      (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at)
      VALUES ('transcript', ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(hash, date, path.basename(file),
        JSON.stringify(turns.map(turn => turn.speaker)), body, JSON.stringify({ localMedia: true, durationSeconds: duration }), content, now, now).lastInsertRowid);
    if (archive && !db.prepare("SELECT file_path FROM episodes WHERE id=?").get(id)?.file_path) {
      const kept = hash + path.extname(file).toLowerCase();
      const dir = path.join(home, "files");
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const target = path.join(dir, kept);
      fs.copyFileSync(file, target + ".part");
      fs.chmodSync(target + ".part", 0o600);
      fs.renameSync(target + ".part", target);
      db.prepare("UPDATE episodes SET file_path=? WHERE id=?").run(kept, id);
    }
    const { held } = reindexRecording(db, id, namesOf(db));
    return { id, added: !found, held, link: "sosia:recording/" + id };
  });
  fs.rmSync(progress, { force: true });
  return result;
}
