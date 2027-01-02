// What came after an answer and went in because of it (rt-83): a job that went to the firm the owner said is the same, a
// version, another title or stay. When the answer is taken back, what passes took in of it waits again, so nothing stays
// where its own papers do not put it. Only ids leave this file, never a word of a paper.
import type { DatabaseSync } from "node:sqlite";

import { employerCore, type QuestionAnswerRow } from "./card-questions.ts";
import { certificateNameKey, certificateVersionBase } from "./certificates.ts";
import { titleRelation, type TitleClaim } from "./conflicts.ts";
import { careerNodeKey, type CareerNodeKind } from "./graph/index.ts";
import type { Change, SuggestionRow } from "./record.ts";
import { normalizedDates, splitGluedRole } from "./suggestion-identity.ts";

type Row = Pick<SuggestionRow, "id" | "what" | "sources">;
/** One claim, by what it names: a job at a firm, a firm, a certificate, and with a tie the thing that is tied to it. */
interface Named { kind: CareerNodeKind; name: string; firm: string | null; from?: string | undefined; to?: string | undefined; tied?: string }

function namedIn(row: Row): Named[] {
  const own = JSON.parse(row.what) as Change, told = (JSON.parse(row.sources ?? "[]") as Array<{ change?: Change }>).flatMap((one) => one.change ?? []);
  return (told.length ? told : [own]).flatMap((one): Named[] => {
    const change = normalizedDates(one);
    const at = change.do === "fact" ? change : change.do === "tie" ? { ...change.to, employer: change.to.employer ?? change.employer } : null;
    if (!at) return [];
    const glued = at.kind === "role" && !at.employer ? splitGluedRole(at.name) : null;
    const firm = at.kind === "employer" ? at.name : at.employer ?? glued?.employer ?? null;
    return [{ kind: at.kind, name: glued?.title ?? at.name, firm, ...(change.do === "fact" ? { from: change.from, to: change.to } : {}), ...(change.do === "tie" ? { tied: careerNodeKey(change.kind, change.name) } : {}) }];
  });
}

const firmOf = (one: Named): string => (one.firm ? employerCore(one.firm) : "");
const versionless = (name: string): string => certificateVersionBase(name) ?? certificateNameKey(name);
const claim = (one: Named, source: string, end = true): TitleClaim => ({ title: one.name, source, ...(one.from ? { from: one.from } : {}), ...(one.to && end ? { to: one.to } : {}) });
/** Whether two things at one firm would be asked about together, or go together without a word, also while an end is open. */
function oneStay(asked: Named, later: Named): boolean {
  if (asked.kind !== later.kind || firmOf(asked) !== firmOf(later)) return false;
  if (careerNodeKey(asked.kind, asked.name) === careerNodeKey(later.kind, later.name)) return true;
  return asked.kind === "role" && later.tied === undefined && [true, false].some((end) => titleRelation(claim(asked, "asked", end), claim(later, "later", end)) !== "promotion");
}

/** Whether what is named later went where it did because of an answer on what was asked. */
function because(kind: QuestionAnswerRow["kind"], asked: readonly Named[], later: Named): boolean {
  if (kind === "employer_spelling") return firmOf(later) !== "" && asked.some((one) => firmOf(one) === firmOf(later));
  if (kind === "version") return later.kind === "certification" && asked.some((one) => one.kind === later.kind && versionless(one.name) === versionless(later.name));
  if (kind === "which_stay") return later.tied !== undefined && asked.some((one) => one.tied === later.tied && one.kind === later.kind && careerNodeKey("role", one.name) === careerNodeKey("role", later.name) && firmOf(one) === firmOf(later));
  return asked.some((one) => oneStay(one, later));
}

const ROWS = "SELECT id, what, sources FROM suggestions";
/** What was asked about: the lines of the question, and the fact on file it was beside. */
function askedIn(db: DatabaseSync, answer: QuestionAnswerRow): Named[] {
  const asked = (db.prepare(`${ROWS} WHERE id IN (SELECT value FROM json_each(?))`).all(answer.suggestion_ids) as unknown as Row[]).flatMap(namedIn);
  const fact = db.prepare("SELECT kind, name, valid_from, valid_to FROM career_nodes WHERE 'node:' || id = ?").get(answer.about ?? "") as { kind: CareerNodeKind; name: string; valid_from: string | null; valid_to: string | null } | undefined;
  if (!fact) return asked;
  const firm = fact.kind === "employer" ? fact.name : asked.find((one) => one.firm)?.firm ?? null;
  return [...asked, { kind: fact.kind, name: (fact.kind === "role" && splitGluedRole(fact.name)?.title) || fact.name, firm, from: fact.valid_from ?? undefined, to: fact.valid_to ?? undefined }];
}

