// Synthetic hostile text; child deadlines prevent regression from hanging Vitest.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { expect, it } from "vitest";
const run = promisify(execFile);
const mail = new URL("../material/mail.ts", import.meta.url).href;
const recordings = new URL("../recordings.ts", import.meta.url).href;
async function bounded(script: string) {
  const { stdout } = await run(process.execPath, ["--input-type=module", "-e", `import {readMail} from ${JSON.stringify(mail)}; import {readTranscript} from ${JSON.stringify(recordings)}; ${script}`], { timeout: 2000, maxBuffer: 4096 });
  return JSON.parse(stdout);
}
it("mail sender handles repeated unclosed address brackets promptly", async () => {
  expect(await bounded('const m=readMail(Buffer.from(`From: ${"<".repeat(150000)}\\n\\nBody`)); console.log(JSON.stringify([m.fromName.length,m.fromAddress,m.text]));')).toEqual([150000, null, "Body"]);
});
it("mail bare sender handles many at signs and an invalid tail promptly", async () => {
  expect(await bounded('const m=readMail(Buffer.from(`From: ${"@".repeat(150000)} x\\n\\nBody`)); console.log(JSON.stringify([m.fromName.length,m.fromAddress,m.text]));')).toEqual([150002, null, "Body"]);
});
it("mail identifiers handle repeated unclosed brackets promptly", async () => {
  expect(await bounded('const m=readMail(Buffer.from(`From: Dana <dana@example.test>\\nMessage-ID: ${"<".repeat(150000)}\\nReferences: ${"<".repeat(150000)}\\n\\nBody`)); console.log(JSON.stringify([m.messageId,m.thread,m.text]));')).toEqual([null, null, "Body"]);
});
it("transcript voice recognition handles long incomplete speaker markup promptly", async () => {
  expect(await bounded('console.log(JSON.stringify(readTranscript(`<v${" ".repeat(150000)}x`)));')).toEqual([]);
});
it.each(["Dana: Kept\n", "<v Dana>"])("transcript strips tags promptly after %j", async (prefix) => {
  expect(await bounded(`const t=readTranscript(${JSON.stringify(prefix)}+"<".repeat(150000)); console.log(JSON.stringify(t.map(x=>[x.speaker,x.text.length])));`)).toEqual([["Dana", 150000 + (prefix.startsWith("Dana:") ? 5 : 0)]]);
});
it("transcript refuses a voice tag with no speaker name", async () => {
  expect(await bounded('console.log(JSON.stringify(readTranscript("<v >Unknown words")));')).toEqual([]);
});
