// Reusable page-with-margin (rt-18, Brief E: .pHive/design/career-page).
// Claims stand on the left; numbered sources stand in the right margin above 47 rem and below on narrow windows.
// Accepts slots for ticks and inline questions so JobCard (Release c) and opened pages (Slice 2, rt-79) share one part.
import { useEffect, useId, useMemo, useState, type ReactNode, type Ref } from "react";

import { CARD_WORDS } from "./card-words.ts";

export interface PageSource {
  /** 1-based number shown in the margin and on claim references. */
  n: number;
  link: string;
  name: string | null;
  passage: string;
  against?: boolean;
}

export interface PageLine {
  key: string;
  kind: string;
  name: string;
  dates?: string | null;
  note?: string | null;
  /** 1-based source numbers backing this line. */
  refs: number[];
  /** Key of the parent line this line stands under (e.g., tie under role/project). */
  under?: string;
  /** Optional 4-digit year for grouping when a section has > 20 items. */
  year?: string | null;
  /** True when the line is disputed (e.g., carries an inline question). */
  disputed?: boolean;
  /** True when left out (e.g., unticked parent or child). */
  dimmed?: boolean;
  /** Optional aria-current / highlight hint. */
  changed?: boolean;
}

export interface PageGroup {
  id: string;
  label: string;
  lines: PageLine[];
}

export interface PageProps {
  id?: string;
  title: string;
  headingLevel?: 2 | 3;
  headingRef?: Ref<HTMLHeadingElement>;
  badge?: ReactNode;
  subtitle?: ReactNode;
  groups: PageGroup[];
  sources: PageSource[];
  renderPrefix?: (line: PageLine) => ReactNode;
  renderAfterLine?: (line: PageLine) => ReactNode;
  footer?: ReactNode;
  onOpenSource?: (link: string, opener: HTMLElement) => void;
  className?: string;
  /** Show in-page jump buttons when total lines >= this threshold (Brief E: 25). */
  jumpThreshold?: number;
}

const SOURCE_COLLAPSE_AT = 6;
const SOURCE_SHOWN_FIRST = 5;
const REFS_SHOWN_FIRST = 3;
const YEAR_GROUP_THRESHOLD = 20;

