// Which engine answers a question (stories ap-05, ap-24). The owner's own
// signed-in claude command answers the owner in the window only: a plan is
// for its owner. A question from a neighbour or a caller never starts it.
import { aiEngine, type Engine } from "./chat.ts";
import { claudeEngine, type ClaudeCommand } from "./claude-here.ts";
import { languageModel, ModelError } from "./client.ts";
import type { ModelSetting } from "./config.ts";

/** Who asks: the owner in the window, another twin (a neighbour), or a caller such as Cardea. */
export type Asker = "owner" | "neighbour" | "caller";

export interface EngineOptions {
  home: string;
  asker: Asker;
  claude?: ClaudeCommand;
  fetch?: typeof globalThis.fetch;
}

export function engineFor(setting: ModelSetting, opts: EngineOptions): Engine {
  if (setting.provider === "claude") {
    if (opts.asker !== "owner") throw new ModelError("no_model", "The owner's claude command answers the owner only. Choose a model with a key, or Ollama, for questions from others.");
    return claudeEngine(opts.home, setting, opts.claude ? { command: opts.claude } : {});
  }
  return aiEngine(languageModel(setting, opts.fetch ? { fetch: opts.fetch } : {}), setting);
}
