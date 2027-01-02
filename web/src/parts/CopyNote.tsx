/** The one calm banner of a copy of GigRadar, in the Record's words (`Record.tsx`). */
export function CopyNote() {
  return (
    <div className="rec-copy" role="note" aria-label="Copy of GigRadar">
      This twin is a copy of what GigRadar holds. You can read everything here; to answer or change it, make the twin your own.{" "}
      <a className="lk" href="#/settings">
        Make it my own
      </a>
    </div>
  );
}
