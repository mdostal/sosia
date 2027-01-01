// Settings: who thinks with your twin (stories ap-04 and ap-25). What is on
// this computer comes first (Ollama, and Heimdall when it runs here and can
// carry a request), the owner's own key second. Choosing here sends nothing: a
// model is saved only with "Use", and asked only with "Try it".
//
// There is no sign-in to Claude or ChatGPT here, and never will be: Sosia
// does not read or keep another program's sign-in. When the owner has signed
// in to the claude command themselves, Sosia can start that command (ap-24);
// it only asks whether it is signed in, and never sees how.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AutoSwitch } from "../parts/AutoSwitch.tsx";
import { Desktop } from "../parts/Desktop.tsx";
import { OtherDevices } from "../parts/OtherDevices.tsx";

import { DataFlow } from "../parts/DataFlow.tsx";
import { lessMotion, Opening } from "../parts/Opening.tsx";
import { ApiError, backUp, get, restore, send, type HeimdallHere, type ModelAnswer, type ModelView, type Provider, type SidesView, type TryAnswer, type VoiceStyle } from "../api.ts";
import { KeyPick } from "../parts/KeyPick.tsx";
import { Tabs, type Tab } from "../parts/Tabs.tsx";
import { WayBack } from "../parts/WayBack.tsx";
import { ToneRules } from "../parts/ToneRules.tsx";
import { switchTheme, type Theme } from "../theme.ts";

type Picked = "ollama" | "claude" | "heimdall" | "own" | null;
type Own = Exclude<Provider, "ollama" | "claude" | "heimdall">;

const OWN: Array<{ id: Own; label: string; to: string }> = [
  { id: "anthropic", label: "Anthropic", to: "Anthropic" },
  { id: "openai", label: "OpenAI", to: "OpenAI" },
  { id: "google", label: "Google", to: "Google" },
  { id: "address", label: "Another address", to: "" },
];

const LOOPBACK = /^(localhost|\[::1\]|127(\.\d{1,3}){3})$/;

/** Who would get what the twin finds, before anything is saved: a company, a host, or null for this computer. */
function receiver(provider: Own, address: string): string | null {
  if (provider !== "address") return OWN.find((o) => o.id === provider)!.to;
  try {
    const url = new URL(address.trim());
    return LOOPBACK.test(url.hostname) ? null : url.host;
  } catch {
    return "the address you give";
  }
}

const sends = (to: string) => `What your twin finds for a question is sent to ${to}; held pieces never are.`;

const pickedFor = (model: ModelView | null): Picked => (model ? (model.provider === "ollama" || model.provider === "claude" || model.provider === "heimdall" ? model.provider : "own") : null);

function claudeSays(found: ModelAnswer["here"]["claude"]): string {
  if (found.signedIn) return "Ready: you are signed in. It uses your own plan, no key needed.";
  if (found.installed) return "Found, not signed in. Run claude in a terminal and sign in there.";
  return "Not found on this computer.";
}

