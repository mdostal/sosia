// Other programs that may ask the twin (story ap-07): a job finder, a receptionist, a writer. Each neighbour has
// a name, a token, what it may read and a switch; it asks through `sosia mcp --as NAME` with its token in
// SOSIA_TOKEN. None is needed. This is not a wall: a program the owner runs can read twin.db itself, and the
// page says so. The token is shown once, when it is made, and never again. Everything is kept in neighbours.db.
// A neighbour may be given one side of the owner's life (so-13): it then answers from that side, in its tone.
import { useCallback, useEffect, useId, useState } from "react";

import { ApiError, get, send, type Neighbour, type NeighbourRead, type NeighboursView, type Side, type SidesView } from "../api.ts";
import { useFollow } from "../follow.ts";
import { State } from "../parts/State.tsx";
import { DraftPairs } from "../parts/DraftPairs.tsx";
import { AppConnections } from "./AppConnections.tsx";

type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "newer" } | { state: "ready"; view: NeighboursView };

/** What each read lets a neighbour do, in the owner's words. */
export const READS: Array<{ read: NeighbourRead; label: string; says: string }> = [
  { read: "skills", label: "Skills", says: "Load your shared skills and changes to them. Starts off; private skills stay private." },
  { read: "find", label: "Search", says: "Look for skills and pieces by a word." },
  { read: "open", label: "Open a link", says: "Open one piece it was given a link to." },
  { read: "prove", label: "What can be proven", says: "Ask whether the twin can prove something." },
  { read: "status", label: "How much is in it", says: "Ask how many skills and pieces there are." },
  { read: "words", label: "Quote words", says: "Quote the words of public pieces. Without this it gets only what a piece is about." },
  { read: "draft", label: "Reply drafts", says: "Ask your chosen model for replies in this side’s tone, then report your approved words. The incoming message goes to that model but is not kept here. Learning waits for your yes here." },
  { read: "suggest", label: "Suggest test results", says: "Suggest a passed test as proof of a skill. It waits for your yes under Waiting." },
];

type Change = (doing: () => Promise<unknown>, done: string) => Promise<boolean>;
/** How a program on the computer Sosia runs on starts it. Another device is not told. */
type Command = { command: string; env: Record<string, string> };
type Start = Command | "reading" | "failed" | "elsewhere";
type Addresses = { local: string; tailnet: string | null; command?: Command | null };
type Shown = { name: string; token: string };

const isView = (answer: unknown): answer is NeighboursView => !!answer && typeof answer === "object" && "neighbours" in answer && "names" in answer;
const tokenOf = (answer: unknown): string | null => (answer && typeof answer === "object" && "token" in answer && typeof answer.token === "string" ? answer.token : null);
const when = (at: string) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function Neighbours({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [said, setSaid] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);

  const ended = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "session_ended") onSessionEnded();
      return e instanceof ApiError ? e.message : "Something went wrong in Sosia.";
    },
    [onSessionEnded],
  );

  const load = useCallback((quiet = false) => {
    get<NeighboursView>("/api/neighbours")
      .then((view) => setLoaded({ state: "ready", view }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === "newer_format") return setLoaded({ state: "newer" });
        const message = ended(e);
        setLoaded((was) => (quiet && was.state === "ready" ? was : { state: "error", message }));
      });
  }, [ended]);

  useEffect(() => load(), [load]);

  // The sides a neighbour may be given. Without any, there is nothing to choose and nothing is missing.
  const [sides, setSides] = useState<Side[]>([]);
  const loadSides = useCallback(() => {
    get<SidesView>("/api/sides")
      .then((view) => setSides(view.sides))
      .catch(() => undefined);
  }, []);
  useEffect(loadSides, [loadSides]);
  useFollow(() => {
    load(true);
    loadSides();
  }, loaded.state !== "ready");

  const change: Change = async (doing, done) => {
    setError(null);
    setSaid("");
    try {
      const answer = await doing();
      if (isView(answer)) setLoaded({ state: "ready", view: answer });
      else load();
      const token = tokenOf(answer);
      const neighbour = answer && typeof answer === "object" && "neighbour" in answer ? (answer.neighbour as Neighbour) : null;
      setShown(token && neighbour ? { name: neighbour.name, token } : null);
      setSaid(done);
      return true;
    } catch (e) {
      setError(ended(e));
      return false;
    }
  };

  return (
    <div className="settings seen neighbours">
      <h1>Connections</h1>
      <p className="soft">
        <a className="mo-link back" href="#/settings#neighbours">
          Back to settings
        </a>
      </p>
      <p className="soft">Other programs, such as GigRadar, Cardea or Suada, may ask your twin what you let them. None is needed: without any, everything in Sosia works the same.</p>
      {loaded.state === "ready" && <AppConnections labels={READS} reload={load} ended={ended} />}
      {loaded.state === "ready" && <DraftPairs ended={ended} />}
      <section aria-labelledby="not-a-wall">
        <h2 id="not-a-wall">This is not a wall</h2>
        <p>
          A program you run on this computer can read the twin&apos;s file, <code>twin.db</code>, itself. These choices control what Sosia answers over a connection or through <code>sosia mcp</code>. It keeps a program that asks politely to its part; it does not lock the file.
        </p>
      </section>
      {loaded.state === "loading" && <p role="status">Opening…</p>}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "error" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "ready" && <Ready view={loaded.view} change={change} shown={shown} sides={sides} />}
      {error && <p role="alert">{error}</p>}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {said}
      </div>
    </div>
  );
}

