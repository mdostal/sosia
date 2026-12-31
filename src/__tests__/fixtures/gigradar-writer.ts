import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { FEED_FORMAT, type Feed } from "../../material/gigradar-profile.ts";
const hashOf = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
function chmodOwner(file: string, mode: number): void {
  fs.chmodSync(file, mode);
}

/** Writes the folder GigRadar hands over: the directory 0700, every file 0600. */
export function writeForSosia(dir: string, feed: Feed): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodOwner(dir, 0o700);
  const files = feed.files.map((file) => ({ ...file, hash: hashOf(file.bytes ?? file.text!) }));
  const manifest = {
    format: FEED_FORMAT,
    writtenAt: feed.writtenAt ?? new Date().toISOString(),
    files: files.map((file) => ({ hash: file.hash, name: file.name, kind: file.kind, ...(file.copyOf ? { copyOf: file.copyOf } : {}) })),
    recordings: (feed.recordings ?? []).map((recording) => recording.id),
  };
  const writeFile = (name: string, body: string | Uint8Array): void => {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    chmodOwner(path.dirname(file), 0o700);
    fs.writeFileSync(file, body, { mode: 0o600 });
    chmodOwner(file, 0o600);
  };
  writeFile("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);
  writeFile("profile.json", `${JSON.stringify({ roles: feed.roles, items: feed.items ?? [] }, null, 2)}\n`);
  for (const file of files) writeFile(path.join("files", file.hash), file.bytes ?? file.text!);
  for (const recording of feed.recordings ?? []) {
    writeFile(path.join("recordings", `${recording.id}.json`), `${JSON.stringify({ id: recording.id, title: recording.title, text: recording.text, at: recording.at ?? null })}\n`);
  }
  chmodOwner(dir, 0o700);
  return dir;
}
