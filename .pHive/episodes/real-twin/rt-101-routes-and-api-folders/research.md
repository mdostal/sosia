# rt-101 research

Helpers the hardly-shown route uses, and their other users in `src/app/server.ts`:

- `AppError`, `fail`, `json`, `readJson`, `withTwin`, `decisionError`: used by many other routes too, so server.ts imports them from `http.ts`.
- `badRequest`, `notFound`, `send`, `readBody`, `openForRequest`, `SAFETY_HEADERS`: what the above stand on; also used by server.ts.
- `withTwinAsync` stays in server.ts (only its own reads use it).
- The three zod schemas and the `hardly-shown.ts` imports are used by the route alone.

`src/app/launch.ts` imports `server.ts`; nothing moved imports either. A test pairs a device with a made-up tailscale: enable, code, pair through the tailnet Host, then DELETE.
