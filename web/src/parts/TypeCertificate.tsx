// A certificate there is no paper of, typed in as the owner's own word (rt-103, PANT-4899), on Record's Certificates tab.
// Nothing is filled beforehand, and an empty field stays "not on file". What is typed is in certificate-form.ts.
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

import type { FactRow } from "../api.ts";
import { CARD_WORDS, CERT_FORM_WORDS as WORDS } from "./card-words.ts";
import { certificateKeep, type Field } from "./certificate-form.ts";
import { formatShortDate } from "./dates.ts";
import { FormBox, FormError } from "./FormBox.tsx";
import { Mark } from "./Marks.tsx";

export function TypeCertificate({ rows, readOnly, onOpen, onWritten, onSessionEnded }: { /** The certificates in the list, for the receipt. */ rows: readonly FactRow[]; readOnly: boolean; onOpen: (link: string, button: HTMLElement) => void; onWritten: () => void; onSessionEnded: () => void }) {
  const keep = certificateKeep;
  const now = useSyncExternalStore(keep.hear, keep.get, keep.get);
  const { open, draft, saving, wrong, failed, exists, saved, undoing, refused } = now;
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (root.current) keep.settle(root.current);
  });
  // The list reads again for one written while it stands, not for those of before.
  const read = useRef(now.written);
  useEffect(() => {
    if (now.written === read.current) return;
    read.current = now.written;
    onWritten();
  }, [now.written, onWritten]);

  const opener = (
    <button type="button" data-cf="opener" className="btn mo-press" aria-expanded={open} onClick={() => (open ? keep.close() : keep.open())}>
      {WORDS.open}
    </button>
  );

  const wrongWords = (field: Field) =>
    wrong?.field === field && (
      <p id={`${uid}-${field}-err`} className="cf-wrong">
        {wrong.words}
      </p>
    );
  const input = (field: Field, label: ReactNode, opts: { /** One of three in a row: what is wrong with it stands under the row. */ part?: boolean; hint?: string; placeholder?: string; numeric?: boolean; max?: number } = {}) => {
    const bad = wrong?.field === field;
    const id = `${uid}-${field}`;
    const described = [bad ? `${id}-err` : null, opts.hint ? `${id}-hint` : null].filter(Boolean).join(" ");
    return (
      <div className="pf-field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          data-cf={field}
          type="text"
          autoComplete="off"
          spellCheck={false}
          inputMode={opts.numeric ? "numeric" : undefined}
          maxLength={opts.max}
          placeholder={opts.placeholder}
          value={draft[field]}
          disabled={readOnly}
          readOnly={saving}
          required={field === "name"}
          aria-invalid={bad || undefined}
          aria-describedby={described || undefined}
          onChange={(e) => keep.type(field, e.target.value)}
        />
        {bad && !opts.part && wrongWords(field)}
        {opts.hint && (
          <p id={`${id}-hint`} className="soft cf-hint">
            {opts.hint}
          </p>
        )}
      </div>
    );
  };
  const optional = (words: string) => (
    <>
      {words} <span className="soft">{WORDS.ifKnown}</span>
    </>
  );
  const dates = (legend: ReactNode, y: Field, m: Field, d: Field) => (
    <fieldset className="cf-date">
      <legend>
        <span>{legend}</span>
      </legend>
      <div className="cf-parts">
        {input(y, WORDS.year, { part: true, numeric: true, max: 10 })}
        {input(m, WORDS.month, { part: true, numeric: true, max: 2, placeholder: WORDS.monthHint })}
        {input(d, WORDS.day, { part: true, numeric: true, max: 2, placeholder: WORDS.dayHint })}
      </div>
      {[y, m, d].map((field) => (
        <Fragment key={field}>{wrongWords(field)}</Fragment>
      ))}
    </fieldset>
  );

  const receipt = () => {
    if (!saved) return null;
    // The row says what the list says: the version may stand in the name itself.
    const row = rows.find((one) => one.link === saved.link);
    const name = row?.name ?? saved.name;
    const version = row?.version ?? saved.version;
    const again = (
      <button type="button" className="btn mo-press" onClick={() => keep.open()}>
        {WORDS.another}
      </button>
    );
    const close = (
      <button type="button" className="btn mo-press" onClick={() => keep.close()}>
        {CARD_WORDS.close}
      </button>
    );
    if (saved.undone)
      return (
        <FormBox level={2} title={WORDS.undone(saved.name)} onClose={() => keep.close()}>
          <div className="pf-acts">
            {again}
            {close}
          </div>
        </FormBox>
      );
    const says: Array<[string, string | null]> = [
      [WORDS.givenBy, saved.issuer],
      [WORDS.version, version],
      [WORDS.fromShort, saved.from && formatShortDate(saved.from)],
      [WORDS.untilShort, saved.to && formatShortDate(saved.to)],
    ];
    return (
      <FormBox level={2} title={WORDS.onFile(name)} onClose={() => keep.close()}>
        <p className="cf-marks">
          <span className="mk cf-word">
            <svg className="mk-shape" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="2.5" />
            </svg>{" "}
            <span>{WORDS.ownWord}</span>
          </span>
          <Mark tone="ok">{WORDS.yes}</Mark>
        </p>
        <dl className="cf-says">
          {says.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value ?? WORDS.notOnFile}</dd>
            </div>
          ))}
        </dl>
        <p>{WORDS.later}</p>
        {refused && <FormError head={refused.head} body={refused.words} />}
        <div className="pf-acts">
          <button type="button" className="btn btn-twin mo-press" onClick={(e) => onOpen(saved.link, e.currentTarget)}>
            {WORDS.openIt}
          </button>
          <button type="button" data-cf="undo" className="btn mo-press" aria-disabled={undoing || undefined} onClick={() => void keep.undo(onSessionEnded, name)}>
            {CARD_WORDS.undo}
          </button>
          {again}
          {close}
        </div>
      </FormBox>
    );
  };

  return (
    <div ref={root} className="pf cf">
      <div className="cf-bar">{opener}</div>
      {receipt()}
      {open && (
        <FormBox level={2} title={WORDS.title} lead={WORDS.lead} readOnly={readOnly} onClose={() => keep.close()} className="mo-appear">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!readOnly) void keep.save(onSessionEnded);
            }}
          >
            {exists && (
              <div className="qb-err pf-err mo-appear" role="alert">
                <p>
                  <strong>{WORDS.exists}</strong> {WORDS.existsWhy(exists.name)}
                </p>
                <div className="pf-acts">
                  <button type="button" data-cf="open-it" className="btn btn-twin mo-press" onClick={(e) => onOpen(exists.link, e.currentTarget)}>
                    {WORDS.openIt}
                  </button>
                  <button type="button" className="btn mo-press" onClick={() => void (readOnly || keep.save(onSessionEnded, true))}>
                    {WORDS.anotherOne}
                  </button>
                  <button type="button" className="btn mo-press" onClick={() => keep.change()}>
                    {WORDS.change}
                  </button>
                </div>
              </div>
            )}
            {wrong && <FormError head={WORDS.notSaved} body={`${wrong.summary} ${WORDS.stillHere}`} />}
            {failed && <FormError head={WORDS.notSaved} body={failed} />}
            {input("name", <>{WORDS.name} <span className="soft">{WORDS.needed}</span></>, { max: 300 })}
            {input("issuer", optional(WORDS.issuer), { max: 300 })}
            {input("version", optional(WORDS.version), { max: 100, hint: WORDS.versionHint })}
            {dates(<>{WORDS.from} <span className="soft">{WORDS.yearEnough}</span></>, "fromY", "fromM", "fromD")}
            {dates(WORDS.until, "toY", "toM", "toD")}
            {input("number", optional(WORDS.number), { max: 300, hint: WORDS.numberHint })}
            <div className="pf-acts">
              <button type="submit" data-cf="save" className="btn btn-yes mo-press" disabled={readOnly} aria-disabled={saving || undefined}>
                {saving ? WORDS.saving : failed || wrong ? CARD_WORDS.tryAgain : WORDS.save}
              </button>
              <button type="button" className="btn mo-press" aria-disabled={saving || undefined} onClick={() => void (saving || keep.cancel())}>
                {CARD_WORDS.cancel}
              </button>
            </div>
          </form>
        </FormBox>
      )}
    </div>
  );
}
