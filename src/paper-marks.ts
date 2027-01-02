// What the owner calls a paper: "My resume" or a website, kept beside the twin (hardly-shown.json, story ap-29). The
// only place on record that says a paper is a resume. A name or a heading never does: unknown is not a resume.
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

export const MARKS_FILE = "hardly-shown.json";
const DOCUMENT_LINK = /^sosia:document\/(\d+)$/;

/** The owner's marks of this twin, by document id. A file that is missing or cannot be read marks nothing. */
export function paperMarks(db: DatabaseSync): Map<number, "site" | "resume"> {
  const out = new Map<number, "site" | "resume">();
  try {
    const main = (db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>).find((row) => row.name === "main")?.file;
    if (!main) return out;
    const { public: marks } = JSON.parse(fs.readFileSync(path.join(path.dirname(main), MARKS_FILE), "utf8")) as { public?: Record<string, unknown> };
    for (const [link, as] of Object.entries(marks ?? {})) {
      const match = DOCUMENT_LINK.exec(link);
      if (match && (as === "site" || as === "resume")) out.set(Number(match[1]), as);
    }
  } catch {
    // Nothing is marked.
  }
  return out;
}
