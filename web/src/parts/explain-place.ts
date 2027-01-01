// Where the explanation box and the line of years stand (rt-49, .pHive/design/career-marks/brief.md,
// parts 2 and 3). Plain numbers in, plain numbers out.

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export interface Placed {
  side: "right" | "left" | "below" | "above";
  left: number;
  top: number;
}

interface PlaceInput {
  bar: Rect;
  box: { width: number; height: number };
  /** top: where the fixed row of years ends. */
  win: { width: number; height: number; top?: number };
  /** Where the pointer is; with the keys there is none. */
  x?: number | null;
  /** What must stay in sight, such as the outlined job. */
  avoid?: Rect[];
  gap?: number;
  edge?: number;
}

/**
 * Right of the bar, else left of it, else under or over it, from 16 px beside the pointer. So the way
 * straight up and down, to the next bar, stays free. Only at the very end of the window, when all that
 * fails, across that way, but never over the bar nor over what must stay in sight.
 * null: nowhere without covering something, so there is no box.
 */
export function place({ bar, box, win, x = null, avoid = [], gap = 4, edge = 8 }: PlaceInput): Placed | null {
  const { width, height } = box;
  const at = x ?? bar.left + Math.min((bar.right - bar.left) / 2, 60);
  const high = Math.max(edge, (win.top ?? 0) + gap);
  const free = (left: number, top: number) =>
    left >= edge && left + width <= win.width - edge && top >= high && top + height <= win.height - edge &&
    [bar, ...avoid].every((r) => left >= r.right || left + width <= r.left || top >= r.bottom || top + height <= r.top);
  const clear = (left: number, top: number) => (left > at + 8 || left + width < at - 8) && free(left, top);

  const want = (bar.top + bar.bottom) / 2 - 22; // its first line beside the bar
  const [least, most] = [bar.top - height + 10, bar.bottom - 10];
  const beside: Array<["right" | "left", number]> = [["right", bar.right + gap], ["left", bar.left - gap - width]];
  for (const [side, left] of beside)
    for (let d = 0; d <= Math.max(want - least, most - want); d += 4) {
      if (want + d <= most && clear(left, want + d)) return { side, left, top: want + d };
      if (d && want - d >= least && clear(left, want - d)) return { side, left, top: want - d };
    }
  const below: ["below", number] = ["below", bar.bottom + gap];
  const above: ["above", number] = ["above", bar.top - gap - height];
  for (const [side, top] of [below, above])
    for (let d = 16; d <= 96; d += 8) for (const left of [at + d, at - d - width]) if (clear(left, top)) return { side, left, top };
  for (const [side, top] of [above, below]) for (let left = at + 16; left >= edge; left -= 8) if (free(left, top)) return { side, left, top };
  return null;
}

export interface YearsLine {
  left: number;
  top: number;
  height: number;
}

/** From the job's bar down to the technology's, in the middle of the years they share. null: the job is not above, not wholly in view, or shares no years. */
function yearsFrom(job: Rect, technology: Rect, view: Rect | null): YearsLine | null {
  const from = Math.max(job.left, technology.left);
  const to = Math.min(job.right, technology.right);
  if (to <= from || job.bottom >= technology.top) return null;
  if (view && (job.top < view.top || job.bottom > view.bottom || job.left < view.left || job.right > view.right)) return null;
  return { left: Math.round((from + to) / 2) - 1, top: job.bottom, height: technology.top - job.bottom };
}

/** One or two jobs: a line each. Three or more, one that cannot be drawn, or two on top of each other: none. view: leave it out to skip the test of what is in sight. */
export function yearsLines(jobs: Rect[], technology: Rect, view: Rect | null = null): YearsLine[] {
  const lines = jobs.flatMap((job) => yearsFrom(job, technology, view) ?? []);
  if (lines.length !== jobs.length || lines.length > 2) return [];
  return lines.length === 2 && Math.abs(lines[0]!.left - lines[1]!.left) < 6 ? [] : lines;
}
