# Going public

The repository is public since 2026-12-30, by the owner's decision. Everything in it and in its history is public for good: copies and caches outlive a deletion. So nothing private may ever be committed, on any branch, or written in an issue or a pull request. This page says what the checks look for, what was looked at on the day, and what the history holds.

A twin is never part of this. It lives in `SOSIA_HOME`, outside the repository, on its owner's own computer.

## What the checks do

`scripts/check-public` looks through every tracked file, and every new file git does not ignore, for:

| rule | what it finds |
|---|---|
| `home-path` | a path inside somebody's home folder on Linux, macOS or Windows. Placeholders such as `you` or `user` pass. |
| `private-host` | a name on a private network (`.local`, `.lan`, `.internal`, `.home.arpa`, a tailnet), a private IP address, or a login at a machine with no domain |
| `private-key` | the first line of a private key |
| `api-key` | the shape of a GitHub, Anthropic, OpenAI, AWS, Slack, Google, GitLab, npm or Stripe key, or a long secret assigned to something called a key, token, secret or password |
| `email` | an email address, unless its domain is made for examples (`example.com`, `.test`, ...) or nobody reads it (`noreply`) |
| `private-word` | a word from the owner's own list (below) |

It names the file, the line and the rule, never the value, so its output can go into a public pull request. Pictures and other binary files are skipped: look at them yourself.

`--history` also looks through every line every commit before `HEAD` added, and every commit message. In a commit message, the address on a trailer such as `Co-authored-by:` passes: it is as public as the author's own. A copyright line names its holder on purpose and passes the private-word rule. `--all` looks through every branch and tag.

`scripts/verify` runs `scripts/check-public --history` and `scripts/check-licences` before the tests, so every change is checked from now on. `scripts/check-licences` reads `package-lock.json`: what ships with the app may be MIT, ISC, BSD or Apache-2.0; tools used only in development may also be MPL-2.0. A font from a `@fontsource/` package may also be SIL Open Font License 1.1 (OFL-1.1), and nothing else may (owner's decision, 2026-12-29, PANT-3937). The window ships Alegreya and Alegreya Sans this way. The OFL allows bundling them in an MIT app as long as the licence text goes with the fonts and they are never sold on their own, so the build puts `assets/OFL.txt` beside the woff2 files. The `@font-face` rules come from `.pHive/brand/tokens.json` and the files are served by the window itself (`font-src 'self'`).

## The owner's private words

The check cannot know the names of the people, companies and machines in the owner's life, and a list of them in the repository would be the leak. So the list lives outside it, one word or name per line, `#` for a comment:

```sh
export SOSIA_PRIVATE_WORDS=/path/outside/the/repo/private-words.txt
scripts/check-public --history --all
```

Put in it what must never be public: your contacts' and employers' names, your machines' names, your own user name. Agents never see this file.

## What was looked at on the day

On 2026-12-30, on a copy with every branch and every pull request:

1. `scripts/check-public --history --all`. Every hit is in the table below.
2. Every version of every text file, every commit message, and every issue, pull request, comment and review, compared on the owner's computer with a real twin: names of people, employers, clients and addresses, and any eight words in a row. Only product names, the licence's copyright line and everyday phrases matched.
3. Every screenshot in the history, by eye and by reading the text out of it. They show the made-up twin.
4. After the switch: secret scanning, push protection and private vulnerability reporting are on.

## What the history holds

`scripts/check-public --history` fails on any hit in the history that is not in this table, and passes on those that are. Each row is a commit (at least its first 7 characters), the file (or `(commit message)`) and the rule. Never write the value found.

| commit | file | rule |
|---|---|---|
| 410e9f77ad0d | src/__tests__/sound-followup.test.ts | private-host |
| 6ab3c90 | src/__tests__/meaning.test.ts | private-host |
| 9e6de8e | src/__tests__/model.test.ts | api-key |
| 9e6de8e | src/__tests__/model.test.ts | private-host |
| 079d136 | src/__tests__/backup.test.ts | api-key |
| 7f78bf14 | scripts/package-try | home-path |
| 600dce5c | scripts/package-linux | private-host |
| 12b6722 | .pHive/audits/ui-audit/ap-34/post-merge/desktop-flows.json | private-host |
| 12b6722 | .pHive/audits/ui-audit/ap-34/post-merge/mobile-flows.json | private-host |
| 76fe8c8 | desktop/tauri.conf.json | email |
| fb62f8e | src/__tests__/app-devices.test.ts | private-host |
| 982d111 | web/src/__tests__/other-devices.test.tsx | private-host |
| 8070ef8 | src/__tests__/mcp-http.test.ts | private-host |
| 8070ef8 | web/src/__tests__/neighbours.test.tsx | private-host |
| 8070ef8 | web/src/screens/Neighbours.tsx | private-host |
| 799d0f2 | src/__tests__/heimdall.test.ts | api-key |
| a691a9f08a1c | src/material/read.ts | private-host |
| a691a9f08a1c | src/__tests__/slides-and-pages.test.ts | private-host |

The row above is a made-up address in a test of the refusal of addresses that are not on this computer (so-04); the next commit replaced it with an address made for documentation.

The two rows for `9e6de8e` are made-up keys and addresses in the tests of the model setting (ap-04): keys that only look like a company's, and private addresses that the setting must refuse without https. A later commit replaced them with keys of no company's shape and addresses made for documentation.

The row for `079d136` is a made-up key in the tests of backing up (ap-10), there to prove a backup never holds the key; it only looked like a company's. A later commit replaced it with a key of no company's shape.

The rows for `7f78bf14` and `600dce5c` are made up too: the home folder of the test user `person` in a clean container, and a build address that stands for nobody (PANT-4421). The next commit replaced both.

The rows for `12b6722`, `76fe8c8` and `799d0f2` are on branches that were never merged as they were: a tool's name with its version (`name@1`), an icon file name with `@2x` in it, and a made-up token in a test.

The sound-test row is a JavaScript property access mistaken for a private hostname. A later commit calls a destructured function instead.

## Topics on GitHub (owner step)

The repository has no topics yet, so people who search GitHub by topic do not find it. Adding them is the owner's step; nothing here sets them. The list, in one command for the owner to run:

```sh
gh repo edit mdostal/sosia \
  --add-topic digital-twin --add-topic mcp --add-topic mcp-server \
  --add-topic model-context-protocol --add-topic claude-code --add-topic codex \
  --add-topic provenance --add-topic citations --add-topic local-first \
  --add-topic personal-knowledge-base --add-topic sqlite --add-topic typescript
```
