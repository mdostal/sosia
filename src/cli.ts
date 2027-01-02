#!/usr/bin/env node
import { privateFolder } from "./private-folder.ts";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

import { AUTO_LEVELS, autoLog, type AutoLevel, lookAuto, runAuto, setAuto, takeAgain, undoAuto, writeLessons } from "./auto-accept.ts";
import { LEFT_OUT, makeBackup, restoreBackup, unfinishedRestores } from "./backup.ts";
import { compareScores, doorAnswer, readCases, runCheck, type Scores } from "./check.ts";
import { demoHome, makeDemo } from "./demo.ts";
import { forget, whatGoes } from "./forget.ts";
import { openTwin, twinDbPath, twinHome } from "./home.ts";
import { importGigradar, importGigradarHourly } from "./import-gigradar.ts";
import { readGigradarFeed } from "./material/gigradar-profile.ts";
import { addFolder, allowFolder, FOLDER_KINDS, type FolderKind, readIntake, refuseFolder, removeFolder, syncIntake } from "./intake.ts";
import { formatShareableReport, loadFolders } from "./load.ts";
import { readAll } from "./material/read-all.ts";
import { claudeClient } from "./model/claude-here.ts";
import { modelClient } from "./model/client.ts";
import { readModel } from "./model/config.ts";
import { addRepository, notMe, readRepositories, removeRepository, sayMe, syncRepositories } from "./repositories.ts";
import { undoStoppedWrites } from "./stopped-writes.ts";
import { followHolds } from "./writing-holds.ts";
import { addWriting, dropBoilerplate, KINDS, listWriting, openWriting, ownerSays, recheck, writingStatus, type WritingInput } from "./writing.ts";
import { checkAddress, layerFile, meaningClient, meaningFor, meaningOff, MeaningError, readMeaning, search, syncMeaning, useMeaning } from "./meaning.ts";
import { makeCopy, planCopy, setAbout } from "./public-copy.ts";
import { saySince, setLifeMark } from "./record.ts";
import { openChoices, setSideAsks } from "./choices.ts";
import { switchBack, switchCheck, switchNow, switchOver, switchState } from "./switch.ts";
import { bears, named, open, prove, resumeFacts, status } from "./twin.ts";
import { addDeckFile, cardCounts } from "./voice/cards.ts";
import { openVoice } from "./voice/store.ts";
import { upgradeBack } from "./upgrade-back.ts";
import { twinFormat, upgradeTwin } from "./upgrade.ts";
import { installedVersion, look, readUpdateKey, setUpdates, updatesOn } from "./app/update.ts";

