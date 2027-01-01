// The owner's model reads everything that was loaded (rt-24). Made-up twins,
// made-up documents and a scripted model only.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeDemo } from "../demo.ts";
import { makeOwnTwin } from "../first-run.ts";
import { forget } from "../forget.ts";
import { openTwin } from "../home.ts";
import { loadFolders } from "../load.ts";
import { AT_ONCE, FAILS_IN_A_ROW, readAll } from "../material/read-all.ts";
import { readDocument } from "../material/suggest.ts";
import { ModelError, type ModelClient, type ModelErrorCode } from "../model/client.ts";
import { addDocument, listSuggestions, MirrorError, write } from "../record.ts";
import { takeLock } from "../lock.ts";
import { setMeta } from "../home.ts";

let root: string;
let home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-read-all-"));
  home = path.join(root, "twin");
  makeOwnTwin(home, "Alex Rivera");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const add = (n: number, text = `Alex threw pot number ${n} on the wheel.`): number => addDocument(home, { name: `paper-${n}.txt`, text }).id;
const db = <T>(work: (twin: ReturnType<typeof openTwin>) => T): T => { const twin = openTwin(home); try { return work(twin); } finally { twin.close(); } };
const waiting = (): number => db((twin) => listSuggestions(twin, "waiting").length);
const confirmed = (): number => db((twin) => (twin.prepare("SELECT COUNT(*) AS n FROM career_nodes WHERE confirmation_state = 'owner_confirmed'").get() as { n: number }).n);

/** Answers by what it is shown, so the order of three at once does not matter. */
function reader(opts: { fail?: (prompt: string, nth: number) => ModelErrorCode | null; answer?: (n: string) => string; before?: () => void } = {}): ModelClient & { asked: string[]; most: number } {
  const asked: string[] = [];
  let now = 0;
  const model = {
    model: "scripted", asked, most: 0,
    async ask(prompt: string, { signal }: { signal?: AbortSignal } = {}): Promise<string> {
      asked.push(prompt);
      now += 1;
      model.most = Math.max(model.most, now);
      await new Promise((resolve) => setTimeout(resolve, 5));
      now -= 1;
      if (signal?.aborted) throw new ModelError("failed", "Stopped.");
      opts.before?.();
      const code = opts.fail?.(prompt, asked.length);
      if (code) throw new ModelError(code, `Failed with ${code}.`);
      const passage = /Alex threw pot number (\d+) on the wheel\./.exec(prompt);
      const n = passage?.[1] ?? "none";
      return opts.answer?.(n) ?? JSON.stringify({ suggestions: passage ? [{ do: "fact", kind: "skill", name: `Pottery ${n}`, passage: passage[0] }] : [] });
    },
  };
  return model as never;
}