function Ready({ view, change, shown, sides }: { view: NeighboursView; change: Change; shown: Shown | null; sides: Side[] }) {
  const [addresses, setAddresses] = useState<Addresses | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    get<Addresses>("/api/neighbours/mcp").then(setAddresses).catch(() => setFailed(true));
  }, []);
  const start: Start = failed ? "failed" : addresses ? (addresses.command ?? "elsewhere") : "reading";
  return (
    <>
      <section aria-labelledby="neighbours-names" className="mo-appear">
        <h2 id="neighbours-names">Ask for a name</h2>
        <small className="soft">When this is on, a program that asks without a neighbour&apos;s name and token gets only public pieces. Your own chat still sees everything.</small>
        <button
          type="button"
          className={`o mo-press${view.names ? " on" : ""}`}
          aria-pressed={view.names}
          onClick={() => void change(() => send("PUT", "/api/neighbours/names", { on: !view.names }), view.names ? "A program without a name gets what anybody may see again." : "A program without a name gets only public pieces now.")}
        >
          <span>
            <b>Every program gives a name</b>
            <span className="soft">{view.names ? "On" : "Off"}</span>
          </span>
        </button>
      </section>

      {shown && <TokenOnce key={shown.token} shown={shown} start={start} />}
      <NetworkSetup addresses={addresses} failed={failed} />

      <section aria-labelledby="neighbours-list">
        <h2 id="neighbours-list">Your neighbours</h2>
        {view.neighbours.length === 0 && <p className="soft">No program asks your twin yet. Nothing is missing without one.</p>}
        <ul className="rws">
          {view.neighbours.map((neighbour) => (
            <NeighbourRow key={neighbour.id} neighbour={neighbour} change={change} sides={sides} />
          ))}
        </ul>
        <AddNeighbour change={change} />
      </section>

      <section aria-labelledby="neighbours-connect">
        <h2 id="neighbours-connect">How to connect one</h2>
        <ol>
          <li>Add the program above and copy its token. Sosia shows it once.</li>
          <li>
            In that program, add an MCP server that starts with the command below. Put in the name you gave it here.
          </li>
          <li>
            Give it the token in the setting <code>SOSIA_TOKEN</code>, never on the command line.
          </li>
        </ol>
        <CopyStart start={start} name="its name" token="its token" label="Copy the command" />
        <small className="soft">A program switched off, or asking for what you have not let it, gets nothing and is told why.</small>
      </section>
    </>
  );
}

/** The setup for a program on this computer, with the file that starts Sosia here, and a button that copies it. */
function CopyStart({ start, name, token, label }: { start: Start; name: string; token: string; label: string }) {
  const [said, setSaid] = useState("");
  // Never a guess: a download has no `sosia` command, so a wrong one would only fail in the other program.
  if (start === "reading") return <p className="soft">Looking up the command…</p>;
  if (start === "failed") return <p>Sosia could not read the command for this computer. Reopen Neighbours to try again.</p>;
  if (start === "elsewhere") return <p>The command is for a program on the computer Sosia runs on. Open Sosia there to copy it.</p>;
  const text = JSON.stringify({ command: start.command, args: ["mcp", "--as", name], env: { ...start.env, SOSIA_TOKEN: token } }, null, 2);
  return (
    <>
      <pre className="outside">
        <code>{text}</code>
      </pre>
      <button
        type="button"
        className="btn mo-press"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setSaid("Copied.");
          } catch {
            setSaid("Copy did not work here. Select and copy the setup above.");
          }
        }}
      >
        {label}
      </button>
      <p aria-live="polite" className="soft">
        {said}
      </p>
    </>
  );
}

