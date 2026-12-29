// A stand-in for the claude command (ap-24), for tests only. It plays a
// recorded, made-up stream from a scenario file and writes down how it was
// started: its arguments, folder, environment names, what came on stdin and
// the MCP config it was given. In "live" mode it does what the real command
// does with that config: starts `sosia mcp`, lists its tools, calls one and
// streams back what came. Nothing here talks to Anthropic.
import { spawnSync } from "node:child_process";
import fs from "node:fs";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

interface Scenario {
  record: string;
  lines?: unknown[];
  /** Keep running after the lines, until killed. */
  hang?: boolean;
  /** Pay no attention to SIGTERM, so only SIGKILL stops it. */
  ignoreTerm?: boolean;
  /** Start a child of its own too, to see it goes with the command. */
  child?: boolean;
  live?: { query: string; extraLink: string };
  auth?: unknown;
  authExit?: number;
  exitCode?: number;
}

const args = process.argv.slice(2);
const scenario = JSON.parse(fs.readFileSync(args[0]!, "utf8")) as Scenario;
const flags = args.slice(1);
const out = (line: unknown) => process.stdout.write(`${JSON.stringify(line)}\n`);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

if (flags[0] === "auth" && flags[1] === "status") {
  fs.writeFileSync(scenario.record, JSON.stringify({ argv: flags, envKeys: Object.keys(process.env).sort() }));
  process.stdout.write(`${JSON.stringify(scenario.auth ?? {})}\n`);
  process.exit(scenario.authExit ?? 0);
}

if (scenario.ignoreTerm) process.on("SIGTERM", () => {});

let stdin = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) stdin += chunk;

const configAt = flags.indexOf("--mcp-config");
const configFile = configAt >= 0 ? flags[configAt + 1] : undefined;
const config = configFile ? fs.readFileSync(configFile, "utf8") : null;
const configMode = configFile ? fs.statSync(configFile).mode & 0o777 : null;
let childPid: number | null = null;
if (scenario.child) {
  const kid = spawnSync(process.execPath, ["-e", "const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(c.pid);c.unref();"], { encoding: "utf8" });
  childPid = Number(kid.stdout.trim());
}
fs.writeFileSync(scenario.record, JSON.stringify({ argv: flags, cwd: process.cwd(), cwdFiles: fs.readdirSync(process.cwd()), envKeys: Object.keys(process.env).sort(), stdin, config, configFile, configMode, pid: process.pid, childPid }));

if (scenario.live && config) {
  const sosia = (JSON.parse(config) as { mcpServers: Record<string, { command: string; args: string[]; env?: Record<string, string> }> }).mcpServers.sosia!;
  const client = new Client({ name: "stand-in", version: "0" });
  await client.connect(new StdioClientTransport({ command: sosia.command, args: sosia.args, env: { ...(process.env as Record<string, string>), ...sosia.env } }));
  const { tools } = await client.listTools();
  out({ type: "system", subtype: "init", tools: tools.map((t) => `mcp__sosia__${t.name}`), mcp_servers: [{ name: "sosia", status: "connected" }] });
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: "tu_1", name: "mcp__sosia__twin_find", input: { query: scenario.live.query } }] } });
  const result = (await client.callTool({ name: "twin_find", arguments: { query: scenario.live.query } })) as { content: Array<{ type: string; text: string }> };
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tu_1", content: result.content }] } });
  const first = (JSON.parse(result.content[0]!.text) as { passages: Array<{ link: string }> }).passages[0]!.link;
  const answer = `It is on file (${first}). Something else (${scenario.live.extraLink}).`;
  out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: answer } } });
  out({ type: "assistant", message: { content: [{ type: "text", text: answer }] } });
  out({ type: "result", subtype: "success", is_error: false, result: answer });
  await client.close();
  process.exit(0);
}

for (const line of scenario.lines ?? []) {
  if (typeof line === "string") process.stdout.write(`${line}\n`);
  else out(line);
  await pause(5);
}
if (scenario.hang) setInterval(() => {}, 1000);
else process.exitCode = scenario.exitCode ?? 0;
