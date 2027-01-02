// What only a certificate has in Record (rt-104): its version, when it runs out, whether the certificate itself is on
// file, and the group of one giver. Whatever is said to be missing comes from missing.ts.
import type { FactRow } from "../api.ts";
import { addForHref, recordHref, waitingCardHref } from "../route.ts";
import { CARD_WORDS, CERT_FORM_WORDS, versionWords, whichVersionWords } from "./card-words.ts";
import { certificateKeep } from "./certificate-form.ts";
import { expiryWords, formatShortDate } from "./dates.ts";
import { missing } from "./missing.ts";
import type { Opened } from "./Page.tsx";

const upper = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

type Which = NonNullable<FactRow["whichVersion"]>;

/** Where the question which version it is, is answered: on its card in Waiting. */
export const whichVersionHref = (which: Which): string => (which.card === null ? "#/waiting" : waitingCardHref(which.card));

/** The version, or the question which one it is. `named`: "Version 2", where no column says so. */
export function VersionCell({ fact, mirror, named = false }: { fact: FactRow; mirror: boolean; named?: boolean }) {
  const { version, certificateSeen: seen, whichVersion: which } = fact;
  if (which) {
    const asked = whichVersionWords(which.versions);
    return mirror ? <strong>{asked}</strong> : <a className="lk rec-which" href={whichVersionHref(which)}>{asked}</a>;
  }
  if (version) return <>{named ? versionWords(version) : version}</>;
  return <>{named ? upper(missing(seen?.version, "version") ?? "") : missing(seen?.version, "cell")}</>;
}

export function RunsOutCell({ fact }: { fact: FactRow }) {
  const to = fact.to ?? fact.validTo;
  if (!to || to === "going") return <>{missing(fact.presence?.end, "cell")}</>;
  if (!expiryWords(to).startsWith("ran out")) return <>{formatShortDate(to)}</>;
  return (
    <span className="rec-ranout">
      <span className="rec-past">
        <i className="rec-dia" aria-hidden="true" />
        Ran out
      </span>{" "}
      <span>{formatShortDate(to)}</span>
    </span>
  );
}

export const earnedWords = (fact: FactRow): string => {
  const from = fact.from ?? fact.validFrom;
  return from ? formatShortDate(from) : (missing(fact.presence?.start, "cell") ?? "");
};

/** How many sources, or that it is the owner's own word; and under it, where that is so, that the certificate itself is not there. */
export function CertificateSources({ fact, short = false }: { fact: FactRow; /** "2 sources", without what is said of the paper. */ short?: boolean }) {
  const n = fact.sources ?? 0;
  const count = n ? (short ? `${n.toLocaleString("en")} ${n === 1 ? "source" : "sources"}` : n.toLocaleString("en")) : missing(fact.presence?.sources, fact.confirmed ? "ownWordCell" : "cell");
  const paper = short ? null : missing(fact.certificateSeen?.paper, "paper");
  return (
    <>
      {count}
      {paper && <span className="rec-no-paper"> {paper}</span>}
    </>
  );
}

/** Its giver and version in a narrow list, where no column says them. */
export function certificateSub(fact: FactRow, inGroup: boolean): string {
  const words = [
    inGroup ? null : (fact.issuer ?? missing(fact.certificateSeen?.issuer, "giver")),
    fact.whichVersion ? whichVersionWords(fact.whichVersion.versions) : fact.version ? versionWords(fact.version) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return upper(words);
}

export interface GiverGroup {
  /** The giver's name, folded: one giver is one group however its name is written. */
  key: string;
  giver: string;
  rows: FactRow[];
}

const GROUP_FROM = 3;
const giverKey = (giver: string): string => giver.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? giver;

/** Givers with three certificates or more stand as groups, in order of their name; the others stand alone, in the order given. */
export function byGiver(rows: readonly FactRow[]): { groups: GiverGroup[]; alone: FactRow[] } {
  const all = new Map<string, GiverGroup>();
  for (const row of rows) {
    if (!row.issuer) continue;
    const key = giverKey(row.issuer);
    const group = all.get(key);
    if (group) group.rows.push(row);
    else all.set(key, { key, giver: row.issuer, rows: [row] });
  }
  const groups = [...all.values()].filter((group) => group.rows.length >= GROUP_FROM).sort((a, b) => a.giver.localeCompare(b.giver, "en"));
  const grouped = new Set(groups.flatMap((group) => group.rows));
  return { groups, alone: rows.filter((row) => !grouped.has(row)) };
}

/** The groups the owner closed, by giver: kept until the window is loaded again, and written nowhere. */
export const closedGivers = new Set<string>();

export function GiverHead({ group, open, controls, onToggle, buttonRef, className }: { group: GiverGroup; open: boolean; controls: string; onToggle: () => void; buttonRef: (el: HTMLButtonElement | null) => void; className?: string }) {
  return (
    <button ref={buttonRef} type="button" className={`rec-group-btn mo-press${className ? ` ${className}` : ""}`} aria-expanded={open} aria-controls={open ? controls : undefined} onClick={onToggle}>
      <svg className="rec-group-ic" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
        <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="rec-group-name">{group.giver}</span>{" "}
      <span className="rec-group-count">{group.rows.length.toLocaleString("en")} certificates</span>
    </button>
  );
}

/** The last line of "Where it is written" on a certificate's page: null where the certificate itself is there. */
export function CertificatePaper({ opened, canAnswer }: { opened: Opened; canAnswer: boolean }) {
  const paper = opened.head?.certificate?.seen.paper;
  const words = missing(paper, "paper");
  if (!words) return null;
  return (
    <p className="pg-paper">
      <span>{words}</span>
      {paper === "none" && canAnswer && (
        <>
          {" "}
          <a className="lk mo-press" href={addForHref(opened.fact.id)} aria-label={`${CARD_WORDS.addIt}: ${opened.fact.name}`}>
            {CARD_WORDS.addIt}
          </a>{" "}
          <button
            type="button"
            className="lk mo-press pg-nopaper"
            onClick={() => {
              certificateKeep.open();
              location.hash = recordHref({ view: "certificates" });
            }}
          >
            {CERT_FORM_WORDS.noPaper}
          </button>
        </>
      )}
    </p>
  );
}
