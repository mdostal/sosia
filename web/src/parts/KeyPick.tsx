// The key for a model: typed here, or named in the owner's Portunus (PANT-4636). The window only ever
// gets names from Portunus, never a value. Shown inside a form, so Enter in the search looks, and never saves.
import { useId, useState } from "react";

import { get } from "../api.ts";

interface Found {
  name: string;
  about: string;
  provider: string;
}

export function KeyPick({ label, hint, typed, onType, name, onName, words, portunus, ended }: {
  label: string;
  /** What is said under the field for a typed key. */
  hint: string;
  typed: string;
  onType: (key: string) => void;
  /** The name of the key in Portunus, or null for a typed one. */
  name: string | null;
  onName: (name: string | null) => void;
  /** What to look for first: the company, or Heimdall. */
  words: string;
  /** Whether Portunus is on this computer. Without it this is a plain key field. */
  portunus: boolean;
  ended: (error: unknown) => string;
}) {
  const ids = { key: useId(), hint: useId(), search: useId() };
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const look = async (what: string) => {
    setBusy(true);
    setError(null);
    try {
      setFound((await get<{ keys: Found[] }>(`/api/model/keys?words=${encodeURIComponent(what)}`)).keys);
    } catch (e) {
      setFound(null);
      setError(ended(e));
    } finally {
      setBusy(false);
    }
  };

  if (name !== null) {
    return (
      <div className="key-pick" role="group" aria-label={label}>
        <p>
          The key <strong>{name}</strong> from Portunus.
        </p>
        <p className="soft">Sosia keeps this name only. It asks Portunus for the key when it needs it and never writes it down.</p>
        <button type="button" className="btn mo-press" onClick={() => onName(null)}>
          Type a key instead
        </button>
      </div>
    );
  }

  return (
    <div className="key-pick">
      <label htmlFor={ids.key}>{label}</label>
      <input id={ids.key} type="password" value={typed} onChange={(event) => onType(event.target.value)} autoComplete="off" spellCheck={false} maxLength={1000} aria-describedby={ids.hint} />
      <p className="soft" id={ids.hint}>
        {hint}
      </p>
      {portunus && !open && (
        <button
          type="button"
          className="btn mo-press"
          onClick={() => {
            setOpen(true);
            setSearch(words);
            if (words) void look(words);
          }}
        >
          Use a key from Portunus
        </button>
      )}
      {portunus && open && (
        <div className="key-pick" role="group" aria-label="Keys in Portunus">
          <label htmlFor={ids.search}>Look for a key in Portunus</label>
          <input
            id={ids.search}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (search.trim() && !busy) void look(search);
            }}
            autoComplete="off"
            spellCheck={false}
            maxLength={100}
          />
          <button type="button" className="btn mo-press" disabled={busy || !search.trim()} onClick={() => void look(search)}>
            Look
          </button>
          {found && found.length > 0 && (
            <ul className="key-names" aria-label="Found in Portunus">
              {found.map((one) => (
                <li key={one.name}>
                  <button
                    type="button"
                    className="o mo-press"
                    onClick={() => {
                      onType("");
                      onName(one.name);
                      setOpen(false);
                    }}
                  >
                    <span>{one.name}</span>
                    {(one.about || one.provider) && <small>{one.about || one.provider}</small>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p role="status">{busy ? "Asking Portunus…" : found?.length === 0 ? "Portunus has no key like that. Try another word." : ""}</p>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