const USAGE = `sosia import gigradar --db <gigs.db> --owner "<name>" [--owner "<other spelling>"]
sosia feed <folder>   reads a GigRadar export (gigradar export --for-sosia) and empties the folder; nothing in it is confirmed
sosia find <words> [--kind fact|evidence|recording]   by words, and by meaning when the instance is set
sosia meaning use <address> [--token-file <file>]   search by meaning through Sosia's own Mnemosyne instance on this computer
sosia meaning off | sync | status | layers   layers prints the layer file to install the instance with
sosia open <link>
sosia prove <skill>
sosia named <text>     the skills a text (a job listing) names, each as prove gives it
sosia resume <text>    the facts behind a resume for a text (a job listing): what it names and the work behind it
sosia bears <skill>    the transferable experience that bears on one skill or domain, with the owner's reason; never direct
sosia status
sosia life <id> work|outside|both|clear   the owner's mark on that fact, never guessed
sosia since <id> <words>|clear   the owner's own words for since when, with the date checked apart from last use
sosia side-asks <id> work|outside|clear   what a side is about; its name says nothing. While not said, what is outside work only stays out
sosia check [--cases <file>] [--save]   the held-back answers check; the set is <home>/held-back.json, --save keeps the scores as the baseline
sosia demo [--home <empty folder>] [--mode own|mirror]   makes a twin of a made-up person to try things on
sosia writing add        reads one JSON piece per line: {source, id, kind, writtenAt, title, text, thread}
sosia writing status
sosia writing list       every piece, with its link (sosia:writing/<n>), not its words
sosia forget <link> [--yes] [--leave <file>]   says what goes with a document, recording or piece of writing; --yes removes it from
                         the record, the index, the files, the chats, the training set and this folder's backups, and keeps it out; --leave goes on without a damaged copy it names
sosia auto look [--level careful|wide] | log   what automatic acceptance would take in, or its switch and what it took in; stores nothing
sosia auto on | off | run [--level careful|wide]   turn automatic acceptance on or off, or run one pass
sosia auto undo | again --line <id> | --pass <id> | --all   take back what a pass took in, or take it in again
sosia auto lessons       writes what you said of lines taken in automatically to <home>/auto-lessons.jsonl, as ids and no name
sosia voice cards add <file>   reads a deck of cards once (as training/voice.py cards writes it), prints counts only,
                         and deletes the file once voice.db has it
sosia public             what a public copy would hold, what stays out, the other people it names, and how each copy made stands
sosia public write <print> [--to <file>]   writes the copy you said yes to, its print from "sosia public"; <home>/public.db by default.
                         It is only written: Sosia sends it nowhere. A website reads it; the twin stays on this computer
sosia public name | offers | reach <words>   what the copy says about you: your name, what you offer, how to reach you
sosia writing say <own|held> [--kind <kind>] [--reason <reason>]   records the owner's decision
sosia intake list | sync   the folders new material is read from, and the ones never read; sync takes what is new in them
sosia intake add <folder> [--kind any|recordings|archive|documents|mail] | remove <folder>   names a folder to read, or stops reading it
sosia intake refuse <folder> | allow <folder>   a folder never read, nor anything under it, whatever else is named
sosia load <folder...> [--look] [--copies <folder>] [--corrections <folder>] [--keep <file name>] [--leave-out <name-or-folder>] [--leave-out-file <file>] [--share]   loads a lot at once, resumes after stop, never says yes for the owner; --look stores nothing, --share prints counts only with no names
sosia read [--look] [--max <number>]   your model reads every document it has not read yet and suggests what it finds, for your yes; stop it any time, it goes on
                         where it was; --look sends nothing and says how many questions that is
sosia repo list | sync   the repositories the owner's commits are read from; sync suggests the skills their newest commits show
sosia repo add <folder> [--label <name>] | remove <folder>   names a repository on this computer, and what the twin calls it
sosia repo me <email> | not-me <email>   says which commit author is the owner, in every repository, or takes it back
sosia update [check|on|off]   looks for a new release, or turns looking on or off
sosia backup [--to <file>]   writes the whole folder but the model key, the owner token and what is rebuilt to one file; <home>/backups/ by default
sosia restore <file> [--replace]   puts a backup back, on this computer or another; --replace keeps the twin there aside, whole
sosia switch [state]     whether the twin owns its records, and until when the way back is open
sosia switch check --db <gigs.db>   compares every count and link with GigRadar and reads its two quiet weeks; changes nothing
sosia switch now --db <gigs.db> --solid [--backup <destination>] --gigradar <directory> | --gigradar-never-asked   become own now, skipping two quiet weeks; fourteen days to go back;
                         never-asked is for an older GigRadar whose database shows it never asked Sosia anything (no question, no difference, not who owns the records): it does not notice the switch and keeps collecting
sosia switch go --db <gigs.db> --solid   the twin owns its records from now on; only when the owner calls Sosia solid and the check passes
sosia switch back [--yes]   within two weeks: names everything written since the switch; --yes keeps it aside and GigRadar owns again
sosia upgrade            upgrades a twin from an older Sosia: a copy is upgraded and checked, the old one is kept as a snapshot
sosia upgrade back [--yes]   says what was written since the last upgrade and would be lost; --yes puts the file from before it back, keeps today's beside it,
                         and names the Sosia to install; nothing upgrades the twin again until you run sosia upgrade
sosia app [--background] starts the window on this computer only (127.0.0.1) and opens it; --background runs without opening a window
sosia mcp [--side ID | --for-others | --as NAME]   the twin for agents; --for-others answers somebody else, with only what you let others see;
                         --as answers one neighbour you added in the window, with its token in SOSIA_TOKEN (never on the command line)
                         (from the side you gave it, in its tone; with "suggest" it may suggest passed tests, for your yes)

The twin lives in SOSIA_HOME, or in --home <folder>. The demo goes to its own folder, never SOSIA_HOME.`;

