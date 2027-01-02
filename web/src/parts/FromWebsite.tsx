// What waits on the owner's website (ap-31): questions the public twin could
// not answer from the public copy, and messages visitors wrote. The app
// fetches them; the website never calls this computer. Nothing here becomes
// true: an answer goes into the twin only the usual way, with the owner's yes.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { ApiError, get, send, type SiteMessage, type SiteQuestion, type SiteView, type SiteWaiting } from "../api.ts";
import { day } from "./Turns.tsx";

type Loaded = { state: "loading" } | { state: "unlinked" } | { state: "failed"; message: string; site: SiteView } | { state: "ready"; site: SiteView; waiting: SiteWaiting };

export function FromWebsite({ land = false, onSessionEnded }: { /** The address asked for this part: its title takes the focus. */ land?: boolean; onSessionEnded: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  const settled = useRef(false);
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [said, setSaid] = useState("");

  const load = useCallback(async () => {
    try {
      const { site } = await get<{ site: SiteView }>("/api/site");
      if (!site) return setLoaded({ state: "unlinked" });
      try {
        setLoaded({ state: "ready", site, waiting: await get<SiteWaiting>("/api/site/waiting") });
      } catch (error) {
        if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
        setLoaded({ state: "failed", site, message: error instanceof ApiError ? error.message : "Sosia could not reach your website." });
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setLoaded({ state: "failed", site: null, message: "Sosia could not read the link to your website." });
    }
  }, [onSessionEnded]);

  useEffect(() => {
    void load();
  }, [load]);

  // Once, when its words are there: what loads above it has its place by then.
  useEffect(() => {
    if (!land || settled.current || loaded.state === "loading") return;
    settled.current = true;
    title.current?.scrollIntoView?.({ block: "start" });
    title.current?.focus();
  }, [land, loaded.state]);

  const done = async (kind: "question" | "message", id: string) => {
    try {
      await send("DELETE", `/api/site/waiting/${kind}/${id}`);
      setSaid(kind === "question" ? "The question is deleted from your website." : "The message is deleted from your website.");
      await load();
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setSaid("Sosia could not delete that on your website. Nothing was changed.");
    }
  };

  const total = loaded.state === "ready" ? loaded.waiting.questions.length + loaded.waiting.messages.length : 0;
  return (
    <section aria-labelledby="from-website" className="from-website">
      <h2 id="from-website" ref={title} tabIndex={-1}>From your website</h2>
      <div className="visually-hidden" role="status" aria-atomic="true">
        {said}
      </div>
      {loaded.state === "loading" && <p className="soft">Asking your website…</p>}
      {loaded.state === "unlinked" && <LinkForm onLinked={load} onSessionEnded={onSessionEnded} />}
      {loaded.state === "failed" && (
        <>
          {/* Only a website that did not answer is an alert; a link that cannot be read is said quietly beside the suggestions. */}
          {loaded.site ? <p role="alert">{loaded.message}</p> : <p className="soft">{loaded.message}</p>}
          <p>
            <button type="button" className="btn mo-press" onClick={() => void load()}>
              Ask again
            </button>
          </p>
          {loaded.site && <Unlink onDone={load} />}
        </>
      )}
      {loaded.state === "ready" && (
        <>
          <p className="soft">
            From {loaded.site?.address}. {total === 0 ? "Nothing waits there." : "Your twin said it would check these with you. It never said no."}
          </p>
          {loaded.waiting.questions.length > 0 && (
            <ul className="asks" aria-label="Questions your twin could not answer">
              {loaded.waiting.questions.map((q) => (
                <Question key={q.id} q={q} onDone={() => done("question", q.id)} />
              ))}
            </ul>
          )}
          {loaded.waiting.messages.length > 0 && (
            <ul className="asks" aria-label="Messages from visitors">
              {loaded.waiting.messages.map((m) => (
                <Message key={m.id} m={m} onDone={() => done("message", m.id)} />
              ))}
            </ul>
          )}
          <p>
            <button type="button" className="btn mo-press" onClick={() => void load()}>
              Ask your website again
            </button>
          </p>
          <Unlink onDone={load} />
        </>
      )}
    </section>
  );
}

function Question({ q, onDone }: { q: SiteQuestion; onDone: () => void }) {
  const id = `site-q-${q.id}`;
  return (
    <li className="ask" aria-labelledby={id}>
      <h3 id={id}>“{q.question}”</h3>
      <p className="soft">A visitor asked · {day(q.at)}</p>
      <button type="button" className="btn mo-press" aria-describedby={id} onClick={onDone}>
        Done with it
      </button>
    </li>
  );
}

function Message({ m, onDone }: { m: SiteMessage; onDone: () => void }) {
  const id = `site-m-${m.id}`;
  return (
    <li className="ask" aria-labelledby={id}>
      <h3 id={id}>{m.name ? `${m.name} wrote` : "A visitor wrote"}</h3>
      <p>{m.text}</p>
      <p className="soft">
        Reach them at {m.reach} · {day(m.at)}
      </p>
      <button type="button" className="btn mo-press" aria-describedby={id} onClick={onDone}>
        Done with it
      </button>
    </li>
  );
}

function LinkForm({ onLinked, onSessionEnded }: { onLinked: () => void; onSessionEnded: () => void }) {
  const [address, setAddress] = useState("");
  const [token, setToken] = useState("");
  const [problem, setProblem] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await send("PUT", "/api/site", { address, token });
      onLinked();
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "Sosia could not save the link.");
    }
  };
  return (
    <form onSubmit={submit} aria-describedby="site-link-says">
      <p id="site-link-says" className="soft">
        If you put Ask my twin on your website, link it here. Sosia asks your website for what waits; your website never calls this computer.
      </p>
      <label htmlFor="site-address">Your website's address</label>
      <input id="site-address" type="url" required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://ask.example.org" />
      <label htmlFor="site-token">Owner token from site.json</label>
      <input id="site-token" type="password" required minLength={32} autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      {problem && <p role="alert">{problem}</p>}
      <button type="submit" className="btn mo-press">
        Link my website
      </button>
    </form>
  );
}

function Unlink({ onDone }: { onDone: () => void }) {
  return (
    <p>
      <button
        type="button"
        className="btn mo-press"
        onClick={async () => {
          await send("DELETE", "/api/site").catch(() => undefined);
          onDone();
        }}
      >
        Unlink my website
      </button>
    </p>
  );
}
