// What the /api/hardly-shown routes answer (src/app/routes/hardly-shown.ts).
import type { Moment } from "../api.ts";

/** A public source: a LinkedIn export, a website, or a resume (hardly-shown.ts). */
export interface PublicSourceRef {
  link: string;
  kind: "linkedin" | "site" | "resume";
  name: string;
}

/** A strong skill a public source on file leaves out: what backs it, and where it is missing. */
export interface HiddenSkill {
  link: string;
  name: string;
  proof: number;
  level: string | null;
  moments: Moment[];
  sources: number;
  shownIn: PublicSourceRef[];
  missingFrom: PublicSourceRef[];
}

/** A word that comes up in many of the owner's sources and is not on file as a skill. Never a fact until the yes. */
export interface FrequentWord {
  word: string;
  sources: number;
  from: { link: string; passage: string };
  state: "new" | "waiting";
}

/** GET /api/hardly-shown: both lists. With no public source on file, `known` is false: it cannot know yet. */
export interface HardlyShown {
  known: boolean;
  say: string | null;
  offer: { label: string; to: string } | null;
  rule: string;
  publicSources: PublicSourceRef[];
  skills: HiddenSkill[];
  words: FrequentWord[];
  documents: Array<{ link: string; name: string; as: "site" | "resume" | null }>;
}
