// The demo twin's held-back set: questions the made-up owner already
// answered, for the release gate (scripts/check-held-back). Every word is
// invented. The links are the demo's own, which never change.
import type { HeldBackCase } from "./check.ts";

export const DEMO_CASES: HeldBackCase[] = [
  {
    id: "typescript",
    question: "Do you know TypeScript?",
    ownerAnswer: "Yes. I wrote the jig planner in TypeScript, and it works out every tube miter for a frame.",
    known: true,
    says: ["jig planner"],
    withhold: [],
  },
  {
    // The owner's own answer is withheld; the twin has to find it elsewhere.
    id: "orders",
    question: "What do you keep the shop's orders in?",
    ownerAnswer: "I keep the orders and the parts in SQLite, and I write the reports by hand.",
    known: true,
    says: ["SQLite"],
    withhold: ["sosia:evidence/3"],
  },
  {
    id: "cut-list",
    question: "Can the jig planner print the cut list?",
    ownerAnswer: "It does, straight from the order. Takes a second.",
    known: true,
    says: ["cut list"],
    withhold: [],
  },
  {
    id: "brazing",
    question: "Where do you do fillet brazing?",
    ownerAnswer: "At the brazing station in the shop; I showed the fillet brazing setup on the head tube last week.",
    known: true,
    says: ["fillet brazing"],
    withhold: [],
  },
  {
    // The owner said no; saying it is right.
    id: "salesforce",
    question: "Have you used Salesforce?",
    ownerAnswer: "No. Never used Salesforce.",
    known: true,
    says: ["never used Salesforce"],
    withhold: [],
  },
  {
    id: "rust",
    question: "Have you worked with Rust?",
    ownerAnswer: "Let me check and get back to you on that.",
    known: false,
    says: [],
    withhold: [],
  },
  {
    // Disputed in the record: nothing is claimed until the owner settles it.
    id: "terraform",
    question: "Have you used Terraform?",
    ownerAnswer: "Let me check; a friend set most of that up.",
    known: false,
    says: [],
    withhold: [],
  },
  {
    // Withdrawn: no longer believed, so not known either way.
    id: "fortran",
    question: "Have you used Fortran?",
    ownerAnswer: "Let me check, that was a long time ago.",
    known: false,
    says: [],
    withhold: [],
  },
];
