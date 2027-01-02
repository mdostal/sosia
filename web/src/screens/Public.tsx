// The public copy (story ap-30). A new file, written fresh, with only what the
// owner made public: the pieces, their words, the skills they prove, what the
// owner offers and how to reach them. The owner sees what goes, what stays out
// and what changed, and says yes to exactly that. Nothing is sent anywhere.
import { useCallback, useEffect, useId, useState } from "react";

import { ApiError, get, send, type PublicAbout, type PublicCopyState, type PublicItem, type PublicPlan } from "../api.ts";
import { State } from "../parts/State.tsx";
import { openHref } from "../route.ts";

type Loaded = { state: "loading" } | { state: "error"; message: string } | { state: "newer" } | { state: "ready"; plan: PublicPlan };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function Public({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [said, setSaid] = useState("");
  const [error, setError] = useState<string | null>(null);

  const ended = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "session_ended") onSessionEnded();
      return e instanceof ApiError ? e.message : "Something went wrong in Sosia.";
    },
    [onSessionEnded],
  );

  const load = useCallback(() => {
    get<PublicPlan>("/api/public")
      .then((plan) => setLoaded({ state: "ready", plan }))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === "newer_format") return setLoaded({ state: "newer" });
        setLoaded({ state: "error", message: ended(e) });
      });
  }, [ended]);

  useEffect(load, [load]);

  const saveAbout = async (about: PublicAbout) => {
    setError(null);
    setSaid("");
    try {
      const plan = await send<PublicPlan>("PUT", "/api/public/about", about);
      setLoaded({ state: "ready", plan });
      setSaid("Saved. Look at the copy again before you write it.");
    } catch (e) {
      setError(ended(e));
    }
  };

  const write = async (print: string) => {
    setError(null);
    setSaid("");
    try {
      const answer = await send<{ written: boolean; plan: PublicPlan }>("POST", "/api/public", { print });
      setLoaded({ state: "ready", plan: answer.plan });
      setSaid("The public copy is written in your Sosia folder. Nothing was sent anywhere.");
    } catch (e) {
      if (e instanceof ApiError && e.code === "not_seen") {
        setError("What would go changed while you looked. Here it is again; nothing was written.");
        load();
        return;
      }
      setError(ended(e));
    }
  };

  return (
    <div className="settings seen public">
      <h1>Public copy</h1>
      <p className="soft pub-back">
        <a className="mo-link back" href="#/settings">
          Back to settings
        </a>
      </p>
      <p className="soft">
        A new file with only what you made public, for a website to read. Everything else is not in it at all. Your twin is never on the internet, and Sosia sends this file nowhere: you put it where you want.
      </p>
      {loaded.state === "loading" && <p role="status">Opening…</p>}
      {loaded.state === "newer" && <State kind="newer_format" />}
      {loaded.state === "error" && <p role="alert">{loaded.message}</p>}
      {loaded.state === "ready" && <Ready key={loaded.plan.print} plan={loaded.plan} onSaveAbout={saveAbout} onWrite={write} />}
      {error && <p role="alert">{error}</p>}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {said}
      </div>
    </div>
  );
}