/** The suggestions that passes took in since an answer, and because of it. `own`: the facts the answer itself is about. */
export function cameWith(db: DatabaseSync, answer: QuestionAnswerRow, own: readonly number[]): number[] {
  const asked = askedIn(db, answer);
  const rows = db
    .prepare(
      `SELECT s.id, s.what, s.sources FROM suggestions s WHERE s.state = 'yes' AND s.accepted_by = 'auto' AND s.id IN (
         SELECT l.suggestion_id FROM auto_accepts a JOIN auto_accept_suggestions l ON l.accept_id = a.id
         WHERE a.state = 'active' AND a.accepted_at >= ? AND a.target NOT IN (SELECT 'node:' || value FROM json_each(?))) ORDER BY s.id`,
    )
    .all(answer.answered_at, JSON.stringify(own)) as unknown as Row[];
  return rows.filter((row) => namedIn(row).some((one) => because(answer.kind, asked, one))).map((row) => Number(row.id));
}

/** Whether the owner said yes, since an answer on a firm's name, to something at that firm under a name for which `known` is false. */
export function yesSince(db: DatabaseSync, answer: QuestionAnswerRow, known: (key: string) => boolean): boolean {
  const asked = askedIn(db, answer);
  const rows = db.prepare(`${ROWS} WHERE state = 'yes' AND accepted_by IS NOT 'auto' AND decided_at >= ?`).all(answer.answered_at) as unknown as Row[];
  return rows.some((row) => namedIn(row).some((one) => because("employer_spelling", asked, one) && !known(careerNodeKey("employer", one.firm!))));
}

/**
 * Of facts that passes took in, those that went in with an answer of the owner's: a year, a name, one job or two, the firm.
 * What was on file before they answered did not, whatever the answer changed of it.
 */
export function withAnswer(db: DatabaseSync, facts: readonly number[]): Set<number> {
  const found = new Set<number>();
  if (!facts.length || !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'question_answers'").get()) return found;
  const wanted = new Set(facts), firms = new Map<string, string>();
  const since = db.prepare("SELECT COALESCE((SELECT MIN(accepted_at) FROM auto_accepts WHERE target = 'node:' || n.id AND state = 'active'), created_at) AS at FROM career_nodes n WHERE id = ?");
  const wentIn = new Map(facts.map((fact) => [fact, (since.get(fact) as { at: string } | undefined)?.at ?? ""]));
  for (const row of db.prepare("SELECT * FROM question_answers WHERE state = 'answered' AND answer <> 'unknown'").all() as unknown as QuestionAnswerRow[]) {
    const undo = JSON.parse(row.undo ?? "{}") as { taken?: number[]; pair?: unknown };
    if (undo.pair) continue;
    for (const fact of undo.taken ?? []) if (wanted.has(fact)) found.add(fact);
    const about = row.about?.startsWith("node:") ? Number(row.about.slice("node:".length)) : undefined;
    if (about !== undefined && wanted.has(about) && wentIn.get(about)! >= row.answered_at) found.add(about);
    if (row.kind === "employer_spelling" && row.answer !== "other") for (const one of askedIn(db, row)) if (one.firm && !(firms.get(firmOf(one))! <= row.answered_at)) firms.set(firmOf(one), row.answered_at);
  }
  if (!firms.size) return found;
  // The firm they named, and a job there whose own papers write the firm another way.
  const at = db.prepare("SELECT id, name, key FROM career_nodes WHERE kind = 'employer' AND (id = ? OR id IN (SELECT to_id FROM career_edges WHERE from_id = ? AND invalidated_at IS NULL))");
  const lines = db.prepare("SELECT s.id, s.what, s.sources FROM suggestions s JOIN auto_accept_suggestions l ON l.suggestion_id = s.id JOIN auto_accepts a ON a.id = l.accept_id WHERE a.target = ? AND a.state = 'active'");
  for (const fact of wanted) {
    const firm = found.has(fact) ? undefined : (at.all(fact, fact) as Array<{ id: number; name: string; key: string }>).find((one) => firms.get(employerCore(one.name))! <= wentIn.get(fact)!);
    if (firm && (firm.id === fact || (lines.all(`node:${fact}`) as unknown as Row[]).some((row) => namedIn(row).some((one) => one.firm !== null && careerNodeKey("employer", one.firm) !== firm.key)))) found.add(fact);
  }
  return found;
}
