// The prints Sosia can make of made-up values, for tests that look for them in files.
import { dateChoice } from "../date-choice.ts";
import { datesPrint } from "../card-questions.ts";
import { piecePrint } from "../gone-pieces.ts";
import { careerNodeKey, type CareerNodeKind } from "../graph/index.ts";
import { valuePrint } from "../join-fill.ts";
import { factPrint, printsOf } from "../sides.ts";

export interface Values { kinds: readonly CareerNodeKind[]; names: readonly string[]; summaries?: readonly string[]; dates?: readonly string[]; others?: readonly string[]; facts?: readonly number[] }

/** Every print of a summary or a date of these, and of the names with them. A name by itself is not in it. */
export function printsOfValues({ kinds, names, summaries = [], dates = [], others = [], facts = [] }: Values): string[] {
  const years = [...new Set(dates.map((date) => date.slice(0, 4)))], beside = [...new Set(others.map((date) => date.slice(0, 4)))];
  return [
    ...summaries.flatMap((summary) => [valuePrint(summary), piecePrint("sosia:owner", summary), ...kinds.flatMap((kind) => names.flatMap((name) => [name, careerNodeKey(kind, name)].flatMap((one) => printsOf(factPrint(kind, one, summary)))))]),
    ...dates.map(valuePrint),
    ...years.flatMap((year) => [dateChoice({ from: true, to: false }, `${year}|`), ...facts.flatMap((fact) => beside.map((other) => datesPrint(`node:${fact}`, [year, other], [])))]),
  ];
}
/** The prints of a name by itself, as a mark and as the memory of a thing the owner typed keep them. */
export const printsOfName = (kind: CareerNodeKind, name: string): string[] => [piecePrint("sosia:owner", name), ...[name, careerNodeKey(kind, name)].flatMap((one) => printsOf(factPrint(kind, one, null)))];