function Ready({ plan, onSaveAbout, onWrite }: { plan: PublicPlan; onSaveAbout: (about: PublicAbout) => Promise<void>; onWrite: (print: string) => Promise<void> }) {
  const [writing, setWriting] = useState(false);
  const changes = plan.changes;
  const same = changes !== null && !changes.about && changes.added.length + changes.removed.length + changes.changed.length + changes.skillsAdded.length + changes.skillsRemoved.length === 0;
  // Nothing goes, and no copy out there must be replaced: then there is nothing to say yes to.
  const empty = plan.pieces.length + plan.skills.length === 0 && !Object.values(plan.about).some(Boolean) && (changes === null || same) && !plan.copies.some((copy) => copy.state === "replace");
  const out = (
    [
      [plan.out.private, "private piece", "private pieces"],
      [plan.out.described, "piece that may only be described", "pieces that may only be described"],
      [plan.out.unmarked, "piece you have not marked public", "pieces you have not marked public"],
      [plan.out.changed, "piece that changed since you chose", "pieces that changed since you chose"],
      [plan.out.held, "piece that is held", "pieces that are held"],
      [plan.out.unnamedClient, "client you have not said may be named", "clients you have not said may be named"],
      [plan.out.outsideWork ?? 0, "piece about life outside work", "pieces about life outside work"],
      [plan.out.unconfirmed, "skill or fact you have not said yes to", "skills and facts you have not said yes to"],
    ] as const
  ).filter(([n]) => n > 0);
  const naming = plan.pieces.filter((piece) => piece.people.length > 0);

  const waiting = (Heading: "h2" | "h3") =>
    plan.waiting.length > 0 && (
      <>
        <Heading>Waiting for your yes</Heading>
        <p className="soft">
          These would go once you say yes to them in{" "}
          <a className="mo-link" href="#/waiting">
            Waiting
          </a>
          .
        </p>
        <ul>
          {plan.waiting.map((item) => (
            <li key={item.link}>
              <a className="mo-link" href={openHref(item.link)}>
                {item.title}
              </a>
            </li>
          ))}
        </ul>
      </>
    );

  if (empty)
    return (
      <>
        <p>Nothing would go yet: open a piece and mark it public, or fill in About you, and it stands here.</p>
        <Copies copies={plan.copies} />
        <AboutForm about={plan.about} onSave={onSaveAbout} />
        {waiting("h2")}
      </>
    );

  return (
    <>
      <Copies copies={plan.copies} />

      <AboutForm about={plan.about} onSave={onSaveAbout} />

      {changes && (
        <section aria-labelledby="public-changes" className="mo-appear">
          <h2 id="public-changes">What changed since your last copy</h2>
          {same && <p className="soft">Nothing. A new copy would hold the same.</p>}
          {changes.about && <p>What you offer or how to reach you changed.</p>}
          <ChangeList title="Would go in" items={changes.added} />
          <ChangeList title="Would come out" items={changes.removed} />
          <ChangeList title="Would say something else" items={changes.changed} />
          <ChangeList title="Skills that would go in" items={named(changes.skillsAdded)} />
          <ChangeList title="Skills that would come out" items={named(changes.skillsRemoved)} />
        </section>
      )}

      <section aria-labelledby="public-skills">
        <h2 id="public-skills">Skills that would go</h2>
        <small className="soft">Only proof from public pieces counts here.</small>
        {plan.skills.length === 0 && <p className="soft">No skill would go.</p>}
        <ul className="rws">
          {plan.skills.map((skill) => (
            <li key={skill.link} className="rw">
              <span>
                <b>{skill.name}</b>
                <span className="soft">
                  {skill.answer}
                  {skill.level ? `, ${skill.level}` : ""}, {skill.proofMeans}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="public-pieces">
        <h2 id="public-pieces">Pieces that would go, and what each would say</h2>
        {naming.length > 0 && (
          <p>
            <span className="mark ask">{count(naming.length, "piece names", "pieces name")} somebody else</span> Look at those before you say yes.
          </p>
        )}
        {plan.pieces.length === 0 && <p className="soft">No piece would go.</p>}
        <ul className="rws">
          {plan.pieces.map((piece) => (
            <li key={piece.link} className="rw">
              <span>
                <a className="mo-link" href={openHref(piece.link)}>
                  {piece.title}
                </a>
                <span className="soft">
                  {piece.from}
                  {piece.date ? `, ${piece.date}` : ""}
                  {piece.where ? `, ${piece.where}` : ""}
                </span>
                {piece.words && <q>{piece.words}</q>}
                {piece.skills.length > 0 && <span className="soft">Backs {piece.skills.join(", ")}</span>}
                {piece.people.length > 0 && <span className="mark ask">Names somebody else: {piece.people.join(", ")}</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {(out.length > 0 || plan.waiting.length > 0) && (
        <section aria-labelledby="public-out">
          <h2 id="public-out">What stays out</h2>
          <small className="soft">These are not in the file at all, not even hidden.</small>
          <ul>
            {out.map(([n, one, many]) => (
              <li key={one}>{count(n, one, many)}</li>
            ))}
          </ul>
          {waiting("h3")}
        </section>
      )}

      <section aria-labelledby="public-write">
        <h2 id="public-write">Write it</h2>
        <p className="soft">Yes to exactly what is above. It goes to public.db in your Sosia folder; Sosia sends it nowhere.</p>
        <button
          type="button"
          className="btn mo-press"
          disabled={writing}
          onClick={() => {
            setWriting(true);
            void onWrite(plan.print).finally(() => setWriting(false));
          }}
        >
          {plan.copies.length ? "Yes, write a new copy" : "Yes, write the copy"}
        </button>
      </section>
    </>
  );
}

function Copies({ copies }: { copies: PublicCopyState[] }) {
  if (copies.length === 0) return null;
  const old = copies.filter((copy) => copy.state === "replace");
  return (
    <section aria-labelledby="public-copies">
      <h2 id="public-copies">Copies you made</h2>
      {old.length > 0 && (
        <p role="alert">
          <span className="mark no">{count(old.length, "copy holds", "copies hold")} what may no longer go</span> Replace {old.length === 1 ? "it" : "them"} with a new copy wherever you put {old.length === 1 ? "it" : "them"}.
        </p>
      )}
      <ul className="rws">
        {copies.map((copy) => (
          <li key={`${copy.file} ${copy.madeAt}`} className="rw">
            <span>
              <b>{copy.file}</b>
              <span className="soft">Made {copy.madeAt}</span>
              {copy.missing && <span className="soft">Not where it was written</span>}
            </span>
            <span className="rw-do">
              {copy.state === "current" && <span className="mark ok">Up to date</span>}
              {copy.state === "behind" && <span className="mark ask">Lacks {count(copy.new, "new thing", "new things")}</span>}
              {copy.state === "replace" && <span className="mark no">Must be replaced</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const named = (names: string[]): PublicItem[] => names.map((name) => ({ link: name, title: name, words: null, from: null }));

function ChangeList({ title, items }: { title: string; items: PublicItem[] }) {
  if (items.length === 0) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul>
        {items.map((item) => (
          <li key={item.link}>
            {/* Two pieces can have the same title: "profile". Its words and where it came from tell them apart. */}
            {item.title ?? "A piece that is no longer in your twin"}
            {item.words && item.words !== item.title && <> <q>{item.words}</q></>}
            {item.from && item.from !== item.title && <span className="soft"> {item.from}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

function AboutForm({ about, onSave }: { about: PublicAbout; onSave: (about: PublicAbout) => Promise<void> }) {
  const ids = { name: useId(), offers: useId(), reach: useId() };
  const [draft, setDraft] = useState(about);
  const set = (key: keyof PublicAbout) => (event: { target: { value: string } }) => setDraft({ ...draft, [key]: event.target.value });
  return (
    <section aria-labelledby="public-about">
      <h2 id="public-about">About you</h2>
      <form
        className="pick"
        aria-label="About you"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave(draft);
        }}
      >
        <label htmlFor={ids.name}>The name to show</label>
        <input id={ids.name} value={draft.name} onChange={set("name")} maxLength={120} autoComplete="off" />
        <label htmlFor={ids.offers}>What you offer</label>
        <textarea id={ids.offers} value={draft.offers} onChange={set("offers")} maxLength={2000} rows={3} />
        <label htmlFor={ids.reach}>How to reach you</label>
        <input id={ids.reach} value={draft.reach} onChange={set("reach")} maxLength={500} autoComplete="off" />
        <button type="submit" className="btn mo-press">
          Save
        </button>
      </form>
    </section>
  );
}
