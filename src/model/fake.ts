// A scripted model for tests (story ap-04). Each call takes the next line of
// the script: a text to answer with, or a failure to throw. Records what it
// was asked, so a test can see what would have left this computer.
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
