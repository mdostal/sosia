// What has no place in the years (rt-05, Brief B):
// 1. Work without dates (undated roles/study/certs + ties to jobs whose years are not on file)
// 2. Projects known only from a repository (not drawn above)
// 3. Moments without a date
// 4. Not tied to any work (skills, certificates, clients, projects with no tie/employer edge)
// Empty trays are omitted; if every tray is empty, nothing is rendered.
import { useEffect, useMemo, useRef, useState } from "react";

import type { TrayRow } from "../api/spans.ts";
import { SureMark } from "./Marks.tsx";
import type { SpansLoaded } from "./YearsOfUse.tsx";

const TEN = 10;
const SEARCH = 20;
const NONE_FOUND = "Nothing here by that name. That does not mean you never used it.";

type TrayId = "work" | "repos" | "moments" | "untied";

interface TrayDef {
  id: TrayId;
  name: string;
  about: string;
  rows: TrayRow[];
  isRepos?: true;
}

const KIND_LABELS: Record<string, string> = {
  skill: "Skill",
  concept: "Concept",
  methodology: "Methodology",
  certification: "Certificate",
  client: "Client",
  project: "Project",
  domain: "Domain",
  coursework: "Coursework",
  deployment: "Deployment",
  outcome: "Outcome",
  milestone: "Milestone",
  education: "Study",
  role: "Role",
  employer: "Employer",
};

const kindLabel = (kind: string): string => KIND_LABELS[kind] ?? kind;