export function Settings({ section = null, onSessionEnded, onGoneBack = () => {} }: { section?: string | null; onSessionEnded: () => void; onGoneBack?: () => void }) {
  const [answer, setAnswer] = useState<ModelAnswer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked>(null);

  const ended = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      return error instanceof ApiError ? error.message : "Something went wrong in Sosia.";
    },
    [onSessionEnded],
  );

  useEffect(() => {
    let live = true;
    get<ModelAnswer>("/api/model")
      .then((found) => {
        if (!live) return;
        setAnswer(found);
        // Ready and nothing chosen yet: its button shows at once. Nothing is chosen or sent until it is pressed.
        setPicked(pickedFor(found.model) ?? (found.here.claude.signedIn ? "claude" : null));
      })
      .catch((error: unknown) => live && setLoadError(ended(error)));
    return () => {
      live = false;
    };
  }, [ended]);

  const saved = (model: ModelView) => setAnswer((was) => (was ? { ...was, model, problem: undefined } : was));

  if (loadError) {
    return (
      <>
        <h1>Settings</h1>
        <p role="alert">{loadError}</p>
      </>
    );
  }
  if (!answer) {
    return (
      <>
        <h1>Settings</h1>
        <p role="status">Looking at what is on this computer…</p>
      </>
    );
  }

  const { model, here } = answer;
  const ollama = here.ollama;
  const claude = here.claude;
  const heimdall = here.heimdall;
  const portunus = here.portunus === true;
  // Offered only when it can carry a request. One already in use stays visible, so it can be changed.
  const showHeimdall = Boolean(heimdall?.offered) || pickedFor(model) === "heimdall";
  const inUse = (which: Picked) => pickedFor(model) === which;
  const modelTabs: Array<Tab<NonNullable<Picked>>> = [
    {
      id: "ollama",
      label: "Ollama",
      hint: ollama.running
        ? `Found, ${ollama.models.length} ${ollama.models.length === 1 ? "model" : "models"}. Nothing leaves this computer.`
        : "Not running on this computer. Free, and nothing leaves this computer.",
    },
    { id: "claude", label: "Claude on this computer", hint: claudeSays(claude) },
    ...(showHeimdall
      ? [
          {
            id: "heimdall" as const,
            label: "Heimdall",
            hint: heimdall?.offered
              ? `Runs here and picks one of your plans that works${heimdall.available ? "" : "; none can answer right now"}. No provider key here.`
              : "Does not answer on this computer right now.",
          },
        ]
      : []),
    { id: "own", label: "Your own key", hint: inUse("own") && model ? `${model.model}, ${model.to}` : "Anthropic, OpenAI, Google or another address" },
  ];
  // What works at once comes first.
  if (claude.signedIn) modelTabs.sort((a, b) => Number(b.id === "claude") - Number(a.id === "claude"));
  for (const tab of modelTabs) {
    if (!inUse(tab.id)) continue;
    tab.mark = tab.id === "ollama" && !ollama.running ? <span className="chip stopped">Chosen, but not running</span> : <span className="chip ok">In use</span>;
  }

  return (
    <div className="settings">
      <h1>Settings</h1>
      <section aria-labelledby="who">
        <h2 id="who">Who thinks with your twin</h2>
        <small className="soft">What the twin finds for a question is sent to the one you pick. Held pieces never are.</small>
        {answer.problem && <p role="alert">{answer.problem}</p>}
        {!model && <p className="todo">No model is chosen yet. Search and your records work without one; talking to your twin needs one.</p>}
        <Tabs label="Who thinks with your twin" tabs={modelTabs} on={picked} onPick={setPicked} />
        {picked === "ollama" && <OllamaPart found={ollama} model={model} onSaved={saved} ended={ended} />}
        {picked === "claude" && <ClaudePart found={claude} model={model} onSaved={saved} ended={ended} />}
        {picked === "heimdall" && <HeimdallPart found={heimdall} model={model} portunus={portunus} onSaved={saved} ended={ended} />}
        {picked === "own" && <OwnPart model={model} portunus={portunus} onSaved={saved} ended={ended} />}
        {model && <TryPart key={`${model.provider} ${model.model} ${model.address ?? ""} ${model.hasKey} ${model.keyFrom ?? ""}`} model={model} stopped={inUse("ollama") && !ollama.running} ended={ended} />}
        <DataFlow model={model} />
      </section>
      <YourSides />
      <CardsShown />
      <LightAndDark onSessionEnded={onSessionEnded} />
      <Desktop />
      <OtherDevices />
      <section aria-labelledby="who-may-see">
        <h2 id="who-may-see">Who may see it</h2>
        <small className="soft">What a neighbour, an agent or anybody but you may see. New pieces are private.</small>
        <p>
          <a className="mo-link" href="#/seen">
            Choose who may see what
          </a>
        </p>
      </section>
      <section aria-labelledby="public-copy">
        <h2 id="public-copy">Public copy</h2>
        <small className="soft">A file with only what you made public, for a website. Your twin stays here.</small>
        <p>
          <a className="mo-link" href="#/public">
            Make a public copy
          </a>
        </p>
      </section>
      <section aria-labelledby="neighbours">
        <h2 id="neighbours">Neighbours</h2>
        <small className="soft">Other programs that may ask your twin, such as a job finder or a receptionist. None is needed.</small>
        <p>
          <a className="mo-link" href="#/neighbours">
            Connect other programs
          </a>
        </p>
      </section>
      <Updates ended={ended} />
      <AutoSwitch focusNow={section === "automatic"} onSessionEnded={onSessionEnded} />
      <WayBack onSessionEnded={onSessionEnded} onGoneBack={onGoneBack} />
      <AutomaticBackups onSessionEnded={onSessionEnded} />
      <BackUp onSessionEnded={onSessionEnded} />
      <OpeningAgain />
    </div>
  );
}

