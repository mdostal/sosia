// A made-up Vulcan front door for tests (PANT-4811): a local-names folder of the test's
// own, the key the front door signs with, and the headers it adds to a request it lets
// in from the tailnet (Vulcan's docs/local-names.md, section 9). Made-up people only.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

import { readEntry, signProof } from "../app/local-names.ts";

/** A made-up tailnet name; never a real tailnet. */
export const TAILNET_HOST = "sosia.example-tailnet.example.test";
export const TAILNET_LOGIN = "owner@example.test";

export interface FrontDoorStandIn {
  dir: string;
  key: string;
  /** What startServer needs to register in this folder. */
  options: { localName: "sosia"; localNamesDir: string };
  /** The headers the front door adds for this person, signed for the app's running entry (Sosia's unless named). */
  vouch: (who?: { login?: string; name?: string; app?: string }) => Record<string, string>;
  /** Answers the front door's `tailnet` command on its private socket, as a running front door does. */
  answer: (apps: unknown[]) => Promise<void>;
  close: () => Promise<void>;
}

export function frontDoorStandIn(dir: string): FrontDoorStandIn {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const key = "ab".repeat(32);
  fs.writeFileSync(path.join(dir, ".tailnet-proof"), `${key}\n`, { mode: 0o600 });
  let socket: net.Server | null = null;
  return {
    dir,
    key,
    options: { localName: "sosia", localNamesDir: dir },
    vouch({ login = TAILNET_LOGIN, name = "Made-up Owner", app = "sosia" } = {}) {
      const entry = readEntry(app, { dir });
      if (!entry) throw new Error(`${app} is not on the made-up list`);
      return {
        "tailscale-user-login": login,
        "tailscale-user-name": name,
        "x-local-names-proof": signProof(key, { id: entry.id, login, name }),
      };
    },
    answer(apps) {
      socket = net.createServer((c) => c.once("data", () => c.end(JSON.stringify({ pid: process.pid, tailnet: { apps } }))));
      return new Promise((resolve) => socket!.listen(path.join(dir, ".fd"), () => resolve()));
    },
    close: () => new Promise((resolve) => (socket ? socket.close(() => resolve()) : resolve())),
  };
}
