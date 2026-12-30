import { useEffect, useRef, useState } from "react";
import { ApiError, get, send, type NeighbourRead } from "../api.ts";

const route = "/api/neighbours/connections";
type Labels = Array<{ read: NeighbourRead; label: string; says: string }>;
type Ask = {
  id: string;
  from: { name: string; version?: string };
  remote: boolean;
  items: { read: NeighbourRead; why: string }[];
};
type Pair = {
  id: string;
  name: string;
  remote: boolean;
  state: string;
  here: NeighbourRead[];
  there: string[];
  paused: boolean;
  pausedThere: boolean;
  pending: boolean;
  last: string | null;
};
type View = {
  asks: Ask[];
  local: { name: string; version?: string; id: string; available: boolean; pending: boolean }[];
  connected: Pair[];
  remotePending: string[];
};
type Change = (action: string, data?: Record<string, unknown>) => Promise<void>;

function Request({ ask, labels, change }: { ask: Ask; labels: Labels; change: Change }) {
  const [reads, setReads] = useState<NeighbourRead[]>([]);
  return (
    <fieldset className="seen-it">
      <legend><b>{ask.from.name}</b> {ask.from.version} {ask.remote && "(another computer)"} asks to</legend>
      {ask.items.map(({ read, why }) => {
        const item = labels.find(l => l.read === read)!;
        return (
          <label key={read} className="seen-level">
            <input type="checkbox" checked={reads.includes(read)} onChange={event => setReads(event.target.checked ? [...reads, read] : reads.filter(r => r !== read))} />
            <span><b>{item.label}</b> {item.says} {why && <q className="soft">{why}</q>}</span>
          </label>
        );
      })}
      <button className="btn mo-press" disabled={!reads.length} onClick={() => void change("allow", { id: ask.id, reads })}>Allow selected</button>{" "}
      <button className="btn mo-press" onClick={() => void change("deny", { id: ask.id })}>No</button>
    </fieldset>
  );
}

