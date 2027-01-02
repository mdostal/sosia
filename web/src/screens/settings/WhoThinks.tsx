// Settings, Who thinks: who thinks with your twin (stories ap-04 and ap-25). What is on
// this computer comes first (Ollama, and Heimdall when it runs here and can
// carry a request), the owner's own key second. Choosing here sends nothing: a
// model is saved only with "Use", and asked only with "Try it".
//
// There is no sign-in to Claude or ChatGPT here, and never will be: Sosia
// does not read or keep another program's sign-in. When the owner has signed
// in to the claude command themselves, Sosia can start that command (ap-24);
// it only asks whether it is signed in, and never sees how.
import { useCallback, useEffect, useId, useState } from "react";

import { ApiError, get, send, type HeimdallHere, type ModelAnswer, type ModelView, type Provider, type TryAnswer } from "../../api.ts";
import { DataFlow } from "../../parts/DataFlow.tsx";
import { KeyPick } from "../../parts/KeyPick.tsx";
import { Tabs, type Tab } from "../../parts/Tabs.tsx";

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

export function WhoThinks({ onSessionEnded }: { onSessionEnded: () => void }) {
  return (
    <div className="set-cols">
      <section aria-labelledby="who">
        <h2 id="who">Who thinks with your twin</h2>
        <Who onSessionEnded={onSessionEnded} />
      </section>
    </div>
  );
}

/** What is on this computer is looked up first; the heading above it stands meanwhile. */
function Who({ onSessionEnded }: { onSessionEnded: () => void }) {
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

  if (loadError) return <p role="alert">{loadError}</p>;
  if (!answer) return <p role="status">Looking at what is on this computer…</p>;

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
    <>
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
    </>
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
