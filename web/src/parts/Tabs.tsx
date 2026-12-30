import type { ReactNode } from "react";

export type Tab<T extends string> = {
  id: T;
  label: ReactNode;
  /** A line under the label, for a choice that needs a word of explanation. */
  hint?: ReactNode;
  /** Beside the label, such as an "In use" chip. */
  mark?: ReactNode;
};

/**
 * The one look for picking which view or part shows: Record's views, the
 * Timeline's views and scales, the Map's views, Settings' model parts.
 * Pressed buttons in a named group, so a screen reader says which is on.
 */
export function Tabs<T extends string>({ label, tabs, on, onPick }: { label: string; tabs: ReadonlyArray<Tab<T>>; on: T | null; onPick: (id: T) => void }) {
  const tall = tabs.some((tab) => tab.hint);
  return (
    <div className={`tabs${tall ? " tabs-tall" : ""}`} role="group" aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab.id} type="button" className="tab mo-press" aria-pressed={tab.id === on} onClick={() => onPick(tab.id)}>
          {tall ? (
            <>
              <span>
                <b>{tab.label}</b>
                {tab.mark}
              </span>
              {tab.hint && <small>{tab.hint}</small>}
            </>
          ) : (
            <>
              {tab.label}
              {tab.mark}
            </>
          )}
        </button>
      ))}
    </div>
  );
}
