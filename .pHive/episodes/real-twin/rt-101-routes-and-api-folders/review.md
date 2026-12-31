# rt-101 own check (the independent review comes after)

- Every line of `http.ts` and `routes/hardly-shown.ts` compared with the old `server.ts`: the only differences are imports, `export`, the file comments and the route's options type (`{ home: string }`).
- Same checks in the same order; the dispatch line is unchanged.
- No import cycle: only `launch.ts` imports `server.ts`; `http.ts` imports no file of `src/app/`.
- `tsc --noUnusedLocals` reports nothing new in the touched files.
- The web types are the old lines, plus a type-only import of `Moment`.
