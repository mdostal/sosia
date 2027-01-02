// A damaged copy in the twin's folder stops a forget before anything is taken out. The owner hears which file it is, and can
// go on without it: then the receipt says that its words may still be there.
import { useEffect, useRef } from "react";

import { ApiError } from "../api.ts";
import { DAMAGED_COPY as W } from "./states.ts";

/** The files the refusal names; null when it was refused for something else. */
export function damagedIn(error: unknown): string[] | null {
  if (!(error instanceof ApiError) || error.code !== "damaged_copy") return null;
  const { files } = (error.body ?? {}) as { files?: unknown };
  return Array.isArray(files) && files.length && files.every((file) => typeof file === "string") ? files : null;
}

export function DamagedCopies({ files, busy, onLeave }: { files: readonly string[]; busy: boolean; onLeave: () => void }) {
  // It comes under the button that was pressed, which on a phone is the end of the screen.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
    box.current?.scrollIntoView?.({ block: "center" });
  }, []);
  return (
    <div ref={box} tabIndex={-1} role="alert" className="forget-damaged mo-appear">
      <p>
        <b>{W.notYet}</b> {W.names(files)}
      </p>
      <ul>
        {files.map((file) => (
          <li key={file}>
            <code>{file}</code>
          </li>
        ))}
      </ul>
      <p>
        {W.may(files)} {W.ways(files)}
      </p>
      <button type="button" className="btn mo-press" disabled={busy} onClick={onLeave}>
        {W.leave(files)}
      </button>
    </div>
  );
}
