// Turns a stored transcript into passages, and decides whose words they are
// and whether the recording may be searched at all.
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