function NetworkSetup({ addresses, failed }: { addresses: Addresses | null; failed: boolean }) {
  const [message, setMessage] = useState("");
  const [useLocal, setUseLocal] = useState(false);
  const { local: here, tailnet } = addresses ?? { local: null, tailnet: null };
  const address = useLocal ? here : (tailnet ?? here);
  const setups = address ? [
    { name: "Claude Code", text: JSON.stringify({ mcpServers: { sosia: { type: "http", url: address, headers: { Authorization: "Bearer ${SOSIA_TOKEN}" } } } }, null, 2) },
    { name: "Codex", text: `[mcp_servers.sosia]\nurl = ${JSON.stringify(address)}\nbearer_token_env_var = "SOSIA_TOKEN"` },
    { name: "Plain MCP client", text: JSON.stringify({ type: "http", url: address, headers: { Authorization: "Bearer YOUR_NEIGHBOUR_TOKEN" } }, null, 2) },
  ] : [];
  return (
    <section aria-labelledby="neighbours-network">
      <h2 id="neighbours-network">One MCP address</h2>
      {addresses && <>
        <p>This computer: <code>{here}</code></p>
        {tailnet ? <>
          <p>Your other devices: <code>{tailnet}</code></p>
          <label className="tick"><input type="checkbox" checked={useLocal} onChange={(event) => setUseLocal(event.target.checked)} /> Set up a program on this computer</label>
        </> : <p>Turn on “On my other devices” in Settings to connect a program on your tailnet. This computer’s address works here only.</p>}
      </>}
      <p>Keep Sosia running. Give each program its own neighbour token above. The network address always needs an enabled neighbour, even when “Every program gives a name” is off. It never works through Funnel.</p>
      <p>For Claude Code, save the setup in <code>.mcp.json</code>. For Codex, add it to <code>~/.codex/config.toml</code>. Set <code>SOSIA_TOKEN</code> in the program’s environment to the neighbour’s token. For a plain client, replace <code>YOUR_NEIGHBOUR_TOKEN</code> in its connection settings.</p>
      {setups.map(({ name, text }) => <div key={name}>
        <h3>{name}</h3>
        <pre className="outside"><code>{text}</code></pre>
        <button type="button" className="btn mo-press" onClick={async () => {
          try { await navigator.clipboard.writeText(text); setMessage(`${name} setup copied.`); }
          catch { setMessage("Copy did not work here. Select and copy the setup above."); }
        }}>Copy the set-up for {name}</button>
      </div>)}
      <p role="status">{message || (failed ? "Could not read the MCP address. Reopen Neighbours to try again." : "")}</p>
    </section>
  );
}

function TokenOnce({ shown, start }: { shown: Shown; start: Start }) {
  return (
    <section aria-labelledby="neighbours-token" className="pick mo-appear">
      <h2 id="neighbours-token">{shown.name}&apos;s token</h2>
      <p>Copy it into {shown.name} now. Sosia keeps only a fingerprint of it and will not show it again.</p>
      <pre className="outside">
        <code>{shown.token}</code>
      </pre>
      <CopyStart start={start} name={shown.name} token={shown.token} label={`Copy the set-up for ${shown.name}`} />
    </section>
  );
}