type UpdateAnswer = {
  on: boolean;
  looked: boolean;
  why?: string;
  say: string;
  upToDate?: boolean;
  package: string;
  offer?: { version: string; kind: string; summary: string; changes: string[]; breaks: { plain: string }[] };
  installed?: boolean;
  restartAvailable?: boolean;
  waiting?: boolean;
  how?: string;
};

/** What a checked release means, and the switch that stops looking. A private release page is "can't reach releases", never "up to date". */
export function Updates({ ended }: { ended: (error: unknown) => string }) {
  const [view, setView] = useState<UpdateAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = () => get<UpdateAnswer>("/api/update")
      .then((found) => live && setView(found))
      .catch(() => live && setView({ on: true, looked: false, why: "unreachable", say: "Can't reach releases.", package: "none" }));
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [ended]);
  const agree = () => {
    send<UpdateAnswer>("POST", "/api/update", { agree: true, version: view?.offer?.version })
      .then(setView)
      .catch((err: unknown) => setError(ended(err)));
  };
  const toggle = () => {
    if (!view) return;
    send<UpdateAnswer>("PUT", "/api/update", { on: !view.on })
      .then(setView)
      .catch((err: unknown) => setError(ended(err)));
  };
  const act = (action: "look" | "restart") => {
    setError(null);
    send<UpdateAnswer>("POST", "/api/update", { [action]: true })
      .then((found) => {
        if (!here.current) return;
        setView(found);
        if (action === "restart") hearBack(8);
      })
      .catch((err: unknown) => setError(ended(err)));
  };
  // A restart ends this page. While it is still here, it asks how that went: a refusal is said at once.
  const again = useRef<number | undefined>(undefined);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      window.clearTimeout(again.current);
    };
  }, []);
  const hearBack = (times: number) => {
    window.clearTimeout(again.current);
    again.current = window.setTimeout(() => {
      get<UpdateAnswer>("/api/update").then(
        (found) => here.current && setView(found),
        () => here.current && times > 1 && hearBack(times - 1),
      );
    }, 1000);
  };
  const offer = view?.offer;
  const changes = offer?.changes.filter(change => change !== offer.summary) ?? [];
  return (
    <section aria-labelledby="updates">
      <h2 id="updates">Updates</h2>
      {error && <p role="alert">{error}</p>}
      {!view && !error && <p aria-live="polite">Looking for a release…</p>}
      {view && (
        <>
          <p aria-live="polite">{view.why === "unreachable" ? "Can't reach releases." : view.say}</p>
          {offer && (
            <p>
              {offer.version}, {offer.kind}. {offer.summary}
            </p>
          )}
          {changes.length > 0 && (
            <ul>
              {changes.map((change, i) => <li key={i}>{change}</li>)}
            </ul>
          )}
          {offer?.breaks.map((change, i) => <p key={i}>{change.plain}</p>)}
          {view.how && <p>{view.how}</p>}
          {view.installed && view.restartAvailable && (
            <p><button type="button" className="btn mo-press" onClick={() => act("restart")}>Restart to use {offer?.version}</button></p>
          )}
          {!view.installed && <p><button type="button" className="btn" disabled={!view.on} onClick={() => act("look")}>Look now</button></p>}
          {view.waiting && (
            <p>
              <button type="button" className="btn mo-press" onClick={agree}>
                Install this update
              </button>
            </p>
          )}
          <p>
            <button type="button" className="btn" onClick={toggle}>
              {view.on ? "Turn updates off" : "Turn updates on"}
            </button>
          </p>
        </>
      )}
    </section>
  );
}

/** The opening film, played again when asked (`opening` in motion.yaml). Never with less motion. */
export function OpeningAgain() {
  const [playing, setPlaying] = useState(false);
  const [still, setStill] = useState(false);
  const again = useRef<HTMLButtonElement>(null);
  return (
    <section aria-labelledby="opening-again">
      <h2 id="opening-again">The opening film</h2>
      <small className="soft">The short film Sosia opened with the first time. It plays only when you ask.</small>
      <p>
        <button
          ref={again}
          type="button"
          className="btn mo-press"
          onClick={() => {
            if (lessMotion()) return setStill(true);
            setPlaying(true);
          }}
        >
          Play the opening again
        </button>
      </p>
      {still && <p role="status">Less motion is asked for on this computer, so the film is not played.</p>}
      {playing && (
        <Opening
          onDone={() => {
            setPlaying(false);
            setTimeout(() => again.current?.focus(), 0);
          }}
        />
      )}
    </section>
  );
}

