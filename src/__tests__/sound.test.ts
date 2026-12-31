import { Session } from "../app/launch.ts";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { addFolder, syncIntake, finishIntakeRead } from "../intake.ts";
import { nameSpeaker } from "../record.ts";
import { open } from "../twin.ts";
import { startServer } from "../app/server.ts";

let root: string, home: string, folder: string, db: DatabaseSync;
function tool(name: string, code: string) {
  fs.writeFileSync(path.join(root, name), "#!/bin/sh\n" + code, { mode: 0o700 });
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sound-"));
  home = path.join(root, "twin");
  makeDemo({ home });
  db = new DatabaseSync(twinDbPath(home));
  folder = path.join(root, "calls");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "call.mov"), "made up");
  addFolder(home, folder, "recordings");
  vi.stubEnv("PATH", root + path.delimiter + process.env.PATH);
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  tool("ffprobe", `echo '{"streams":[{"codec_type":"audio"}],"format":{"duration":"65","tags":{"creation_time":"2026-06-01T11:00:00Z"}}}'`);
  tool("ffmpeg", 'for out do :; done; printf "%064d" 0 > "$out"');
  tool("whisper-cli", `while [ "$1" != "-of" ]; do [ "$#" -gt 0 ] || exit 1; shift; done
echo '{"transcription":[{"offsets":{"from":7200},"text":"Glass kiln"},{"offsets":{"from":12000},"text":"New clay"}]}' > "$2.json"`);
});
afterEach(() => {
  db.close();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

it("opens at the second and only counts a passage explicitly chosen, even with a matching alias", async () => {
  db.prepare("UPDATE twin_meta SET value = ? WHERE key = 'owner_names'").run('["Voice 1"]');
  const [one] = (await syncIntake(home)).added;
  expect(one?.held).toBe("owner's voice not named");
  const turns = () => db.prepare("SELECT own FROM passages WHERE recording_id=? ORDER BY seq").all(one!.id!);
  expect(turns()).toEqual([{ own: 0 }, { own: 0 }]);
  nameSpeaker(home, one!.id!, "Voice 1");
  expect(turns()).toEqual([{ own: 1 }, { own: 0 }]);
  expect(open(db, one!.link + "#t=7")).toMatchObject({ turns: [expect.objectContaining({ at: "0:07", here: true, text: "Glass kiln" }), expect.anything()] });
  expect(fs.existsSync(path.join(folder, "call.mov"))).toBe(true);
});

it("requires speech content before matching Circleback", async () => {
  fs.unlinkSync(path.join(home, "speech.bin"));
  db.exec(`UPDATE episodes SET occurred_at='2026-06-01T11:00:00Z', metadata='{"durationSeconds":65}' WHERE id=1`);
  expect((await syncIntake(home)).failed[0]?.why).toContain("speech.bin");
});

it("reports a missing model and retries all formats without changing the originals", async () => {
  for (const ext of ["opus","m4a","mp3","wav","MP4","mkv","webm"]) fs.writeFileSync(path.join(folder, "call."+ext), ext);
  fs.unlinkSync(path.join(home, "speech.bin"));
  const wait = await syncIntake(home);
  expect(wait.failed).toHaveLength(8);
  expect(wait.failed[0]?.why).toMatch(/speech.bin/);
  fs.writeFileSync(path.join(home, "speech.bin"), "local");
  expect((await syncIntake(home)).added).toHaveLength(8);
});

it("resumes at the next five minutes on reopening and archives only by choice", async () => {
  addFolder(home, folder, "archive");
  tool("ffprobe", `echo '{"streams":[{"codec_type":"audio"}],"format":{"duration":"365"}}'`);
  tool("ffmpeg", `echo "$@" >> "${root}/runs"
for out do :; done

printf "%064d" 0 > "$out"`);
  const originalWhisper = fs.readFileSync(path.join(root, "whisper-cli"), "utf8");
  tool("whisper-cli", `test -e "${root}/once" && exit 1
touch "${root}/once"
${originalWhisper}`);
  expect((await syncIntake(home)).failed).toHaveLength(1);
  fs.writeFileSync(path.join(root, "whisper-cli"), originalWhisper);
  tool("ffmpeg", `echo "$@" >> "${root}/runs"; for out do :; done; printf "%064d" 0 > "$out"`);
  const server = await startServer({ home, session: new Session(), demoHome: path.join(root, "demo") });
  await finishIntakeRead(home);
  await server.close();
  const runs = fs.readFileSync(path.join(root, "runs"), "utf8").trim().split("\n");
  expect(runs).toHaveLength(3);
  expect(runs[2]).toContain("-ss 300");
  const row = db.prepare("SELECT id, file_path FROM episodes WHERE title='call.mov'").get()!;
  expect(fs.readFileSync(path.join(home, "files", String(row.file_path)), "utf8")).toBe("made up");
  expect(db.prepare("SELECT at_seconds FROM passages WHERE recording_id=? ORDER BY seq").all(row.id!)).toEqual([7,12,307,312].map(at_seconds => ({ at_seconds })));
});

it("keeps private speech held after naming and does not merge a different length", async () => {
  db.exec(`UPDATE episodes SET occurred_at='2026-06-01T11:00:00Z', metadata='{"durationSeconds":105}' WHERE id=1`);
  fs.renameSync(path.join(folder, "call.mov"), path.join(folder, "biopsy.mov"));
  const [one] = (await syncIntake(home)).added;
  expect(one).toMatchObject({ added: true, held: "may be private" });
  expect(nameSpeaker(home, one!.id!, "Voice 1")).toMatchObject({ held: "may be private", searchable: 0 });
  expect((await syncIntake(home)).unchanged).toBe(1);
});