export function Page({
  id,
  title,
  headingLevel = 2,
  headingRef,
  badge,
  subtitle,
  groups,
  sources,
  renderPrefix,
  renderAfterLine,
  footer,
  onOpenSource,
  className = "",
  jumpThreshold = 25,
}: PageProps) {
  const uid = useId();
  const [linkedLine, setLinkedLine] = useState<string | null>(null);
  const [linkedSource, setLinkedSource] = useState<number | null>(null);
  const [openSources, setOpenSources] = useState<ReadonlySet<number>>(() => new Set());
  const [expandedRefs, setExpandedRefs] = useState<ReadonlySet<string>>(() => new Set());
  const [showAllSources, setShowAllSources] = useState(false);
  const [pendingFocusSource, setPendingFocusSource] = useState<number | null>(null);

  useEffect(() => {
    if (pendingFocusSource === null) return;
    const el = document.getElementById(`${uid}-src-${pendingFocusSource}`);
    el?.scrollIntoView?.({ block: "nearest" });
    el?.focus?.();
    setPendingFocusSource(null);
  }, [pendingFocusSource, uid]);

  const Heading = headingLevel === 2 ? "h2" : "h3";
  const SectionHeading = headingLevel === 2 ? "h3" : "h4";
  const YearHeading = headingLevel === 2 ? "h4" : "h5";

  const sourceByN = useMemo(() => new Map(sources.map((s) => [s.n, s])), [sources]);
  const lineByKey = useMemo(() => {
    const map = new Map<string, PageLine>();
    for (const g of groups) for (const l of g.lines) map.set(l.key, l);
    return map;
  }, [groups]);

  const totalLines = useMemo(() => groups.reduce((sum, g) => sum + g.lines.length, 0), [groups]);
  const showJumps = totalLines >= jumpThreshold && groups.length > 0;

  const activeSourceRefs = useMemo(() => {
    const set = new Set<number>();
    if (linkedSource !== null) set.add(linkedSource);
    if (linkedLine !== null) {
      const l = lineByKey.get(linkedLine);
      if (l) for (const r of l.refs) set.add(r);
    }
    return set;
  }, [linkedLine, linkedSource, lineByKey]);

  const isLineLinked = (line: PageLine): boolean => {
    if (linkedLine === line.key) return true;
    if (linkedSource !== null && line.refs.includes(linkedSource)) return true;
    return false;
  };

  const toggleSource = (n: number) => {
    setOpenSources((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  };

  const jumpToSource = (n: number) => {
    if (n > SOURCE_SHOWN_FIRST && sources.length > SOURCE_COLLAPSE_AT) {
      setShowAllSources(true);
    }
    setOpenSources((prev) => {
      const next = new Set(prev);
      next.add(n);
      return next;
    });
    setLinkedSource(n);
    setPendingFocusSource(n);
  };

  const jumpToSection = (targetId: string) => {
    const el = document.getElementById(targetId);
    el?.scrollIntoView?.({ block: "nearest" });
    el?.focus?.();
  };

  const visibleSources =
    sources.length > SOURCE_COLLAPSE_AT && !showAllSources ? sources.slice(0, SOURCE_SHOWN_FIRST) : sources;

  const renderLineItem = (line: PageLine) => {
    const linked = isLineLinked(line);
    const itemClass = [
      "pg-line",
      line.under ? "pg-under" : "",
      line.dimmed ? "is-dim" : "",
      line.changed ? "is-changed" : "",
      linked ? "is-linked" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <li
        key={line.key}
        className={itemClass}
        onMouseEnter={() => setLinkedLine(line.key)}
        onMouseLeave={() => setLinkedLine((cur) => (cur === line.key ? null : cur))}
        onFocus={() => setLinkedLine(line.key)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setLinkedLine((cur) => (cur === line.key ? null : cur));
          }
        }}
      >
        <div className="pg-row">
          {renderPrefix && <div className="pg-pre">{renderPrefix(line)}</div>}
          <div className="pg-body">
            <span className="pg-name">{line.name}</span>
            {line.dates && <span className="pg-dates"> {line.dates}</span>}
            {line.note && <span className="pg-note"> {line.note}</span>}
            {line.refs.length > 0 && (
              <span className="pg-refs">
                {(line.refs.length > REFS_SHOWN_FIRST && !expandedRefs.has(line.key)
                  ? line.refs.slice(0, REFS_SHOWN_FIRST)
                  : line.refs
                ).map((n) => {
                  const src = sourceByN.get(n);
                  const label = src?.name ? `Source ${n}: ${src.name}` : `Source ${n}`;
                  return (
                    <button
                      key={n}
                      type="button"
                      className="pg-ref mo-press"
                      aria-label={label}
                      aria-expanded={openSources.has(n)}
                      aria-controls={`${uid}-src-body-${n}`}
                      onClick={() => jumpToSource(n)}
                    >
                      [{n}]
                    </button>
                  );
                })}
                {line.refs.length > REFS_SHOWN_FIRST && !expandedRefs.has(line.key) && (
                  <button
                    type="button"
                    className="pg-ref pg-ref-more mo-press"
                    aria-label={`Show ${line.refs.length - REFS_SHOWN_FIRST} more ${line.refs.length - REFS_SHOWN_FIRST === 1 ? "source" : "sources"}`}
                    onClick={() => setExpandedRefs((prev) => new Set([...prev, line.key]))}
                  >
                    +{line.refs.length - REFS_SHOWN_FIRST}
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
        {renderAfterLine && renderAfterLine(line)}
      </li>
    );
  };

  const renderGroupLines = (group: PageGroup) => {
    // Brief E: group long project sections (> 20 items) by year when years are known.
    const dated = group.lines.filter((l) => l.year && !l.under);
    if (group.lines.length > YEAR_GROUP_THRESHOLD && dated.length > 0) {
      const byYear = new Map<string, PageLine[]>();
      const parentYear = new Map<string, string>();
      for (const l of group.lines) {
        if (!l.under) parentYear.set(l.key, l.year ?? CARD_WORDS.withoutDates);
      }
      for (const l of group.lines) {
        const y = l.under ? parentYear.get(l.under) ?? l.year ?? CARD_WORDS.withoutDates : l.year ?? CARD_WORDS.withoutDates;
        const bucket = byYear.get(y);
        if (bucket) bucket.push(l);
        else byYear.set(y, [l]);
      }
      const years = [...byYear.keys()].sort((a, b) => {
        if (a === CARD_WORDS.withoutDates) return 1;
        if (b === CARD_WORDS.withoutDates) return -1;
        return b.localeCompare(a);
      });
      return (
        <div className="pg-years">
          {years.map((year) => (
            <div key={year} className="pg-year">
              <YearHeading className="pg-year-h">{year}</YearHeading>
              <ul className="pg-list">{byYear.get(year)!.map(renderLineItem)}</ul>
            </div>
          ))}
        </div>
      );
    }
    return <ul className="pg-list">{group.lines.map(renderLineItem)}</ul>;
  };

  const headingId = id ? `${id}-h` : `${uid}-h`;

  return (
    <article id={id} className={`opened pg ${className}`.trim()} aria-labelledby={headingId}>
      <header className="pg-head">
        {badge && <div className="pg-badge">{badge}</div>}
        <Heading id={headingId} ref={headingRef} tabIndex={-1} className="pg-title">
          {title}
        </Heading>
        {subtitle && <div className="pg-sub">{subtitle}</div>}
      </header>

      {showJumps && (
        <nav className="pg-jumps" aria-label={`Jump within ${title}`}>
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              className="lk mo-press"
              onClick={() => jumpToSection(`${uid}-sec-${g.id}`)}
            >
              {g.label} ({g.lines.length})
            </button>
          ))}
          {sources.length > 0 && (
            <button
              type="button"
              className="lk mo-press"
              onClick={() => jumpToSection(`${uid}-sources`)}
            >
              {CARD_WORDS.sourcesHeading} ({sources.length})
            </button>
          )}
        </nav>
      )}

      <div className="pg-view">
        <div className="pg-cols">
          <div className="pg-claims">
            {groups.map((g) => (
              <section key={g.id} className="pg-sec">
                <SectionHeading id={`${uid}-sec-${g.id}`} tabIndex={-1} className="pg-sec-h">
                  {g.label}
                </SectionHeading>
                {renderGroupLines(g)}
              </section>
            ))}
          </div>

          {sources.length > 0 && (
            <>
              <div className="pg-edge" aria-hidden="true" />
              <section className="pg-margin" aria-label={`${CARD_WORDS.sourcesHeading} (${sources.length}) — ${title}`}>
                <SectionHeading id={`${uid}-sources`} tabIndex={-1} className="pg-margin-h">
                  {CARD_WORDS.sourcesHeading} ({sources.length})
                </SectionHeading>
                <ol className="pg-sources">
                  {visibleSources.map((src) => {
                    const isOpen = openSources.has(src.n);
                    const isLinked = activeSourceRefs.has(src.n);
                    return (
                      <li
                        key={src.n}
                        className={`pg-src mo-noted${isLinked ? " is-linked" : ""}${src.against ? " is-against" : ""}`}
                        onMouseEnter={() => setLinkedSource(src.n)}
                        onMouseLeave={() => setLinkedSource((cur) => (cur === src.n ? null : cur))}
                      >
                        <button
                          id={`${uid}-src-${src.n}`}
                          type="button"
                          className="pg-src-btn mo-press"
                          aria-expanded={isOpen}
                          aria-controls={`${uid}-src-body-${src.n}`}
                          onClick={() => toggleSource(src.n)}
                          onFocus={() => setLinkedSource(src.n)}
                          onBlur={() => setLinkedSource((cur) => (cur === src.n ? null : cur))}
                        >
                          <span className="pg-src-n">[{src.n}]</span>
                          <span className="pg-src-name">{src.name ?? "Paper"}</span>
                          {src.against && (
                            <span className="pg-src-no">
                              <svg className="pg-src-no-x" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
                                <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="2.25" />
                              </svg>
                              <span>Says no</span>
                            </span>
                          )}
                        </button>
                        <div id={`${uid}-src-body-${src.n}`} className="pg-src-body" hidden={!isOpen}>
                          {isOpen && (
                            <div className="mo-appear">
                              <blockquote className="pg-quote">{src.passage}</blockquote>
                              {onOpenSource && (
                                <button
                                  type="button"
                                  className="lk mo-press"
                                  onClick={(e) => onOpenSource(src.link, e.currentTarget)}
                                >
                                  {CARD_WORDS.openThePaper}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {sources.length > SOURCE_COLLAPSE_AT && (
                  <button
                    type="button"
                    className="lk mo-press pg-src-all"
                    aria-expanded={showAllSources}
                    onClick={() => setShowAllSources((v) => !v)}
                  >
                    {showAllSources ? CARD_WORDS.showFewer : `All ${sources.length}`}
                  </button>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {footer && <div className="pg-foot">{footer}</div>}
    </article>
  );
}
