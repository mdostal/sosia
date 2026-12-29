// One sentence of an answer, as Sosia checked it (story ap-17).
// A claim with good links opens its source with one press. A claim without
// one stands between daggers and says why, in words, not by colour alone.
// Nothing a model wrote is loaded: an outside link or picture shows as text,
// and a link opens only after its address was shown.
import { useState } from "react";

import type { Claim as Checked } from "../api.ts";

const LINK = String.raw`sosia:(?:fact|evidence|recording)\/\d+(?:#(?:turn|t)=\d+)?`;
const LINKS_IN_BRACKETS = new RegExp(String.raw`\s*[(\[]\s*${LINK}(?:\s*[,;]\s*${LINK})*\s*[)\]]`, "g");
const BARE_LINKS = new RegExp(String.raw`\s*${LINK}`, "g");

/** The answer's words without the twin's links: those become numbers and notes. */
export const withoutLinks = (text: string): string => text.replace(LINKS_IN_BRACKETS, "").replace(BARE_LINKS, "");

/** Splits like the server's link check (src/model/chat.ts), so the sentences line up with its claims. */
export const sentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((piece) => piece.trim())
    .filter(Boolean);

export const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(withoutLinks(text));

// [text](address), ![picture](address), or an address standing alone.
const OUTSIDE = /(!?)\[([^\]\n]*)\]\(\s*([^)\s]+)\s*\)|(\bhttps?:\/\/[^\s<>"'()]+[^\s<>"'().,;:!?])/g;

type Piece = string | { picture: boolean; label: string | null; address: string };

function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const match of text.matchAll(OUTSIDE)) {
    if (match.index > at) out.push(text.slice(at, match.index));
    const [, bang, label, address, bare] = match;
    out.push(bare ? { picture: false, label: null, address: bare } : { picture: bang === "!", label: label?.trim() || null, address: address! });
    at = match.index + match[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** The words a screen reader hears once the answer is done, with outside things named, not loaded. */
export const plainWords = (text: string): string =>
  pieces(withoutLinks(text))
    .map((piece) => (typeof piece === "string" ? piece : piece.picture ? `(a picture, not loaded${piece.label ? `: ${piece.label}` : ""})` : (piece.label ?? "a link")))
    .join("");

/** An address the browser may open: http or https only, nothing else. */
function openable(address: string): string | null {
  try {
    const url = new URL(address);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function Outside({ picture, label, address }: { picture: boolean; label: string | null; address: string }) {
  const [shown, setShown] = useState(false);
  const name = label ?? (picture ? "a picture" : "a link");
  const href = openable(address);
  return (
    <span className="outside">
      {picture ? <span className="outside-what">[A picture, not loaded{label ? `: ${label}` : ""}]</span> : label && <span className="outside-what">{label}</span>}{" "}
      {shown ? (
        <>
          <code className="outside-address">{address}</code>{" "}
          {href ? (
            <a className="mo-link" href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" aria-label={`Open ${address} (outside Sosia)`}>
              Open it
            </a>
          ) : (
            <span className="soft">(not an address Sosia opens)</span>
          )}
        </>
      ) : (
        <button type="button" className="text-button mo-press" aria-label={`Show the address of ${name}`} onClick={() => setShown(true)}>
          (show the address)
        </button>
      )}
    </span>
  );
}

/** Words from a model: as text, with outside links and pictures held back. */
export function Words({ text }: { text: string }) {
  return (
    <>
      {pieces(withoutLinks(text)).map((piece, i) => (typeof piece === "string" ? <span key={i}>{piece}</span> : <Outside key={i} {...piece} />))}
    </>
  );
}

const outsidesOf = (text: string) => pieces(withoutLinks(text)).filter((piece): piece is Exclude<Piece, string> => typeof piece !== "string");

export function Claim({ claim, number, onOpen }: { claim: Checked; number: number | null; onOpen: (link: string, from: HTMLElement) => void }) {
  if (claim.good && number !== null) {
    const outside = outsidesOf(claim.text);
    return (
      <>
        <button type="button" className="claim mo-press" onClick={(event) => onOpen(claim.links[0]!, event.currentTarget)}>
          {plainWords(claim.text)}
          <span className="visually-hidden"> (open its source)</span>
        </button>
        <sup className="claim-number">{number}</sup>
        {outside.map((piece, i) => (
          <Outside key={i} {...piece} />
        ))}{" "}
      </>
    );
  }
  return (
    <>
      <span className="claim-bad">
        † <Words text={claim.text} /> †
      </span>{" "}
      <small className="claim-why">Not from your twin: {claim.why ?? "no link"}.</small>{" "}
    </>
  );
}
