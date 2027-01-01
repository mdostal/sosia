// Experience Graph (PANT-2178): the owner's career as a bi-temporal knowledge
// graph. Self-contained: it imports only node builtins, its own files and the
// pure text helpers in ./text-key.ts. Every call here passes `opts.db`.
// Carried over from GigRadar's src/lib/experience-graph; until the switch
// (docs/ARCHITECTURE.md, "Moving out of GigRadar") fix bugs in both.
export * from "./schema.ts";
export * from "./store.ts";
export type { FactDates } from "./dates.ts";
export * from "./freshness.ts";
export * from "./life.ts";
export * from "./interviewer.ts";
export { configureExperienceGraphStorage, type ExperienceGraphStorage } from "./storage.ts";