function ArrowIcon() {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

export interface TraysProps {
  loaded: SpansLoaded;
  mirror: boolean;
  openLink: string | null;
  onOpen: (link: string, from: HTMLElement) => void;
  onRetry: () => Promise<boolean>;
  /** Programmatically opens a tray and moves focus to its toggle button (e.g., from the top undated jump link). */
  openTrayRequest?: { id: TrayId; seq: number; only?: string[]; what?: string } | null;
}

export function Trays({ loaded, mirror, openLink, onOpen, onRetry, openTrayRequest = null }: TraysProps) {
  const [openTrays, setOpenTrays] = useState<Set<TrayId>>(() => new Set());
  const [fullTrays, setFullTrays] = useState<Set<TrayId>>(() => new Set());
  const [queries, setQueries] = useState<Partial<Record<TrayId, string>>>({});
  const [freshTray, setFreshTray] = useState<TrayId | null>(null);
  const [freshFrom, setFreshFrom] = useState<{ id: TrayId; n: number } | null>(null);
  const [openedRow, setOpenedRow] = useState<{ key: string; link: string } | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const retryBtnRef = useRef<HTMLButtonElement>(null);
  const toggleRefs = useRef<Partial<Record<TrayId, HTMLButtonElement | null>>>({});
  const listRefs = useRef<Partial<Record<TrayId, HTMLDivElement | null>>>({});
  const rowBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const focusRowKey = useRef<string | null>(null);
  const handledRequest = useRef(0);
  /** What the top sentence's link asked for: only these rows, until the tray is closed or asked for all. */
  const [only, setOnly] = useState<{ id: TrayId; links: ReadonlySet<string>; what: string } | null>(null);

  // Error retry state (same 240 ms patience rule as YearsOfUse, motion.yaml).
  const [retrying, setRetrying] = useState(false);
  const [retryingSlow, setRetryingSlow] = useState(false);
  const [errorFresh, setErrorFresh] = useState(true);
  const retryTimer = useRef<number>(0);

  useEffect(() => () => window.clearTimeout(retryTimer.current), []);

  useEffect(() => {
    if (openLink === null) setOpenedRow(null);
  }, [openLink]);

  useEffect(() => {
    // Once for each press: the screen hands the same request over again on every render.
    if (!openTrayRequest || openTrayRequest.seq === handledRequest.current) return;
    handledRequest.current = openTrayRequest.seq;
    const { id, only: links, what } = openTrayRequest;
    setOnly(links ? { id, links: new Set(links), what: what ?? "" } : null);
    setQueries((prev) => ({ ...prev, [id]: "" }));
    setOpenTrays((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    setFreshTray(id);
    setFreshFrom(null);
    queueMicrotask(() => {
      const btn = toggleRefs.current[id];
      btn?.scrollIntoView?.({ block: "nearest" });
      btn?.focus?.();
    });
  }, [openTrayRequest]);

  const openRowKey = openLink !== null && openedRow?.link === openLink ? openedRow.key : null;

  useEffect(() => {
    if (!focusRowKey.current) return;
    const key = focusRowKey.current;
    focusRowKey.current = null;
    rowBtnRefs.current[key]?.focus();
  }, [fullTrays]);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    setErrorFresh(false);
    retryTimer.current = window.setTimeout(() => setRetryingSlow(true), 240);
    try {
      const ok = await onRetry();
      window.clearTimeout(retryTimer.current);
      setRetrying(false);
      setRetryingSlow(false);
      if (ok) {
        headingRef.current?.focus();
      } else {
        retryBtnRef.current?.focus();
      }
    } catch {
      window.clearTimeout(retryTimer.current);
      setRetrying(false);
      setRetryingSlow(false);
      retryBtnRef.current?.focus();
    }
  };

  const visibleTrays = useMemo<TrayDef[]>(() => {
    if (loaded.state !== "ready") return [];
    const { undated, untied, projectsFromRepositories } = loaded.data.trays;
    const workRows = undated.filter((row) => row.kind !== "moment");
    const momentRows = undated.filter((row) => row.kind === "moment");
    const aboveCount = untied.filter((row) => row.alsoInYears).length;
    const defs: TrayDef[] = [
      { id: "work", name: "Work without dates", about: "No source gives their years.", rows: workRows },
      { id: "repos", name: "Projects known only from a repository", about: "Not shown above.", rows: projectsFromRepositories, isRepos: true },
      { id: "moments", name: "Moments without a date", about: "Things that came up, but not when.", rows: momentRows },
      {
        id: "untied",
        name: "Not tied to any work",
        about: `No source says where they belong.${aboveCount ? ` ${aboveCount} of them ${aboveCount === 1 ? "is" : "are"} also on your timeline.` : ""}`,
        rows: untied,
      },
    ];
    return defs.filter((tray) => tray.rows.length > 0);
  }, [loaded]);

  if (loaded.state === "loading") return null;

  if (loaded.state === "error") {
    return (
      <section className="off" aria-labelledby="off-h">
        <h2 id="off-h" ref={headingRef} tabIndex={-1}>
          Without a date or a job
        </h2>
        <div className="yu-blank">
          <p role="alert" className={errorFresh ? "mo-appear" : undefined}>
            Sosia could not read these trays just now. Nothing was changed.
          </p>
          <p>
            <button
              type="button"
              ref={retryBtnRef}
              className="btn mo-press"
              aria-disabled={retrying || undefined}
              onClick={() => void handleRetry()}
            >
              {retryingSlow ? "Trying again" : "Try again"}
            </button>
          </p>
        </div>
      </section>
    );
  }

  if (visibleTrays.length === 0) return null;

  const toggleTray = (id: TrayId) => {
    setOnly((was) => (was?.id === id ? null : was));
    setOpenTrays((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        setFreshTray((curr) => (curr === id ? null : curr));
      } else {
        next.add(id);
        setFreshTray(id);
        setFreshFrom(null);
      }
      return next;
    });
  };

  const closeTray = (id: TrayId) => {
    setOnly((was) => (was?.id === id ? null : was));
    setOpenTrays((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setFreshTray((curr) => (curr === id ? null : curr));
  };

  const showAll = (id: TrayId) => {
    setFreshFrom({ id, n: TEN });
    setFreshTray(null);
    focusRowKey.current = `${id}:${TEN}`;
    setFullTrays((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const updateQuery = (id: TrayId, nextValue: string) => {
    const box = listRefs.current[id];
    if (box) {
      if (nextValue.trim() && !box.style.minHeight) {
        box.style.minHeight = `${box.offsetHeight}px`;
      } else if (!nextValue.trim()) {
        box.style.minHeight = "";
      }
    }
    setFreshFrom(null);
    setFreshTray(null);
    setQueries((prev) => ({ ...prev, [id]: nextValue }));
  };

  const onTrayKeyDown = (event: React.KeyboardEvent, id: TrayId, isOpen: boolean) => {
    if (event.key !== "Escape" || event.defaultPrevented || !isOpen || openLink !== null) return;
    event.preventDefault();
    event.stopPropagation();
    closeTray(id);
    toggleRefs.current[id]?.focus();
  };

  const openRow = (rowKey: string, link: string, from: HTMLElement) => {
    setOpenedRow({ key: rowKey, link });
    onOpen(link, from);
  };

  return (
    <section className="off" aria-labelledby="off-h">
      <h2 id="off-h" ref={headingRef} tabIndex={-1}>
        Without a date or a job
      </h2>
      {mirror && (
        <p className="warn">
          Some documents and resumes that GigRadar holds have not come over to this twin yet, and you cannot give these a date or a job here.
        </p>
      )}
      <div className="tray">
        {visibleTrays.map((tray) => {
          const isOpen = openTrays.has(tray.id);
          const count = tray.rows.length;
          const rawQuery = queries[tray.id] ?? "";
          const q = rawQuery.trim().toLowerCase();
          const asked = only?.id === tray.id ? only : null;
          const keyedRows = tray.rows
            .map((row, origIdx) => ({ row, rowKey: `${tray.id}:${origIdx}:${row.link}` }))
            .filter(({ row }) => !asked || (asked.links.has(row.link) && row.kind !== "moment"));
          const filtered = q
            ? keyedRows.filter(({ row }) => `${row.name} ${row.who ?? ""} ${row.why} ${row.dates ?? ""}`.toLowerCase().includes(q))
            : keyedRows;
          const isFull = fullTrays.has(tray.id) || Boolean(q) || Boolean(asked);
          const seen = isFull ? filtered : filtered.slice(0, TEN);
          const left = (q || asked ? filtered.length : count) - seen.length;
          const statusText = q ? (filtered.length > 0 ? `${filtered.length} of ${count}` : NONE_FOUND) : "";
          const isFreshRow = (index: number) => freshFrom?.id === tray.id && index >= freshFrom.n;

          return (
            <div key={tray.id} onKeyDown={(e) => onTrayKeyDown(e, tray.id, isOpen)}>
              <h3>
                <button
                  type="button"
                  ref={(el) => {
                    toggleRefs.current[tray.id] = el;
                  }}
                  aria-expanded={isOpen}
                  aria-controls={`tray-${tray.id}`}
                  onClick={() => toggleTray(tray.id)}
                >
                  <ArrowIcon />
                  <b>{tray.name}</b>
                  <span className="n">{count.toLocaleString("en")}</span>
                  <span className="soft d">{tray.about}</span>
                </button>
              </h3>
              <div id={`tray-${tray.id}`} hidden={!isOpen}>
                {isOpen && (
                  <div className={freshTray === tray.id ? "mo-appear" : undefined}>
                    <p className="about1 soft">{tray.about}</p>
                    {asked && (
                      <p className="about1">
                        Shown here: the {asked.what.replace(/ (has|have) no date$/, "")} with no date.{" "}
                        <button type="button" className="btn mo-press" onClick={() => setOnly(null)}>
                          Show all {count.toLocaleString("en")}
                        </button>
                      </p>
                    )}
                    {(count >= SEARCH || Boolean(rawQuery)) && (
                      <div className="find1">
                        <label htmlFor={`q-${tray.id}`}>Search in “{tray.name}”</label>
                        <input
                          id={`q-${tray.id}`}
                          type="search"
                          value={rawQuery}
                          autoComplete="off"
                          onChange={(e) => updateQuery(tray.id, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape" && rawQuery && openLink === null) {
                              e.preventDefault();
                              e.stopPropagation();
                              updateQuery(tray.id, "");
                            }
                          }}
                        />
                        <p role="status" className="soft">
                          {statusText}
                        </p>
                      </div>
                    )}
                    <div
                      data-list={tray.id}
                      ref={(el) => {
                        listRefs.current[tray.id] = el;
                      }}
                    >
                      {tray.isRepos ? (
                        <ul className="repos">
                          {seen.map(({ row, rowKey }, idx) => {
                            const freshCls = isFreshRow(idx) ? "mo-appear" : undefined;
                            return (
                              <li key={rowKey}>
                                <button
                                  type="button"
                                  ref={(el) => {
                                    rowBtnRefs.current[`${tray.id}:${idx}`] = el;
                                  }}
                                  aria-expanded={openRowKey === rowKey}
                                  onClick={(e) => openRow(rowKey, row.link, e.currentTarget)}
                                >
                                  <span className={freshCls}>{row.name}</span>
                                  <small className={freshCls}>{row.dates ?? "no date"}</small>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <ul className="pieces">
                          {seen.map(({ row, rowKey }, idx) => {
                            const freshCls = isFreshRow(idx) ? "mo-appear" : undefined;
                            const sub = tray.id === "untied" ? kindLabel(row.kind) : row.who;
                            return (
                              <li key={rowKey}>
                                <div className="p1">
                                  <div className={freshCls}>
                                    {row.waiting && (
                                      <>
                                        <SureMark state="waiting" alone />{" "}
                                      </>
                                    )}
                                    <b>{row.name}</b>
                                    {sub && <small className="soft">{sub}</small>}
                                  </div>
                                  <small className={freshCls}>{row.why}</small>
                                  <div className="acts">
                                    <button
                                      type="button"
                                      ref={(el) => {
                                        rowBtnRefs.current[`${tray.id}:${idx}`] = el;
                                      }}
                                      className="lk src"
                                      aria-label={`Open ${row.name}`}
                                      aria-expanded={openRowKey === rowKey}
                                      onClick={(e) => openRow(rowKey, row.link, e.currentTarget)}
                                    >
                                      <span className={freshCls}>Open</span>
                                    </button>
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {left > 0 && (
                        <p className="morep">
                          <button type="button" className="btn mo-press" onClick={() => showAll(tray.id)}>
                            Show all {(q ? filtered.length : count).toLocaleString("en")}
                          </button>
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
