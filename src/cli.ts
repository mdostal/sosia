#!/usr/bin/env node
import { parseArgs } from "node:util";

import { openTwin, twinHome } from "./home.ts";
import { importGigradar } from "./import-gigradar.ts";
import { find, open, prove, status } from "./twin.ts";

const USAGE = `sosia import gigradar --db <gigs.db> --owner "<name>" [--owner "<other spelling>"]
sosia find <words> [--kind fact|evidence|recording]
sosia open <link>
sosia prove <skill>
sosia status
sosia mcp

The twin lives in SOSIA_HOME.`;

async function main(): Promise<unknown> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { db: { type: "string" }, owner: { type: "string", multiple: true }, kind: { type: "string" } } });
  const [command, ...rest] = positionals;
  const home = twinHome();
  const text = rest.join(" ");
  if (command === "mcp") return (await import("./mcp.ts")).serve(home);
  if (command === "import" && rest[0] === "gigradar" && values.db) return importGigradar({ source: values.db, home, ownerNames: values.owner ?? [] });
  const reads: Record<string, (db: ReturnType<typeof openTwin>) => unknown> = {
    find: (db) => {
      const { kind } = values;
      if (kind !== undefined && kind !== "fact" && kind !== "evidence" && kind !== "recording") throw new Error(`Unknown kind: ${kind}`);
      return find(db, text, kind ? { kind } : {});
    },
    open: (db) => open(db, text) ?? "Nothing is stored under that link",
    prove: (db) => prove(db, text),
    status,
  };
  const read = command ? reads[command] : undefined;
  if (!read || (command !== "status" && !text)) {
    process.exitCode = 2;
    return USAGE;
  }
  const db = openTwin(home);
  try {
    return read(db);
  } finally {
    db.close();
  }
}

main().then(
  (result) => {
    if (result !== undefined) console.log(typeof result === "string" ? result : JSON.stringify(result, null, 2));
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