type Restore = { file: File; asking: boolean } | null;

/**
 * Back up and move (ap-10): the whole folder in one file, and that file read
 * back on another computer. The model key and the owner token stay out of it,
 * so a restored twin asks for its model again and makes a new owner token;
 * the neighbours move with it. A restore over a twin asks first, and keeps the
 * twin that was there aside, whole.
 */
export function BackUp({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [working, setWorking] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [keyNeeded, setKeyNeeded] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [pending, setPending] = useState<Restore>(null);
  const fileId = useId();
  const askId = useId();

  const failed = (error: unknown) => {
    if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
    setRefused(error instanceof ApiError ? error.message : "Something went wrong in Sosia.");
  };

  const makeOne = async () => {
    setWorking(true);
    setSaid(null);
    setRefused(null);
    try {
      const { blob, name } = await backUp();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      setSaid(`Saved ${name}. A copy stays in the twin's folder, under backups.`);
    } catch (error) {
      failed(error);
    } finally {
      setWorking(false);
    }
  };

  const putBack = async (file: File, replace: boolean) => {
    setWorking(true);
    setSaid(null);
    setRefused(null);
    setKeyNeeded(false);
    try {
      const done = await restore(file, replace);
      setPending(null);
      setSaid(`Restored ${done.files} ${done.files === 1 ? "file" : "files"}.${done.aside ? ` The twin that was here is kept aside, whole, in ${done.aside}.` : ""}${done.newOwnerToken ? " Your own chat got a new token; the old one no longer works." : ""}`);
      setKeyNeeded(done.keyNeeded);
    } catch (error) {
      if (!replace && error instanceof ApiError && /already holds a twin/.test(error.message)) setPending({ file, asking: true });
      else {
        setPending(null);
        failed(error);
      }
    } finally {
      setWorking(false);
    }
  };

  return (
    <section aria-labelledby="back-up">
      <h2 id="back-up">Back up and move</h2>
      <small className="soft">Everything your twin holds goes in one file, to keep or to open on another computer. The model key is never in it; you give it again there. Your own chat's token is never in it either; a new one is made there. The programs you let in under Neighbours move with it and keep working.</small>
      <p>
        <button type="button" className="btn mo-press" disabled={working} onClick={() => void makeOne()}>
          Back up
        </button>
      </p>
      <p>
        {/* The browser's own input takes the keyboard and the screen reader; the label is what shows. */}
        <span className="file-pick">
          <input
            id={fileId}
            className="visually-hidden"
            type="file"
            accept=".sosia"
            disabled={working}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void putBack(file, false);
            }}
          />
          <label htmlFor={fileId} className="btn mo-press">
            Restore from a backup file
          </label>
        </span>
      </p>
      {pending?.asking && (
        <div role="alertdialog" aria-labelledby={askId} className="backup-ask mo-appear">
          <p id={askId}>
            <b>Replace this twin?</b>
          </p>
          <p>The backup takes the place of the twin here. The twin here is not deleted: it is kept aside, whole, next to this folder.</p>
          <p>
            <button type="button" className="btn mo-press" disabled={working} onClick={() => void putBack(pending.file, true)}>
              Replace it
            </button>{" "}
            <button type="button" className="btn mo-press" disabled={working} onClick={() => setPending(null)}>
              Keep this twin
            </button>
          </p>
        </div>
      )}
      {said && <p className="said">{said}</p>}
      {keyNeeded && <p className="todo">The backup holds no model key. Choose your model again above before you talk to your twin.</p>}
      {refused && <p role="alert">{refused}</p>}
    </section>
  );
}

