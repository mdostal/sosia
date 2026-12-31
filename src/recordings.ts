// Turns a stored transcript into passages, and decides whose words they are
// and whether the recording may be searched at all.
import { createHash } from "node:crypto";

import { INTERVIEW } from "./interview/kept.ts";

/** The sources whose recordings are checked on the way in and have their turns stored (index-recordings.ts). */
export const CHECKED_SOURCES = ["circleback", "transcript", INTERVIEW] as const;

export interface Turn {
  atSeconds: number | null;
  speaker: string;
  text: string;
}

const TURN = /^- (?:\[(\d+(?::\d{2}){1,2})\] )?\*\*(.+?):\*\*\s*(.*)$/;

const seconds = (stamp: string): number => stamp.split(":").reduce((total, part) => total * 60 + Number(part), 0);

/** The spoken turns under the "Transcript" heading. Text on following lines belongs to the turn above it. */
export function parseTranscript(body: string): Turn[] {
  const heading = /^##\s+Transcript\s*$/m.exec(body);
  if (!heading) return [];
  const turns: Turn[] = [];
  for (const line of body.slice(heading.index + heading[0].length).split("\n")) {
    if (/^#{1,2}\s/.test(line)) break;
    const match = TURN.exec(line);
    if (match) turns.push({ atSeconds: match[1] ? seconds(match[1]) : null, speaker: match[2]!.trim(), text: match[3]!.trim() });
    else if (line.trim() && turns.length) turns[turns.length - 1]!.text += ` ${line.trim()}`;
  }
  return turns.filter((turn) => turn.text);
}

const fold = (name: string): string => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Exact names only. "Speaker 1", or a first name shared with a guest, is not the owner until the owner says so. */
export function isOwner(speaker: string, ownerNames: readonly string[]): boolean {
  return ownerNames.some((name) => fold(name) === fold(speaker));
}

const PRIVATE_SIGNS =
  /\b(diagnos(?:is|ed|es)|biops(?:y|ies)|chemo(?:therapy)?|oncolog(?:y|ist)|hospice|surgeon|prescri(?:bed|ption)|therapist|pediatrician|custody|divorce|social security number)\b/i;

export const looksPrivate = (text: string): boolean => PRIVATE_SIGNS.test(text);

/**
 * Why a recording waits for the owner, or null when it may be searched.
 * Wrongly holding one costs a question; wrongly indexing one can leak.
 */
export function holdReason(title: string, turns: readonly Turn[], ownerNames: readonly string[]): string | null {
  if (!turns.length) return "no transcript";
  if (looksPrivate(title) || turns.some((turn) => looksPrivate(turn.text))) return "may be private";
  if (!turns.some((turn) => isOwner(turn.speaker, ownerNames))) return "owner's voice not named";
  return null;
}

const STAMP = String.raw`(\d{1,2}(?::\d{2}){1,2})(?:[.,]\d+)?`;
/** `[00:12] Speaker: words`, `00:12 Speaker: words` or `Speaker: words`. A speaker is a short name, never a sentence. */
const PLAIN_TURN = new RegExp(String.raw`^(?:\[?${STAMP}\]?\s+)?([\p{L}\p{N}][\p{L}\p{N} .'’()-]{0,39}?):\s+(.+)$`, "u");
/** A WebVTT or SRT cue's times. */
const CUE = new RegExp(String.raw`^${STAMP}\s+-->\s+${STAMP}`);
/** A WebVTT voice: `<v Speaker>words`, with or without `</v>` at its end. */
const VOICE_START = /^<v(?:\.[^\s>]+)?\s/;
function voiceOf(line: string): { speaker: string; text: string } | null {
  const start = VOICE_START.exec(line);
  if (!start) return null;
  const end = line.indexOf(">", start[0].length);
  if (end < 0) return null;
  const speaker = line.slice(start[0].length, end).trim();
  return speaker ? { speaker, text: line.slice(end + 1).replace(/<\/v>$/, "") } : null;
}

function stripTags(text: string): string {
  const parts: string[] = [];
  let at = 0;
  for (;;) {
    const start = text.indexOf("<", at);
    if (start < 0) { parts.push(text.slice(at)); break; }
    const end = text.indexOf(">", start + 1);
    if (end < 0) { parts.push(text.slice(at)); break; }
    parts.push(text.slice(at, start));
    if (end === start + 1) parts.push("<>");
    at = end + 1;
  }
  return parts.join("");
}

/**
 * The turns of a transcript the owner adds, whatever program wrote it: the
 * stored form (`- [mm:ss] **Speaker:** words`), lines of `Speaker: words`
 * with or without a time, or WebVTT and SRT captions. Lines without a
 * speaker belong to the turn above. Empty when there are no speakers at all.
 */
export function readTranscript(text: string): Turn[] {
  const body = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const stored = parseTranscript(/^##\s+Transcript\s*$/m.test(body) ? body : `## Transcript\n${body}`);
  if (stored.length) return stored;
  const turns: Turn[] = [];
  let at: number | null = null;
  let last: Turn | null = null;
  const add = (speaker: string, words: string) => {
    if (last && last.speaker === speaker && last.atSeconds === at) last.text += ` ${words}`;
    else turns.push((last = { atSeconds: at, speaker, text: words }));
  };
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line || line === "WEBVTT" || /^(NOTE|STYLE|REGION)\b/.test(line) || /^\d+$/.test(line)) continue;
    const cue = CUE.exec(line);
    if (cue) {
      at = seconds(cue[1]!);
      last = turns[turns.length - 1] ?? null;
      continue;
    }
    const voice = voiceOf(line);
    if (voice) {
      add(voice.speaker, stripTags(voice.text).trim());
      continue;
    }
    const turn = PLAIN_TURN.exec(line);
    if (turn && !/^https?$/i.test(turn[2]!)) {
      if (turn[1]) at = seconds(turn[1]);
      last = null;
      add(turn[2]!.trim(), turn[3]!.trim());
      continue;
    }
    if (last) last.text += ` ${stripTags(line)}`;
  }
  return turns.filter((turn) => turn.text.trim()).map((turn) => ({ ...turn, text: turn.text.trim() }));
}

const stampOf = (at: number): string => {
  const [h, m, s] = [Math.floor(at / 3600), Math.floor((at % 3600) / 60), Math.floor(at % 60)];
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

/** Turns in the stored form parseTranscript reads back. */
export function writeTranscript(turns: readonly Turn[]): string {
  return ["## Transcript", ...turns.map((turn) => `- ${turn.atSeconds === null ? "" : `[${stampOf(turn.atSeconds)}] `}**${turn.speaker.replaceAll("*", "")}:** ${turn.text.replace(/\s+/g, " ")}`)].join("\n");
}

/** The print a recording is known by wherever it comes from (so-16): its program and its id there. */
export function recordingPrint(source: string, externalId: string): string {
  return createHash("sha256").update(`recording\0${source}\0${externalId}`).digest("hex");
}

/** Circleback gives the start and the full length in seconds. A last
 * utterance isn't a length. Allow a second for container rounding. */
export function sameCall(start: string, duration: unknown, media: { date: string; duration: number }): boolean {
  return typeof duration === "number" && duration > 0 &&
    Math.abs(Date.parse(start) - Date.parse(media.date)) <= 1000 &&
    Math.abs(duration - media.duration) <= 1;
}
