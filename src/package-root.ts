// Where the program's own files are: the folder with its package.json. Found by
// walking up, so it is the same whether Sosia runs from src/ (node src/cli.ts)
// or from the compiled dist/src/ an npm install gets.
import fs from "node:fs";
import path from "node:path";

function findRoot(from: string): string {
  for (let dir = from; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    if (path.dirname(dir) === dir) throw new Error(`no package.json above ${from}`);
  }
}

export const PACKAGE_ROOT = findRoot(import.meta.dirname);

/** ".ts" when running from source, ".js" when compiled: for a file named at run time (a worker, a child process). */
export const OWN_EXT = path.extname(import.meta.filename);