function ReadPicks({ name, reads, onPick }: { name: string; reads: NeighbourRead[]; onPick: (reads: NeighbourRead[]) => void }) {
  return (
    <fieldset className="seen-it">
      <legend className="visually-hidden">What {name || "it"} may read</legend>
      {READS.map(({ read, label, says }) => (
        <label key={read} className="seen-level">
          <input type="checkbox" checked={reads.includes(read)} onChange={(event) => onPick(event.target.checked ? READS.map((r) => r.read).filter((r) => r === read || reads.includes(r)) : reads.filter((r) => r !== read))} />
          <span>
            <b>{label}</b> <span className="soft">{says}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function AddNeighbour({ change }: { change: Change }) {
  const id = useId();
  const [name, setName] = useState("");
  const [reads, setReads] = useState<NeighbourRead[]>(["find", "open", "prove", "status"]);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="pick"
      aria-label="Add a neighbour"
      onSubmit={(event) => {
        event.preventDefault();
        const clean = name.trim();
        if (!clean) return;
        setBusy(true);
        void change(() => send("POST", "/api/neighbours", { name: clean, reads }), `${clean} is a neighbour now. Copy its token.`).then((ok) => {
          setBusy(false);
          if (ok) setName("");
        });
      }}
    >
      <label htmlFor={`${id}-name`}>A program&apos;s name</label>
      <input id={`${id}-name`} value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required autoComplete="off" spellCheck={false} />
      <p className="soft">What it may read</p>
      <ReadPicks name={name} reads={reads} onPick={setReads} />
      <button type="submit" className="btn mo-press" disabled={busy}>
        Add this neighbour
      </button>
    </form>
  );
}

function SidePick({ neighbour, sides, onPick }: { neighbour: Neighbour; sides: Side[]; onPick: (side: number | null) => void }) {
  const id = useId();
  if (sides.length === 0 && neighbour.side === null) return null;
  const gone = neighbour.side !== null && !sides.some((side) => side.id === neighbour.side);
  return (
    <span className="seen-it">
      <label htmlFor={id}>Answers from</label>{" "}
      <select id={id} aria-label={`Side for ${neighbour.name}`} value={neighbour.side === null ? "" : String(neighbour.side)} onChange={(event) => onPick(event.target.value === "" ? null : Number(event.target.value))}>
        <option value="">Everything others may see</option>
        {sides.map((side) => (
          <option key={side.id} value={side.id}>
            {side.name}, in its tone
          </option>
        ))}
        {gone && <option value={String(neighbour.side)}>A side that is gone: it gets nothing</option>}
      </select>
    </span>
  );
}

function NeighbourRow({ neighbour, change, sides }: { neighbour: Neighbour; change: Change; sides: Side[] }) {
  const [removing, setRemoving] = useState(false);
  const route = `/api/neighbours/${neighbour.id}`;
  return (
    <li className="rw">
      <span>
        <b>{neighbour.name}</b>
        <span className="soft">{neighbour.lastAskedAt ? `Last asked ${when(neighbour.lastAskedAt)}${neighbour.lastAnswer ? `: ${neighbour.lastAnswer}` : ""}` : "Has not asked yet"}</span>
      </span>
      <span className="rw-do">
        <button
          type="button"
          className={`o mo-press${neighbour.on ? " on" : ""}`}
          aria-pressed={neighbour.on}
          aria-label={`${neighbour.name} may ask`}
          onClick={() => void change(() => send("PUT", route, { on: !neighbour.on }), neighbour.on ? `${neighbour.name} is switched off. It gets nothing.` : `${neighbour.name} may ask again.`)}
        >
          {neighbour.on ? "On" : "Off"}
        </button>
        {!neighbour.paired && <button type="button" className="btn mo-press" onClick={() => void change(() => send("PUT", route, { newToken: true }), `${neighbour.name} has a new token. The old one does nothing now.`)}>
          New token
        </button>}
        {!removing && (
          <button type="button" className="btn mo-press" aria-label={`Remove ${neighbour.name}`} onClick={() => setRemoving(true)}>
            Remove
          </button>
        )}
        {removing && (
          <>
            <button type="button" className="btn mo-press" onClick={() => void change(() => send("DELETE", route), `${neighbour.name} is removed.`)}>
              Remove {neighbour.name} for good
            </button>
            <button type="button" className="btn mo-press" onClick={() => setRemoving(false)}>
              Keep it
            </button>
          </>
        )}
      </span>
      <SidePick
        neighbour={neighbour}
        sides={sides}
        onPick={(side) => void change(() => send("PUT", route, { side }), side === null ? `${neighbour.name} answers from everything others may see.` : `${neighbour.name} answers from ${sides.find((s) => s.id === side)?.name ?? "that side"} only, in its tone.`)}
      />
      <ReadPicks name={neighbour.name} reads={neighbour.reads} onPick={(reads) => void change(() => send("PUT", route, { reads }), `${neighbour.name} may read ${reads.length === 0 ? "nothing" : READS.filter((r) => reads.includes(r.read)).map((r) => r.label.toLowerCase()).join(", ")}.`)} />
    </li>
  );
}
