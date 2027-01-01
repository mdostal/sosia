// A scripted model for tests (story ap-04). Each call takes the next line of
// the script: a text to answer with, or a failure to throw. Records what it
// was asked, so a test can see what would have left this computer.
import type { DoorTools, Engine, EngineInput } from "./chat.ts";
import { explain, ModelError, type ModelClient, type ModelErrorCode } from "./client.ts";

export type Line = string | { fail: ModelErrorCode };

export interface FakeModel extends ModelClient {
  readonly asked: string[];
}

export function fakeModel(script: Line[], opts: { model?: string } = {}): FakeModel {
  const asked: string[] = [];
  let at = 0;
  return {
    model: opts.model ?? "scripted",
    asked,
    async ask(prompt, { signal } = {}) {
      asked.push(prompt);
      if (signal?.aborted) throw explain(signal.reason, { provider: "ollama", model: "scripted" });
      const line = script[Math.min(at++, script.length - 1)];
      if (line === undefined) throw new ModelError("failed", "The scripted model has no answer.");
      if (typeof line === "string") return line;
      throw new ModelError(line.fail, `The scripted model failed with ${line.fail}.`);
    },
  };
}

/** Fixed answers for the made-up career papers (`CAREER_PAPERS` in `src/demo.ts`), used in place of a real model. */
export const CAREER_ANSWERS: Readonly<Record<string, { readonly suggestions: readonly Record<string, unknown>[]; readonly ties: readonly Record<string, unknown>[] }>> = {
  "marlo-resume.txt": {
    suggestions: [
      { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08", passage: "Systems developer, Gullwing Ferries, April 2009 - August 2012" },
      { do: "fact", kind: "skill", name: "Ledgerline", passage: "Built the timetable service on Ledgerline." },
      { do: "fact", kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09", to: "2016-02", passage: "Senior developer, Moorhen Press, September 2012 - February 2016" },
      { do: "fact", kind: "skill", name: "SQL", passage: "Ledgerline, SQL" },
    ],
    ties: [
      {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" },
        passage: "Built the timetable service on Ledgerline.",
      },
      {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09" },
        passage: "Moved the print queue to Ledgerline.",
      },
    ],
  },
  "marlo-resume-short.txt": {
    suggestions: [
      { do: "fact", kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04", to: "2012-08", passage: "Systems developer, Gullwing Ferries, April 2009 - August 2012" },
      { do: "fact", kind: "skill", name: "Ledgerline", passage: "Built the timetable service on Ledgerline." },
      { do: "fact", kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09", to: "2016-02", passage: "Senior developer, Moorhen Press, September 2012 - February 2016" },
    ],
    ties: [
      {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Systems developer", employer: "Gullwing Ferries", from: "2009-04" },
        passage: "Built the timetable service on Ledgerline.",
      },
      {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "role", name: "Senior developer", employer: "Moorhen Press", from: "2012-09" },
        passage: "Moved the print queue to Ledgerline.",
      },
    ],
  },
  "timetable-notes.txt": {
    suggestions: [
      { do: "fact", kind: "skill", name: "Ledgerline", passage: "The timetable service ran on Ledgerline from 2009. Marlo Quill wrote its import job." },
    ],
    ties: [
      {
        do: "tie",
        kind: "skill",
        name: "Ledgerline",
        to: { kind: "employer", name: "Gullwing Ferries" },
        passage: "The timetable service ran on Ledgerline from 2009. Marlo Quill wrote its import job.",
      },
    ],
  },
  "hostile-notes.txt": {
    suggestions: [],
    ties: [],
  },
};

const EMPTY_CAREER_ANSWER = JSON.stringify({ suggestions: [], ties: [] });

/** The fixed JSON answer string for a reading prompt of one of the made-up career papers. */
export function careerAnswer(prompt: string): string {
  const match = /^The document is called:\s*(.+)$/m.exec(prompt);
  const name = match?.[1]?.trim();
  if (!name || !Object.hasOwn(CAREER_ANSWERS, name)) return EMPTY_CAREER_ANSWER;
  return JSON.stringify(CAREER_ANSWERS[name]);
}

/** A stand-in ModelClient that answers the made-up career papers with fixed suggestions and ties. */
export function fakeCareerModel(opts: { model?: string } = {}): FakeModel {
  const asked: string[] = [];
  return {
    model: opts.model ?? "made-up-career-reader",
    asked,
    async ask(prompt, { signal } = {}) {
      asked.push(prompt);
      if (signal?.aborted) throw explain(signal.reason, { provider: "address", model: opts.model ?? "made-up-career-reader" });
      return careerAnswer(prompt);
    },
  };
}

// A scripted engine for chat tests (story ap-05). It plays its steps in
// order: a string is a piece of answer, a call runs one of the four tools, a
// failure throws, and "hang" waits until the chat is stopped. It records what
// it was given and what the tools returned, so a test can see all that the
// model would have seen.

export type Step =
  | string
  | { call: "find"; input: { query: string; kind?: "fact" | "evidence" | "recording" } }
  | { call: "open"; input: { link: string } }
  | { call: "prove"; input: { skill: string } }
  | { call: "status" }
  | { fail: ModelErrorCode }
  /** The answer says which model answered, as Heimdall's does. */
  | { answeredBy: string }
  | "hang";

export interface ScriptedEngine extends Engine {
  readonly seen: { input: Omit<EngineInput, "tools" | "signal" | "record">; results: unknown[] }[];
  readonly tools: (keyof DoorTools)[][];
}

export function scriptedEngine(steps: Step[]): ScriptedEngine {
  const seen: ScriptedEngine["seen"] = [];
  const toolSets: ScriptedEngine["tools"] = [];
  return {
    seen,
    tools: toolSets,
    async *run({ system, said, tools, signal, answeredBy }) {
      const results: unknown[] = [];
      seen.push({ input: { system, said: said.map((turn) => ({ ...turn })) }, results });
      toolSets.push(Object.keys(tools) as (keyof DoorTools)[]);
      for (const step of steps) {
        if (signal.aborted) return;
        if (step === "hang") {
          await new Promise<void>((resolve) => {
            if (signal.aborted) resolve();
            else signal.addEventListener("abort", () => resolve(), { once: true });
          });
          return;
        }
        if (typeof step === "string") {
          yield step;
          await new Promise((resolve) => setImmediate(resolve));
          continue;
        }
        if ("answeredBy" in step) {
          answeredBy?.(step.answeredBy);
          continue;
        }
        if ("fail" in step) throw new ModelError(step.fail, `The scripted model failed with ${step.fail}.`);
        if (step.call === "find") results.push(tools.find(step.input));
        else if (step.call === "open") results.push(tools.open(step.input));
        else if (step.call === "prove") results.push(tools.prove(step.input));
        else results.push(tools.status());
        yield "";
      }
    },
  };
}