describe("reading everything that was loaded", () => {
  it("reads each document once, a few at a time, and confirms nothing", async () => {
    for (let n = 0; n < 7; n += 1) add(n);
    const before = confirmed();
    const model = reader();
    const report = await readAll(home, model);
    expect(report).toMatchObject({ read: 7, suggested: 7, failed: 0, left: 0, questionsLeft: 0, stopped: null });
    expect(model.asked).toHaveLength(7);
    expect(model.most).toBe(AT_ONCE);
    expect(waiting()).toBe(7);
    expect(confirmed()).toBe(before);

    const again = reader();
    expect(await readAll(home, again)).toMatchObject({ read: 0, left: 0, passedOver: { readBefore: 7 } });
    expect(again.asked).toEqual([]);
  });

  it("without a model sends nothing, stores nothing and says how much there is", async () => {
    add(1);
    add(2, `${"A long page about clay.\n".repeat(3000)}`);
    const report = await readAll(home, null);
    expect(report).toMatchObject({ read: 0, left: 2 });
    expect(report.questionsLeft).toBeGreaterThan(2);
    expect(waiting()).toBe(0);
  });

  it("asks about the same text once, and not about copies or a LinkedIn export", async () => {
    add(1);
    addDocument(home, { name: "again.txt", text: "Alex threw   pot number 1 on the wheel.\n\n" });
    const copy = add(2);
    write(home, (twin) => {
      const { hash } = twin.prepare("SELECT hash FROM documents WHERE id = ?").get(copy) as { hash: string };
      const original = twin.prepare("SELECT hash FROM documents ORDER BY id").get() as { hash: string };
      setMeta(twin, `gigradar-copy:${hash}`, original.hash);
    });
    const folder = path.join(root, "export");
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, "Skills.csv"), "Name\nGlazing\n");
    await loadFolders(home, { folders: [folder] });
    const model = reader();
    expect(await readAll(home, model)).toMatchObject({ read: 1, passedOver: { readBefore: 0, same: 1, copies: 1, byCode: 1 } });
    expect(model.asked).toHaveLength(1);
  });

  it("counts what was read by hand, and forgets that with the document", async () => {
    const id = add(1);
    await readDocument(home, id, reader());
    expect(await readAll(home, null)).toMatchObject({ left: 0, passedOver: { readBefore: 1 } });
    forget(home, `sosia:document/${id}`);
    expect(db((twin) => twin.prepare("SELECT key FROM twin_meta WHERE key LIKE 'read-by-model:%'").all())).toEqual([]);
  });

  it("asks again about an answer it could not understand", async () => {
    add(1);
    expect(await readAll(home, reader({ answer: () => "I would rather talk." }))).toMatchObject({ read: 0, unclear: 1, left: 1 });
    expect(await readAll(home, reader())).toMatchObject({ read: 1, suggested: 1, left: 0 });
  });

  it("stops when the model is used up, and goes on with the rest", async () => {
    for (let n = 0; n < 9; n += 1) add(n);
    const model = reader({ fail: (_prompt, nth) => (nth > 4 ? "too_many" : null) });
    const first = await readAll(home, model);
    expect(first.stopped).toBe("Failed with too_many.");
    expect(first.read).toBeGreaterThan(0);
    expect(first.left).toBe(9 - first.read);
    expect(model.asked.length).toBeLessThan(9);
    const second = await readAll(home, reader());
    expect(second).toMatchObject({ read: first.left, left: 0, stopped: null });
    expect(waiting()).toBe(9);
  });

  it("goes past one failure, but not past several in a row", async () => {
    for (let n = 0; n < 12; n += 1) add(n);
    const one = await readAll(home, reader({ fail: (prompt) => (prompt.includes("number 5 ") ? "failed" : null) }));
    expect(one).toMatchObject({ read: 11, failed: 1, left: 1, stopped: null });
    for (let n = 20; n < 32; n += 1) add(n);
    const model = reader({ fail: () => "failed" });
    const none = await readAll(home, model);
    expect(none.stopped).toBe("Failed with failed.");
    expect(model.asked.length).toBeLessThanOrEqual(FAILS_IN_A_ROW + AT_ONCE);
  });

  it("takes at most as many as asked for, and stops on a signal", async () => {
    for (let n = 0; n < 6; n += 1) add(n);
    expect(await readAll(home, reader(), { max: 2 })).toMatchObject({ read: 2, left: 4, stopped: null });
    const ac = new AbortController();
    const report = await readAll(home, reader({ before: () => ac.abort() }), { signal: ac.signal });
    expect(report.stopped).toBe("The reading was stopped.");
    expect(report.left).toBeGreaterThan(0);
  });

  it("asks again later when the twin was busy or the document is gone", async () => {
    const id = add(1);
    const release: Array<() => void> = [];
    const busy = await readAll(home, reader({ before: () => release.push(takeLock(home, "backup")) }));
    release.forEach((done) => done());
    expect(busy).toMatchObject({ read: 0, failed: 1, left: 1 });
    expect(await readAll(home, reader())).toMatchObject({ read: 1, left: 0 });
    forget(home, `sosia:document/${id}`);
    for (let n = 10; n < 10 + AT_ONCE + 1; n += 1) add(n);
    const last = db((twin) => (twin.prepare("SELECT MAX(id) AS id FROM documents").get() as { id: number }).id);
    let gone = false;
    const report = await readAll(home, reader({ before: () => { if (!gone) { gone = true; forget(home, `sosia:document/${last}`); } } }));
    expect(report).toMatchObject({ read: AT_ONCE, left: 0, failed: 0, questionsLeft: 0 });
  });

  it("writes nothing of a document that was forgotten while it was read, also when the next one got its number", async () => {
    const id = add(1, "Alex threw pot number 1 on the wheel.\nSecret Kiln, 2019");
    const answer = JSON.stringify({ suggestions: [{ do: "fact", kind: "role", name: "Potter", employer: "Secret Kiln", from: "2019", summary: "From the forgotten one", passage: "Alex threw pot number 1 on the wheel." }] });
    let done = false;
    const swap = (): void => {
      if (done) return;
      done = true;
      forget(home, `sosia:document/${id}`);
      expect(add(1)).toBe(id);
    };
    const report = await readAll(home, reader({ before: swap, answer: () => answer }));
    expect(report).toMatchObject({ read: 0, suggested: 0, dropped: 0, left: 0, questionsLeft: 0 });
    expect(waiting()).toBe(0);
    expect(await readAll(home, null)).toMatchObject({ left: 1, passedOver: { readBefore: 0 } });
  });

  it("sends no further part of a document that was forgotten", async () => {
    const id = add(1, "A long page about clay.\n".repeat(3000));
    const model = reader({ before: () => { if (model.asked.length === 1) forget(home, `sosia:document/${id}`); }, answer: () => "Nothing I can say." });
    expect(await readAll(home, model)).toMatchObject({ read: 0, unclear: 0, left: 0, questionsLeft: 0 });
    expect(model.asked).toHaveLength(1);
  });

  it("groups versions of the same web page into one family as close, and still reads a different page", async () => {
    const page = (n: number, url: string): void => write(home, (twin) => {
      const { hash } = twin.prepare("SELECT hash FROM documents WHERE name = ?").get(`paper-${n}.txt`) as { hash: string };
      setMeta(twin, `page-url:${hash}`, url);
    });
    add(1);
    page(1, "https://example.com/bio");
    addDocument(home, { name: "copy.txt", text: "Alex threw  pot number 1 on the wheel.\n" });
    expect(await readAll(home, reader())).toMatchObject({ read: 1, passedOver: { same: 1, close: 0 } });
    // Another snapshot of the same web page belongs to the same family (`familiesOf`) and is counted in `close`.
    add(2);
    page(2, "https://example.com/bio");
    expect(await readAll(home, reader())).toMatchObject({ read: 0, passedOver: { readBefore: 1, same: 1, close: 1 } });
    // A page at a different address is a separate family and is read.
    add(3);
    page(3, "https://example.com/work");
    expect(await readAll(home, reader())).toMatchObject({ read: 1, suggested: 1, passedOver: { close: 1 } });
  });

  it("orders work papers first and reads only the longest of each close family", async () => {
    const base = [
      "Alex Rivera - Resume",
      "Work Experience",
      "Master Potter at Kiln Works (2018 - 2024)",
      "Built the stoneware reduction kiln and maintained digital pyrometer logs across twelve workshop firings.",
      "Designed ash glaze recipes for tableware lines delivered to coastal restaurants and regional galleries.",
      "Trained four apprentice potters on wheel centering, clay wedging, and safe gas burner calibration.",
      "Skills: Stoneware, Ash Glaze, Reduction Firing, Wheel Throwing, Kiln Maintenance.",
    ];
    addDocument(home, { name: "errand-list.txt", text: "Buy grog, sponges, and wooden ribs from the supply shed." });
    addDocument(home, { name: "resume-short.txt", text: base.join("\n") });
    addDocument(home, {
      name: "resume-long.txt",
      text: [...base, "Additional exhibition at Harbour Craft Hall in 2023 showing twenty stoneware bowls."].join("\n"),
    });
    const asked: string[] = [];
    const model: ModelClient = {
      model: "scripted",
      async ask(prompt) {
        const m = /^The document is called:\s*(.+)$/m.exec(prompt);
        if (m) asked.push(m[1]!.trim());
        return JSON.stringify({ suggestions: [] });
      },
    };
    const report = await readAll(home, model);
    expect(report).toMatchObject({ read: 2, left: 0, passedOver: { close: 1 } });
    expect(asked).toContain("resume-long.txt");
    expect(asked).not.toContain("resume-short.txt");
    expect(asked.indexOf("resume-long.txt")).toBeLessThan(asked.indexOf("errand-list.txt"));
  });

  it("refuses a mirror before anything is sent", async () => {
    const mirror = path.join(root, "mirror");
    makeDemo({ home: mirror, mode: "mirror" });
    const model = reader();
    await expect(readAll(mirror, model)).rejects.toThrow(MirrorError);
    expect(model.asked).toEqual([]);
  });
});

it("sosia read --look says how much there is, and without a model says to choose one", () => {
  add(1);
  const cli = (...more: string[]): string => execFileSync(process.execPath, [path.resolve("src/cli.ts"), "read", "--home", home, ...more], { encoding: "utf8", stdio: "pipe" });
  expect(JSON.parse(cli("--look"))).toMatchObject({ read: 0, left: 1, questionsLeft: 1 });
  expect(() => cli()).toThrow("No model is chosen yet");
  expect(() => cli("--max", "0")).toThrow("sosia read");
});
