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