export function AppConnections({ labels, reload, ended }: { labels: Labels; reload: () => void; ended: (e: unknown) => string }) {
  const [view, setView] = useState<View>();
  const [count, setCount] = useState<{ id: string; value: number }>();
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const [invite, setInvite] = useState<{ code: string; id: string; address?: string; expires: number }>();
  const [revision, refresh] = useState(0);
  const previous = useRef("");
  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const next = await get<View>(route);
        if (closed) return;
        setView(next);
        setFailure(old => old.startsWith("Couldn’t refresh") ? "" : old);
        const grants = JSON.stringify(next.connected.map(p => [p.id, p.here, p.paused]));
        if (previous.current && grants !== previous.current) reload();
        previous.current = grants;
      } catch (e) {
        if (closed) return;
        if (e instanceof ApiError && e.status === 404) return;
        if (e instanceof ApiError && e.code === "session_ended") { ended(e); return; }
        setFailure("Couldn’t refresh connections. Trying again.");
      }
      timer = setTimeout(load, 2000);
    }
    void load();
    return () => { closed = true; clearTimeout(timer); };
  }, [revision, reload, ended]);

  const change: Change = async (action, data) => {
    setFailure("");
    setMessage("");
    setCount(undefined);
    try {
      const result = await send<{ code?: string; id: string; address?: string; expires: number; answer?: number }>("POST", route, { action, ...data });
      if (result.code) setInvite({ code: result.code, id: result.id, address: result.address, expires: result.expires });
      if (result.answer !== undefined) setCount({ id: String(data?.id), value: result.answer });
      if (action === "allow") setMessage("Allowed. The app can collect its key now.");
      if (action === "deny") setMessage("Request declined.");
      refresh(n => n + 1);
    } catch (e) { setFailure(ended(e)); }
  };
  if (!view) return failure ? <p role="alert">{failure}</p> : null;
  const connect = (id: string, pending: boolean) => pending ? <span>Waiting for the other owner</span> :
    <button className="btn mo-press" onClick={() => void change("connect", { id })}>Connect</button>;
  const row = (pair: Pair) => (
    <div className="pick" key={pair.id}>
      <span><b>{pair.name}</b> · {pair.state} {pair.paused && "· Paused"} · {pair.last ? "Last used " + new Date(pair.last).toLocaleString() : "Not used yet"}</span>
      <p>Here · {labels.filter(l => pair.here.includes(l.read)).map(l => l.label).join(", ") || "No access"}</p>
      <p>There · {pair.there.length ? "Count skills" : "No access"}</p>
      {pair.pausedThere && <span>Access paused or restricted by the other owner.</span>}
      {count?.id === pair.id && <span role="status">Skills in this twin: {count.value}</span>}
      <div>
      {pair.there.length > 0 ?
        <button className="btn mo-press" disabled={pair.paused || pair.pausedThere || pair.state === "Stopped" || pair.state === "Missing"} onClick={() => void change("use", { id: pair.id })}>Count skills</button> :
        pair.state === "Running" && connect(pair.id, pair.pending)}{" "}
      <button className="btn mo-press" onClick={() => void change("pause", { id: pair.id, paused: !pair.paused })}>{pair.paused ? "Resume" : "Pause"}</button>{" "}
      <button className="btn mo-press" onClick={() => void change("disconnect", { id: pair.id })}>Disconnect</button>
      </div>
    </div>
  );
  return (
    <div style={{ overflowWrap: "anywhere" }}>
      <section aria-labelledby="app-asks">
        <h2 id="app-asks">Asks for you</h2>
        {!view.asks.length && <small className="soft">No requests waiting.</small>}
        {view.asks.map(ask => <Request key={ask.id} ask={ask} labels={labels} change={change} />)}
      </section>
      <section aria-labelledby="app-local">
        <h2 id="app-local">On this computer</h2>
        <small className="soft">Connect asks the other owner to let Sosia count skills there. It shares nothing here.</small>
        {!view.local.length && <p>No other apps to connect right now.</p>}
        {view.local.map(app => <p key={app.id}><b>{app.name}</b> {app.version} {app.available ? connect(app.id, app.pending) : "Takes no connections"}</p>)}
      </section>
      <section aria-labelledby="app-pairs">
        <h2 id="app-pairs">Connected</h2>
        {!view.connected.some(p => !p.remote) && <small className="soft">No local connections yet.</small>}
        {view.connected.filter(p => !p.remote).map(row)}
        {view.connected.length > 0 && <p>Change what an app may read under <a href="#neighbours-list" onClick={event => { event.preventDefault(); document.getElementById("neighbours-list")?.scrollIntoView(); }}>Your neighbours</a> below.</p>}
      </section>
      <section aria-labelledby="app-away">
        <h2 id="app-away">Somewhere else</h2>
        {view.connected.filter(p => p.remote).map(row)}
        {view.remotePending.map(name => <p key={name}>Waiting for {name}</p>)}
        <form className="pick" onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void change("connect", { address: data.get("address"), code: data.get("code") });
          event.currentTarget.reset();
        }}>
          <label>Address including #app-id<input name="address" type="url" placeholder="https://reed.example/#app-id" required /></label>
          <label>One-time code<input name="code" type="password" required autoComplete="off" /></label>
          <button className="btn mo-press">Ask to connect</button>
        </form>
        <p>Only use an HTTPS address you already set up for the connection routes. Sosia won’t open your network.</p>
        <button className="btn mo-press" onClick={() => void change("code")}>Let an app on another computer connect</button>
        {invite && invite.expires > Date.now() && <p role="status">{invite.address ? <code>{invite.address}</code> : <>Add <code>#{invite.id}</code> to your HTTPS address.</>} Give the other owner this code once, within ten minutes. <code>{invite.code}</code> You still choose what to allow.</p>}
      </section>
      <p role="status">{message}</p>
      {failure && <p role="alert">{failure}</p>}
    </div>
  );
}