/** The sides of one life, as rows of a name and its tone (so-17). A read that fails leaves the rest of the settings alone. */
function YourSides() {
  const [view, setView] = useState<SidesView | null>(null);
  useEffect(() => {
    let live = true;
    get<SidesView>("/api/sides")
      .then((found) => live && setView(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return (
    <section aria-labelledby="your-sides">
      <h2 id="your-sides">Your sides</h2>
      <small className="soft">Skills cross between them. Pieces only with your yes.</small>
      {view && view.sides.length === 0 && <p className="todo">No side yet. Work, a hobby and private life can each be one.</p>}
      {view && view.sides.length > 0 && (
        <ul className="rws">
          {view.sides.map((side) => (
            <li key={side.id} className="rw">
              <span>
                <b>{side.name}</b>
                <ToneRules tone={side.tone} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {view && view.waiting > 0 && <p className="waits">{`${view.waiting} ${view.waiting === 1 ? "piece waits" : "pieces wait"} for a side.`}</p>}
      <p>
        <a className="mo-link" href="#/sides">
          Change your sides
        </a>
      </p>
    </section>
  );
}

const STYLES: { style: VoiceStyle; title: string; says: string }[] = [
  { style: "hand", title: "Hand of cards", says: "Two cards in your hand. Keep the one that is you." },
  { style: "both", title: "Both on one card", says: "Both versions on one card. Throw away the one less like you." },
  { style: "one", title: "One card yes or no", says: "One version at a time. Say whether it sounds like you." },
  { style: "mix", title: "Mix it up", says: "A different way each round." },
];

/** How cards are shown (vt-06). Only there when there are cards; a change counts from the next round. */
function CardsShown() {
  const [style, setStyle] = useState<VoiceStyle | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const [now, earlier] = await Promise.all([
        get<{ round: unknown; waiting: number }>("/api/voice/round"),
        get<{ items: unknown[] }>("/api/voice/earlier"),
      ]);
      if (now.round === null && now.waiting === 0 && earlier.items.length === 0) return;
      const found = await get<{ style: VoiceStyle }>("/api/voice/style");
      if (live) setStyle(found.style);
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (!style) return null;
  const choose = async (next: VoiceStyle) => {
    if (next === style) return;
    try {
      const saved = await send<{ style: VoiceStyle }>("PUT", "/api/voice/style", { style: next });
      setStyle(saved.style);
      setSaid("Saved. It counts from the next round.");
    } catch (error) {
      setSaid(error instanceof ApiError ? error.message : "It could not be saved. Try again.");
    }
  };
  return (
    <section aria-labelledby="cards-shown">
      <h2 id="cards-shown">How cards are shown</h2>
      <small className="soft">For the cards about how you sound. A round in progress keeps its way.</small>
      <Tabs
        label="How cards are shown"
        tabs={STYLES.map((o) => ({ id: o.style, label: o.title, hint: o.says, mark: style === o.style && <span className="chip ok">In use</span> }))}
        on={style}
        onPick={(id) => void choose(id)}
      />
      {said && <p role="status">{said}</p>}
    </section>
  );
}

const THEMES: { theme: Theme; title: string; says: string }[] = [
  { theme: "system", title: "System", says: "Light or dark as this computer is." },
  { theme: "light", title: "Light", says: "Always light." },
  { theme: "dark", title: "Dark", says: "Always dark." },
];

/** Light or dark (PANT-4406), kept in the twin's folder. A change is drawn over the page (`theme-switch` in motion.yaml). */
function LightAndDark({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    get<{ theme: Theme }>("/api/theme")
      .then((found) => live && setTheme(found.theme))
      .catch(() => live && setTheme("system"));
    return () => {
      live = false;
    };
  }, []);
  if (!theme) return null;
  const choose = async (next: Theme) => {
    if (next === theme) return;
    try {
      const saved = await send<{ theme: Theme }>("PUT", "/api/theme", { theme: next });
      setTheme(saved.theme);
      switchTheme(saved.theme);
      setSaid(null);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      setSaid(error instanceof ApiError ? error.message : "It could not be saved. Try again.");
    }
  };
  return (
    <section aria-labelledby="light-and-dark">
      <h2 id="light-and-dark">Light and dark</h2>
      <small className="soft">Kept with your twin, so it stays the same at every start.</small>
      <Tabs
        label="Light and dark"
        tabs={THEMES.map((o) => ({ id: o.theme, label: o.title, hint: o.says, mark: theme === o.theme && <span className="chip ok">In use</span> }))}
        on={theme}
        onPick={(id) => void choose(id)}
      />
      {said && <p role="alert">{said}</p>}
    </section>
  );
}

type Ended = (error: unknown) => string;

function OllamaPart({ found, model, onSaved, ended }: { found: ModelAnswer["here"]["ollama"]; model: ModelView | null; onSaved: (m: ModelView) => void; ended: Ended }) {
  const id = useId();
  const [chosen, setChosen] = useState(model?.provider === "ollama" && found.models.includes(model.model) ? model.model : (found.models[0] ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!found.running) {
    return (
      <div className="pick" role="group" aria-label="Ollama">
        <p>Ollama runs models on this computer, so nothing leaves it. To use it:</p>
        <ol>
          <li>Get Ollama from ollama.com and start it.</li>
          <li>
            Fetch a model, for example <code>ollama pull llama3.2</code>.
          </li>
          <li>Open these settings again. Its models show here.</li>
        </ol>
      </div>
    );
  }
  if (found.models.length === 0) {
    return (
      <div className="pick" role="group" aria-label="Ollama">
        <p>
          Ollama runs, but has no model yet. Fetch one, for example <code>ollama pull llama3.2</code>, then open these settings again.
        </p>
      </div>
    );
  }

  const use = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved((await send<{ model: ModelView }>("PUT", "/api/model", { provider: "ollama", model: chosen })).model);
    } catch (e) {
      setError(ended(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="pick"
      aria-label="Ollama"
      onSubmit={(event) => {
        event.preventDefault();
        void use();
      }}
    >
      <label htmlFor={id}>Model</label>
      <select id={id} value={chosen} onChange={(event) => setChosen(event.target.value)}>
        {found.models.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <p className="soft">Nothing leaves this computer. Sosia asks Ollama nothing until you use it.</p>
      <button type="submit" className="btn mo-press" disabled={busy}>
        Use this model
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function ClaudePart({ found, model, onSaved, ended }: { found: ModelAnswer["here"]["claude"]; model: ModelView | null; onSaved: (m: ModelView) => void; ended: Ended }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!found.signedIn) {
    return (
      <div className="pick" role="group" aria-label="Claude on this computer">
        {found.installed ? (
          <p>
            The claude command is on this computer but not signed in. Run <code>claude</code> in a terminal and sign in there, then open these settings again.
            Sosia never signs in for you.
          </p>
        ) : (
          <p>
            No claude command was found on this computer. If you use one, install it and sign in there, then open these settings again. Or choose Ollama or your
            own key.
          </p>
        )}
      </div>
    );
  }

  const use = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved((await send<{ model: ModelView }>("PUT", "/api/model", { provider: "claude", model: "default" })).model);
    } catch (e) {
      setError(ended(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="pick"
      aria-label="Claude on this computer"
      onSubmit={(event) => {
        event.preventDefault();
        void use();
      }}
    >
      <p className="sends">{sends("Anthropic, on your own plan")}</p>
      <button type="submit" className="btn mo-press" disabled={busy || model?.provider === "claude"}>
        {model?.provider === "claude" ? "Claude is in use" : "Use Claude"}
      </button>
      <small className="soft">
        Sosia starts the claude command you signed in to and reads its answer. It never sees your sign-in. The command reads your twin through Sosia and gets no
        other tool, and it answers only you, never a neighbour or a caller.
      </small>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function HeimdallPart({ found, model, portunus, onSaved, ended }: { found: HeimdallHere | undefined; model: ModelView | null; portunus: boolean; onSaved: (m: ModelView) => void; ended: Ended }) {
  const ids = { model: useId() };
  const mine = model?.provider === "heimdall" ? model : null;
  const [name, setName] = useState(mine?.model ?? "auto");
  const [token, setToken] = useState("");
  const [picked, setPicked] = useState(mine?.keyFrom ? { name: mine.keyFrom, place: mine.address ?? null } : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const address = found?.offered && found.address ? found.address : (mine?.address ?? null);
  // A key from Portunus was chosen for one place; at another it has to be chosen again.
  const keyName = picked && picked.place === address ? picked.name : null;
  const tokenKept = Boolean(mine?.hasKey && !mine.keyFrom && mine.address === address);

  if (!address) {
    return (
      <div className="pick" role="group" aria-label="Heimdall">
        <p>Heimdall does not answer on this computer right now. Start it and open these settings again, or choose Ollama or your own key.</p>
      </div>
    );
  }

  const use = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { provider: "heimdall", model: name, address, ...(keyName ? { keyFrom: keyName } : token.trim() ? { key: token } : mine?.keyFrom ? { keyFrom: null } : {}) };
      const saved = (await send<{ model: ModelView }>("PUT", "/api/model", body)).model;
      setToken("");
      onSaved(saved);
    } catch (e) {
      setError(ended(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="pick"
      aria-label="Heimdall"
      onSubmit={(event) => {
        event.preventDefault();
        void use();
      }}
    >
      <p className="soft">Heimdall holds your plans and keys and picks one that works for each question. Sosia never reads Heimdall&rsquo;s settings or keys.</p>
      <label htmlFor={ids.model}>Model</label>
      <input id={ids.model} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" spellCheck={false} required maxLength={200} />
      <p className="soft">auto lets Heimdall choose. Each answer says which model it came from.</p>
      {(found?.tokenRequired ?? true) && (
        <>
          <KeyPick
            label="Heimdall’s app token for Sosia"
            hint={`${tokenKept ? "A token is kept for this Heimdall. Leave the field empty to keep it. " : ""}Make one for Sosia in Heimdall and paste it here. It is kept in model.json beside your twin, readable by you only, and sent only to Heimdall.`}
            typed={token}
            onType={setToken}
            name={keyName}
            onName={(chosen) => setPicked(chosen === null ? null : { name: chosen, place: address })}
            words="heimdall"
            portunus={portunus}
            ended={ended}
          />
        </>
      )}
      <p className="sends">What your twin finds for a question is sent through Heimdall to the company of whichever of your plans it picks; held pieces never are.</p>
      <button type="submit" className="btn mo-press" disabled={busy}>
        Use this model
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

/** Where each company hands out a key. A key is paid apart from a chat plan. */
const GET_A_KEY: Record<Own, string | null> = {
  anthropic: "Make a key at console.anthropic.com, under API keys. Anthropic bills it apart from a Claude plan.",
  openai: "Make a key at platform.openai.com, under API keys. OpenAI bills it apart from a ChatGPT plan.",
  google: "Make a key in Google AI Studio, aistudio.google.com, with Get API key.",
  address: null,
};

/** Where a key goes: the company, or the address as it is kept. */
const placeOf = (provider: Own, address: string): string => (provider === "address" ? address.trim().replace(/\/+$/, "") : provider);

function OwnPart({ model, portunus, onSaved, ended }: { model: ModelView | null; portunus: boolean; onSaved: (m: ModelView) => void; ended: Ended }) {
  const ids = { provider: useId(), model: useId(), address: useId() };
  const own = model && model.provider !== "ollama" && model.provider !== "claude" && model.provider !== "heimdall" ? model : null;
  const [provider, setProvider] = useState<Own>((own?.provider as Own | undefined) ?? "anthropic");
  const [name, setName] = useState(own?.model ?? "");
  const [address, setAddress] = useState(own?.address ?? "");
  const [key, setKey] = useState("");
  const [picked, setPicked] = useState(own?.keyFrom ? { name: own.keyFrom, place: placeOf(own.provider as Own, own.address ?? "") } : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A kept key belongs to one provider and address; changing either drops it.
  const keyKept = Boolean(own?.hasKey && !own.keyFrom && own.provider === provider && placeOf(provider, own.address ?? "") === placeOf(provider, address));
  // A key from Portunus was chosen for one place; at another it has to be chosen again.
  const place = placeOf(provider, address);
  const keyName = picked && picked.place === place ? picked.name : null;
  const to = receiver(provider, address);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = { provider, model: name, ...(provider === "address" ? { address } : {}), ...(keyName ? { keyFrom: keyName } : key.trim() ? { key } : own?.keyFrom ? { keyFrom: null } : {}) };
      const saved = (await send<{ model: ModelView }>("PUT", "/api/model", body)).model;
      setKey("");
      onSaved(saved);
    } catch (e) {
      setError(ended(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="pick"
      aria-label="Your own key"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label htmlFor={ids.provider}>Who</label>
      <select id={ids.provider} value={provider} onChange={(event) => {
          const next = event.target.value as Own;
          setProvider(next);
          // A key is for one company: another one needs its own.
          setKey("");
        }}>
        {OWN.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {GET_A_KEY[provider] && <p className="soft">{GET_A_KEY[provider]}</p>}
      <label htmlFor={ids.model}>Model</label>
      <input id={ids.model} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" spellCheck={false} required maxLength={200} />
      {provider === "address" && (
        <>
          <label htmlFor={ids.address}>Address</label>
          <input
            id={ids.address}
            type="url"
            inputMode="url"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            required
            maxLength={500}
          />
          <p className="soft">It must speak OpenAI&rsquo;s format. An address on another computer must start with https://.</p>
        </>
      )}
      <KeyPick
        key={provider}
        label={provider === "address" ? "Key, if it needs one" : "Your key"}
        hint={`${keyKept ? "A key is kept for this one. Leave the field empty to keep it. " : ""}The key is kept in model.json beside your twin, readable by you only, and sent only to the one it is for. Sosia never shows it again.`}
        typed={key}
        onType={setKey}
        name={keyName}
        onName={(chosen) => setPicked(chosen === null ? null : { name: chosen, place })}
        words={provider === "address" ? "" : provider}
        portunus={portunus}
        ended={ended}
      />
      {to && <p className="sends">{sends(to)}</p>}
      <button type="submit" className="btn mo-press" disabled={busy}>
        Use this model
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function TryPart({ model, stopped = false, ended }: { model: ModelView; stopped?: boolean; ended: Ended }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TryAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tryIt = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await send<TryAnswer>("POST", "/api/model/try"));
    } catch (e) {
      setError(ended(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="in-use" role="group" aria-label={stopped ? "Chosen, but not running" : "In use"}>
      <p>
        {stopped ? (
          <>
            Chosen: <b>{model.model}</b>, on this computer. Ollama is not running, so answers wait until it starts.
          </>
        ) : model.provider === "claude" ? (
          <>
            In use: <b>your claude command</b>, at {model.to}.
          </>
        ) : (
          <>
            In use: <b>{model.model}</b>, {model.online ? `at ${model.to}` : "on this computer"}.
          </>
        )}
      </p>
      {model.sends && <p className="sends">{model.sends}</p>}
      <p className="soft">Trying asks it one short question that holds nothing from your twin.</p>
      <button type="button" className="btn mo-press" onClick={() => void tryIt()} disabled={busy}>
        {busy ? "Trying…" : "Try it"}
      </button>
      <div aria-live="polite">
        {result?.ok && <p className="said">{result.model && result.model !== model.model ? `It answered, through ${result.model}. The model works.` : "It answered. The model works."}</p>}
        {result && !result.ok && (
          <p role="alert" data-code={result.error.code}>
            {result.error.message}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}


type AutomaticBackup = { destination: string; lastSuccess: string | null; lastFile: string | null; error: string | null; warning: string | null };

const backedUpAt = (iso: string) => new Date(iso).toLocaleString("en", { dateStyle: "long", timeStyle: "short" });

/** Copies belong to this computer, so another disk is chosen by its local folder path. */
export function AutomaticBackups({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [view, setView] = useState<AutomaticBackup | null>(null);
  const [folder, setFolder] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const id = useId();
  useEffect(() => {
    let live = true;
    let first = true;
    const refresh = () => get<AutomaticBackup>("/api/backup/automatic").then(found => {
      if (!live) return;
      setView(found);
      if (first) { setFolder(found.destination); first = false; }
    }).catch(error => {
      if (!live) return;
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "The backup settings could not be read.");
    });
    void refresh();
    const timer = setInterval(() => void refresh(), 60_000);
    return () => { live = false; clearInterval(timer); };
  }, [onSessionEnded]);
  const save = async () => {
    setSaving(true);
    setProblem(null);
    try {
      const found = await send<AutomaticBackup>("PUT", "/api/backup/automatic", { destination: folder });
      setView(found);
      setFolder(found.destination);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_ended") onSessionEnded();
      setProblem(error instanceof ApiError ? error.message : "The backup folder could not be saved.");
    } finally { setSaving(false); }
  };
  return <section aria-labelledby="automatic-backups">
    <h2 id="automatic-backups">Automatic backups</h2>
    <p>Sosia makes a copy of a twin of its own once a day, when you pause, and checks that it can be put back. The last seven days and the first copy of each month stay. Backups you make yourself are never removed.</p>
    {view && <>
      <p>Last checked backup: {view.lastSuccess ? <time dateTime={view.lastSuccess}>{backedUpAt(view.lastSuccess)}</time> : "none yet"}</p>
      <label htmlFor={id}>Backup folder</label>
      <input id={id} value={folder} onChange={event => setFolder(event.target.value)} disabled={saving} />
      <p className="soft">The full path of a folder, best on another disk. Sosia makes its own private folder “Sosia backups” in it.</p>
      <button type="button" className="btn mo-press" disabled={saving} onClick={() => void save()}>Use backup folder</button>
      {view.warning && <p>{view.warning}</p>}
      {view.error && <p role="alert">{view.error}</p>}
    </>}
    {problem && <p role="alert">{problem}</p>}
  </section>;
}