/** The usage for one command: its lines and their continuations, then the closing note; all of it for no command, or one it does not know. */
function usageFor(command: string | undefined): string {
  if (!command) return USAGE;
  const [body, note] = USAGE.split("\n\n");
  const lines: string[] = [];
  let mine = false;
  for (const line of body!.split("\n")) {
    if (line.startsWith("sosia ")) mine = line.startsWith(`sosia ${command} `) || line === `sosia ${command}`;
    if (mine) lines.push(line);
  }
  return lines.length ? `${lines.join("\n")}\n\n${note}` : USAGE;
}

/** `sosia voice cards add <file>`: counts only, never a word of a card. */
function voice(home: string, args: readonly string[]): unknown {
  const [what, action, file] = args;
  if (what !== "cards" || action !== "add" || !file || args.length > 3) throw new Error(USAGE);
  // voice.db lives beside a twin; a folder with none is not one, so nothing is made in it.
  if (!fs.existsSync(twinDbPath(home))) throw new Error("There is no twin in that folder; nothing was added");
  const db = openVoice(home);
  try {
    const added = addDeckFile(db, path.resolve(file));
    return { ...added, now: cardCounts(db) };
  } finally {
    db.close();
  }
}

async function writing(home: string, action: string | undefined, said: string | undefined, which: { kind?: string; reason?: string }): Promise<unknown> {
  if (action !== "add" && action !== "status" && action !== "list" && !(action === "say" && (said === "own" || said === "held"))) throw new Error(USAGE);
  // A store from before, or one a stop left behind, is put right before it is counted or changed.
  followHolds(home);
  const db = openWriting(home);
  try {
    if (action === "status") return writingStatus(db);
    if (action === "list") return listWriting(db).map(({ link, source, kind, title, writtenAt, state }) => ({ link, source, kind, title, writtenAt, state }));
    if (action === "say") return { changed: ownerSays(db, said as "own" | "held", which) };
    let line = 0;
    db.exec("BEGIN");
    for await (const text of createInterface({ input: process.stdin })) {
      line += 1;
      if (!text.trim()) continue;
      const piece = JSON.parse(text) as WritingInput;
      // The line number only: the piece itself is private.
      if (!piece.source || !piece.id || typeof piece.text !== "string" || !KINDS.includes(piece.kind)) throw new Error(`Line ${line} is not a piece of writing`);
      addWriting(db, piece);
    }
    const boilerplate = dropBoilerplate(db);
    const nowWaiting = recheck(db);
    db.exec("COMMIT");
    return { read: line, boilerplateParagraphsCut: boilerplate, nowWaiting, now: writingStatus(db) };
  } finally {
    db.close();
  }
}

async function meaning(home: string, action: string | undefined, address: string | undefined, tokenFile: string | undefined): Promise<unknown> {
  if (action === "layers") return layerFile();
  if (action === "use" && address) return { set: useMeaning(home, address, tokenFile ? { tokenFile } : {}) };
  if (action === "off") {
    meaningOff(home);
    return { meaning: "off" };
  }
  if (action === "status") {
    const settings = readMeaning(home);
    if (!settings) return { set: null, answering: false, reason: "not set; set it with: sosia meaning use <address>" };
    const refused = checkAddress(settings.address);
    if (refused) return { set: settings, answering: false, reason: refused };
    try {
      await meaningClient(settings).check();
      return { set: settings, answering: true, reason: null };
    } catch (error) {
      return { set: settings, answering: false, reason: error instanceof MeaningError ? error.message : "the instance's answer could not be read" };
    }
  }
  if (action === "sync") {
    const client = meaningFor(home);
    if (!client) throw new Error("Search by meaning is not set; set it with: sosia meaning use <address>");
    const db = openTwin(home);
    try {
      return await syncMeaning(db, home, client);
    } finally {
      db.close();
    }
  }
  throw new Error(USAGE);
}

