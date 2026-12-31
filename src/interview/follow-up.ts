// The follow-up on the facet just answered (story so-24). Carried from
// GigRadar's src/lib/career-graph/live-interview.ts (METRIC_PROBE,
// chooseFollowUp and probesAsked, at e97d5e7a). It is pure. Until the switch,
// fix a bug in both.
import { hasMetricText as hasMetric, type InterviewProbeKind } from "../graph/interviewer.ts";
import type { CareerFacet } from "../graph/schema.ts";

const CHOICE = /\b(chose|choose|chosen|picked|pick|went with|opted|decided|switched|migrated|moved (from|to|off)|replaced|instead of|rather than|adopted|standardi[sz]ed on)\b/i;
const WHY = /\b(because|since|so that|so we|due to|trade-?offs?|in order to|the reason|which meant|to avoid|cheaper|faster|simpler|safer|needed|couldn't|could not|wasn't|was not)\b/i;
const MIGRATION = /\b(migrat\w*|replac\w*|switch\w*|moved (from|off)|rewr(o|i)te\w*|ported|instead of|rather than)\b/i;
const FAILURE = /\b(outage|incident|fail\w*|broke|broken|bug\w*|downtime|rollback|post-?mortem|on-?call|degrad\w*|bottleneck\w*|hot ?spot|limit\w*|throttl\w*|backlog)\b/i;

const METRIC_PROBE: Partial<Record<CareerFacet, (n: string) => string>> = {
  outcomes: (n) => `Can you put a number on that for ${n}? Before and after, a percentage, money, latency, users: even a rough range is useful.`,
  scale: (n) => `Roughly how big did ${n} get? Users, requests per second, data volume, team size, uptime.`,
  role: (n) => `How big was what you owned on ${n}? People led, services, budget, or share of the codebase.`,
  architecture: (n) => `What load was that architecture of ${n} built for? Requests, data volume, number of services or regions.`,
  decisions: (n) => `What did that decision on ${n} change, measurably? Cost, speed, incidents, delivery time.`,
};

/**
 * Picks a follow-up on the facet just answered, or null to move on. Each
 * probe is asked once per facet; at most `maxFollowUps` follow-ups, as the
 * interview's depth paces it.
 */
export function chooseFollowUp(
  node: { name: string },
  facet: CareerFacet,
  answer: string,
  asked: ReadonlySet<InterviewProbeKind>,
  maxFollowUps = 2,
): { probe: InterviewProbeKind; text: string } | null {
  if (asked.size - (asked.has("gap") ? 1 : 0) - (asked.has("confirm") ? 1 : 0) >= maxFollowUps) return null;
  if (facet === "dates" || facet === "links" || facet === "summary") return null;
  const n = node.name;
  if (!asked.has("metric") && METRIC_PROBE[facet] && !hasMetric(answer)) return { probe: "metric", text: METRIC_PROBE[facet]!(n) };
  if (!asked.has("why") && CHOICE.test(answer) && !WHY.test(answer)) {
    return { probe: "why", text: `Why that choice on ${n}? What problem made it the right call at the time, and what did it cost you?` };
  }
  if (!asked.has("comparison") && (MIGRATION.test(answer) || facet === "decisions" || (facet === "stack" && CHOICE.test(answer)))) {
    return { probe: "comparison", text: `What did you weigh it against on ${n}, and with the same constraints, what would you choose today?` };
  }
  if (!asked.has("failure") && (facet === "architecture" || facet === "scale") && !FAILURE.test(answer)) {
    return { probe: "failure", text: `What broke or bottlenecked on ${n} as it grew, and how did you handle it?` };
  }
  return null;
}

/** The probes asked on this facet since the interview last moved to another one. `turns` are the questions asked and not taken back, in order. */
export function probesAsked(turns: ReadonlyArray<{ nodeId: number | null; facet: CareerFacet | null; probe: InterviewProbeKind }>, nodeId: number, facet: CareerFacet): Set<InterviewProbeKind> {
  const asked = new Set<InterviewProbeKind>();
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i]!;
    if (turn.nodeId !== nodeId || turn.facet !== facet) break;
    asked.add(turn.probe);
  }
  return asked;
}