/** The held-back answers check on the owner's twin. Exits 1 when a score went down, or there is nothing to compare with yet. */
async function check(home: string, casesFile: string | undefined, save: boolean): Promise<unknown> {
  const file = casesFile ? path.resolve(casesFile) : path.join(home, "held-back.json");
  if (!fs.existsSync(file)) throw new Error(`No held-back set at ${file}. Write the questions you already answered there (see README, "Checking the twin").`);
  const cases = readCases(file);
  openTwin(home).close();
  const result = await runCheck(twinDbPath(home), cases, doorAnswer);
  const scoresFile = path.join(home, "check-scores.json");
  const baseline = fs.existsSync(scoresFile) ? (JSON.parse(fs.readFileSync(scoresFile, "utf8")) as { fingerprint: string; scores: Scores }) : null;
  const verdict = compareScores(baseline, result);
  if (save) fs.writeFileSync(scoresFile, `${JSON.stringify({ fingerprint: result.fingerprint, scores: result.scores, savedAt: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 });
  else if (!verdict.release) process.exitCode = 1;
  return { ...verdict, saved: save, scores: result.scores, before: baseline?.scores ?? null, cases: result.cases };
}

/** The folders new material lands from (so-09). */
async function intake(home: string, action: string | undefined, folder: string | undefined, kind: string | undefined): Promise<unknown> {
  if (action === "list") return readIntake(home);
  if (action === "sync") {
    const controller = new AbortController();
    const interrupt = () => { process.exitCode = 130; controller.abort(); };
    const terminate = () => { process.exitCode = 143; controller.abort(); };
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", terminate);
    try { return await syncIntake(home, { signal: controller.signal, retryFailures: true }); }
    catch (error) { if (!controller.signal.aborted) throw error; }
    finally { process.off("SIGINT", interrupt); process.off("SIGTERM", terminate); }
    return;
  }
  if (!folder) throw new Error(USAGE);
  const whole = path.resolve(folder);
  if (action === "add") {
    if (kind !== undefined && !(FOLDER_KINDS as readonly string[]).includes(kind)) throw new Error(`Unknown kind: ${kind}; use ${FOLDER_KINDS.join(", ")}`);
    return addFolder(home, whole, (kind as FolderKind | undefined) ?? "any");
  }
  if (action === "remove") return removeFolder(home, whole);
  if (action === "refuse") return refuseFolder(home, whole);
  if (action === "allow") return allowFolder(home, whole);
  throw new Error(USAGE);
}

/** The repositories the owner's commits are read from (so-23). */
function repo(home: string, action: string | undefined, arg: string | undefined, label: string | undefined): unknown {
  if (action === "list") return readRepositories(home);
  if (action === "sync") return syncRepositories(home);
  if (!arg) throw new Error(USAGE);
  if (action === "me") return sayMe(home, arg);
  if (action === "not-me") return notMe(home, arg);
  if (action === "add") return addRepository(home, path.resolve(arg), label ?? null);
  if (action === "remove") return removeRepository(home, path.resolve(arg));
  throw new Error(USAGE);
}

function publicCopy(home: string, rest: string[], to: string | undefined): unknown {
  const [action, ...words] = rest;
  if (action === undefined) {
    const plan = planCopy(home);
    return { ...plan, toWrite: `sosia public write ${plan.print}` };
  }
  if (action === "write" && words[0]) return makeCopy(home, { yes: words[0], ...(to ? { to: path.resolve(to) } : {}) });
  if ((action === "name" || action === "offers" || action === "reach") && words.length) return setAbout(home, { [action]: words.join(" ") });
  throw new Error(USAGE);
}

async function switchCommand(home: string, action = "state", db: string | undefined, solid: boolean, yes: boolean, backup?: string, gigradar?: string, neverAsked = false): Promise<unknown> {
  if (action === "state") return switchState(home);
  if (action === "back") return switchBack({ home, yes });
  if (!db) throw new Error(USAGE);
  if (action === "now") {
    if ((gigradar !== undefined) === neverAsked) throw new Error("Name either the --gigradar program directory or --gigradar-never-asked; --backup optionally names the new backup destination");
    return switchNow({home, source: db, solid, backup, gigradar, neverAsked});
  }
  if (action === "go") return switchOver({ home, source: db, solid });
  if (action !== "check") throw new Error(USAGE);
  const found = switchCheck({ home, source: db });
  if (!found.ready) process.exitCode = 1;
  return found;
}

async function update(home: string, action = "check"): Promise<unknown> {
  if (action === "on" || action === "off") {
    setUpdates(home, action === "on");
    return { updates: action };
  }
  if (action !== "check") throw new Error(USAGE);
  const found = await look({ installed: installedVersion(), on: updatesOn(home), key: readUpdateKey() });
  if (!found.looked || found.upToDate) return found;
  const { manifest: _signed, ...offer } = found.offer;
  return { ...found, offer };
}

async function main(): Promise<unknown> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { help: { type: "boolean", short: "h" }, backup: { type: "string" }, gigradar: { type: "string" }, "gigradar-never-asked": { type: "boolean" }, hourly: { type: "boolean" }, background: { type: "boolean" }, side: { type: "string" }, "for-others": { type: "boolean" }, "reads-only": { type: "boolean" }, as: { type: "string" }, db: { type: "string" }, owner: { type: "string", multiple: true }, kind: { type: "string" }, label: { type: "string" }, reason: { type: "string" }, home: { type: "string" }, mode: { type: "string" }, "token-file": { type: "string" }, cases: { type: "string" }, save: { type: "boolean" }, to: { type: "string" }, replace: { type: "boolean" }, solid: { type: "boolean" }, yes: { type: "boolean" }, look: { type: "boolean" }, max: { type: "string" }, share: { type: "boolean" }, copies: { type: "string", multiple: true }, corrections: { type: "string", multiple: true }, keep: { type: "string", multiple: true }, leave: { type: "string", multiple: true }, "leave-out": { type: "string", multiple: true }, "leave-out-file": { type: "string" }, level: { type: "string" }, line: { type: "string" }, pass: { type: "string" }, all: { type: "boolean" } } });
  const [command, ...rest] = positionals;
  if (values.help) return usageFor(command);
  if (command === "demo") {
    if (values.mode !== undefined && values.mode !== "own" && values.mode !== "mirror") throw new Error(`Unknown mode: ${values.mode}; use own or mirror`);
    return makeDemo({ home: values.home ?? demoHome(), ...(values.mode ? { mode: values.mode } : {}) });
  }
  const home = values.home ? path.resolve(values.home) : twinHome();
  if (command && process.platform === "win32") privateFolder(home);
  undoStoppedWrites(home);
  const text = rest.join(" ");
  // A restore stopped half way: the owner hears where the old twin is, on every start but sosia mcp's (another program reads that).
  if (command !== "mcp") for (const stopped of unfinishedRestores(home)) console.error(stopped.say);
  if (command === "mcp") {
    // Tokens come from the environment only: a command line is seen by every program on the computer.
    const { SOSIA_TOKEN: token, SOSIA_OWNER_TOKEN: ownerToken } = process.env;
    // On Windows the packaged program stays between the caller and this one; when it is killed, this ends too.
    (await import("./app/parent.ts")).exitWithParent(process.env, () => process.exit(0));
    return (await import("./mcp.ts")).serve(home, values.side === undefined ? undefined : Number(values.side), { forOthers: values["for-others"] === true, readsOnly: values["reads-only"] === true, ...(values.as !== undefined && { as: values.as }), ...(token && { token }), ...(ownerToken && { ownerToken }) });
  }
  if (command === "app") return (await import("./app/launch.ts")).launch({ home, background: values.background === true });
  if (command === "update") return update(home, rest[0]);
  if (command === "intake") return intake(home, rest[0], rest[1], values.kind);
  if (command === "load") {
    if (!rest.length && !values.copies && !values.corrections) throw new Error(usageFor("load"));
    const controller = new AbortController();
    const interrupt = () => { process.exitCode = 130; controller.abort(); };
    const terminate = () => { process.exitCode = 143; controller.abort(); };
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", terminate);
    try {
      const report = await loadFolders(home, {
        folders: rest,
        ...(values.copies ? { copies: values.copies } : {}),
        ...(values.corrections ? { corrections: values.corrections } : {}),
        ...(values.keep ? { keep: values.keep } : {}),
        ...(values["leave-out"] ? { leaveOut: values["leave-out"] } : {}),
        ...(values["leave-out-file"] ? { leaveOutFile: values["leave-out-file"] } : {}),
        look: values.look === true,
        signal: controller.signal,
      });
      return values.share ? formatShareableReport(report) : report;
    } finally {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", terminate);
    }
  }
  if (command === "read") {
    const max = values.max === undefined ? undefined : Number(values.max);
    if (rest.length || (max !== undefined && (!Number.isSafeInteger(max) || max < 1))) throw new Error(usageFor("read"));
    if (values.look) return readAll(home, null);
    const setting = readModel(home);
    if (!setting) throw new Error("No model is chosen yet. Choose one in Sosia's settings.");
    // A long page takes a model more than the minute one question in the window gets.
    const reader = setting.provider === "claude" ? claudeClient(setting, { timeoutMs: 240_000 }) : modelClient(setting);
    const controller = new AbortController();
    const interrupt = () => { process.exitCode = 130; controller.abort(); };
    const terminate = () => { process.exitCode = 143; controller.abort(); };
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", terminate);
    try {
      const report = await readAll(home, reader, { ...(max ? { max } : {}), signal: controller.signal, onProgress: (now) => process.stderr.write(`read ${now.read}, left ${now.left}, suggested ${now.suggested}, failed ${now.failed}\n`) });
      if (report.stopped && !process.exitCode) process.exitCode = 1;
      return report;
    } finally {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", terminate);
    }
  }
  if (command === "repo") return repo(home, rest[0], rest[1], values.label);
  if (command === "check") return check(home, values.cases, values.save ?? false);
  if (command === "meaning") return meaning(home, rest[0], rest[1], values["token-file"]);
  if (command === "voice") return voice(home, rest);
  if (command === "writing") return writing(home, rest[0], rest[1], { ...(values.kind ? { kind: values.kind } : {}), ...(values.reason ? { reason: values.reason } : {}) });
  if (command === "backup") {
    const made = await makeBackup({ home, ...(values.to ? { to: path.resolve(values.to) } : {}) });
    return { ...made, leftOut: LEFT_OUT };
  }
  if (command === "restore" && rest[0]) {
    const report = await restoreBackup({ file: path.resolve(rest[0]), home, replace: values.replace ?? false });
    followHolds(home);
    return report;
  }
  if (command === "forget" && rest[0]) {
    // Said first, done only with --yes: forgetting cannot be undone.
    if (!values.yes) return { goes: whatGoes(home, rest[0]), forgotten: false, toForget: `sosia forget ${rest[0]} --yes` };
    return { goes: forget(home, rest[0], { leave: values.leave ?? [] }), forgotten: true };
  }
  if (command === "auto") {
    const [what] = rest, level = values.level as AutoLevel | undefined;
    if (level !== undefined && !AUTO_LEVELS.includes(level)) throw new Error("--level is careful or wide");
    const at = level ? { level } : {};
    if (what === "look") return lookAuto(home, level);
    if (what === "lessons") return writeLessons(home);
    if (what === "log") { const db = openTwin(home); try { return autoLog(db); } finally { db.close(); } }
    if (what === "on") {
      const settings = setAuto(home, { enabled: true, ...at });
      const pass = await runAuto(home, at);
      return { ...settings, pass };
    }
    if (what === "off") return setAuto(home, { enabled: false, ...at });
    if (what === "run") return runAuto(home, at);
    const id = values.line ?? values.pass;
    if ((what !== "undo" && what !== "again") || [values.line, values.pass, values.all].filter((one) => one !== undefined).length !== 1 || (id !== undefined && !/^[1-9]\d*$/.test(id))) throw new Error(usageFor("auto"));
    const which = values.all ? { all: true as const } : values.line ? { line: Number(id) } : { pass: Number(id) };
    return what === "undo" ? undoAuto(home, which) : takeAgain(home, which);
  }
  if (command === "public") return publicCopy(home, rest, values.to);
  if (command === "switch") return switchCommand(home, rest[0], values.db, values.solid ?? false, values.yes ?? false, values.backup, values.gigradar, values["gigradar-never-asked"]);
  if (command === "upgrade") {
    if (rest.length > 1) throw new Error(usageFor("upgrade"));
    if (rest[0] === "back") {
      const report = upgradeBack(home, { yes: values.yes ?? false });
      return values.yes ? { wentBack: true, ...report } : { wentBack: false, ...report, toGoBack: "sosia upgrade back --yes" };
    }
    if (rest.length) throw new Error(usageFor("upgrade"));
    // This command is the owner asking, also after going back.
    const done = upgradeTwin(home, { asked: true });
    return done ? { upgraded: true, ...done } : { upgraded: false, format: twinFormat(home) };
  }
  if (command === "import" && rest[0] === "gigradar" && values.db) return (values.hourly ? importGigradarHourly : importGigradar)({ source: values.db, home, ownerNames: values.owner ?? [] });
  if (command === "feed" && rest[0]) return readGigradarFeed(home, path.resolve(rest[0]));
  if (command === "life" && rest[0]) {
    const mark = rest[1];
    if (mark !== "work" && mark !== "outside" && mark !== "both" && mark !== "clear") throw new Error("Say work, outside, both or clear.");
    return setLifeMark(home, Number(rest[0]), mark === "clear" ? null : mark);
  }
  if (command === "since" && rest[0] && rest[1]) return saySince(home, Number(rest[0]), rest[1] === "clear" ? null : rest.slice(1).join(" "));
  if (command === "side-asks" && rest[0]) {
    const asks = rest[1];
    if (asks !== "work" && asks !== "outside" && asks !== "clear") throw new Error("Say work, outside or clear.");
    const choices = openChoices(home);
    try { setSideAsks(choices, Number(rest[0]), asks === "clear" ? null : asks); return { id: Number(rest[0]), asks: asks === "clear" ? null : asks }; }
    finally { choices.close(); }
  }
  const reads: Record<string, (db: ReturnType<typeof openTwin>) => unknown> = {
    find: (db) => {
      const { kind } = values;
      if (kind !== undefined && kind !== "fact" && kind !== "evidence" && kind !== "recording") throw new Error(`Unknown kind: ${kind}`);
      return search(db, text, { ...(kind ? { kind } : {}), meaning: meaningFor(home), home });
    },
    open: (db) => open(db, text) ?? "Nothing is stored under that link",
    prove: (db) => prove(db, text),
    named: (db) => named(db, text),
    resume: (db) => resumeFacts(db, text),
    bears: (db) => bears(db, text),
    status,
  };
  const read = command ? reads[command] : undefined;
  if (!read || (command !== "status" && !text)) {
    process.exitCode = 2;
    return USAGE;
  }
  const db = openTwin(home);
  try {
    return await read(db);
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
