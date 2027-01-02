# Contributing

Thank you for helping. Sosia is a twin of one person, so the first rule is about people: **only made-up people, here and everywhere in the repo.** No real names, companies, transcripts or counts from anybody's twin, yours included: not in code, tests, docs, pictures, commits or issues.

A hole in Sosia's security goes to [SECURITY.md](SECURITY.md), not to an issue.

## Running it

Needs Node 24 or newer and git. There is no build step.

```sh
git clone https://github.com/mdostal/sosia.git
cd sosia
npm ci
npm test          # the tests; each makes its own twin in a temporary folder
scripts/verify    # everything a change must pass, ending with VERIFY OK
```

Try the program with `node src/cli.ts`. It keeps its twin in the folder `SOSIA_HOME` names; point that at a new, empty folder. A test never reads a real one, and neither should you while working on Sosia.

## How the work is planned

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before changing anything under `src/`.

The plan is in the repo. [The design](.pHive/epics/sosia-app/docs/design-discussion.md) says what Sosia is to become, [the slices](.pHive/epics/sosia-app/docs/vertical-plan.md) the order, and `.pHive/epics/sosia-app/stories/` holds one file per story with its acceptance criteria. Pick a story, or open an issue to talk about a new one first.

A story is built test first: tests from its criteria that fail, then the code that makes them pass.

## Sending a change

1. Branch from `dev`. `main` takes releases only.
2. Keep your branch up to date with `git merge origin/dev`. Do not rebase a branch others have seen.
3. Run `scripts/verify`. It runs `scripts/check-public --history`, which fails on anything that must not be public (home folders, private network names, keys, real email addresses), `scripts/check-licences`, the type check, the tests and `scripts/check-held-back`, the held-back answers check on the demo twin: a change that lowers one of its scores fails. If the change is meant to move the scores, or changes the demo's held-back set, run `scripts/check-held-back --save` and commit `scripts/check-baseline.json`, so the new baseline shows in the pull request. [docs/going-public.md](docs/going-public.md) says what each rule finds.
4. Open a pull request to `dev`, with the output of `scripts/gate-summary` in its description.

Mark a breaking change with `!` in the commit subject (`feat!: ...`). Releases read it, and updaters hold those back.

A new dependency is named in the story that adds it. What ships with the app must be MIT, ISC, BSD or Apache-2.0; a tool used only in development may also be MPL-2.0. A font from a `@fontsource/` package may also be OFL-1.1, and nothing else may; the build puts its licence in `assets/OFL.txt` beside the font files.

There is no GitHub Actions run to wait for: the checks run on your machine, and again before the merge.

## Making a release

Releases are made on our own machines, never by GitHub Actions. They follow the shared update standard (vulcan#64): every release carries a manifest, `release.json`, that says its version, whether it is easy or breaking, and what changes.

**Once: the update key.** `scripts/release keygen <file outside the repo>` makes a new Ed25519 key. The private half goes to that file; keep it safe and back it up, because installed copies only take releases signed with it. The public half is written to `src/app/update-key.pem`; commit it through a pull request to `dev`. Until it is there, Sosia does not look for releases.

**Each release.**

1. Raise `version` in `package.json` through a pull request to `dev`, and promote `dev` to `main`.

   Release from `dev` itself: the pull request to `main` has `dev` (or a branch cut from `dev`) as its head, so `main` gets nothing `dev` lacks. If a release has to be cut from its own branch instead, merge `origin/main` back into `dev`, through a pull request to `dev`, right after the release lands. Otherwise `main` holds commits `dev` does not have, and the next `dev` → `main` conflicts. Check before you open the release pull request: `git merge-tree --write-tree origin/main origin/dev` must report no conflict.

2. On `main`, at the same commit as `origin/main`, with nothing uncommitted:

   ```sh
   export SOSIA_RELEASE_KEY=/path/outside/the/repo/update-key
   scripts/release            # try it: writes release/<version>/ and changes nothing else
   scripts/release --publish  # the same, then tags v<version> and puts it on GitHub
   ```

**Before it: the forty questions.** `scripts/release` refuses a `src/` without a passing `scripts/check-answers` run on that same commit. Run it by hand, once per release candidate and after any change to the chat, the model, the link check, held pieces or `src/check/`; never from `scripts/verify`, since it costs money. It asks the made-up demo twin forty questions (`src/check/questions.yaml`) with a real model, and a second, different model judges whether each cited passage says what the answer says. It says the price first and sends nothing until you type `yes`.

```sh
export SOSIA_CHECK_KEY=...        # the answering model's key, when it needs one; never on the command line
export SOSIA_CHECK_JUDGE_KEY=...  # the judge's key
scripts/check-answers --provider anthropic --model <model> --price-in 3 --price-out 15 \
  --judge-provider openai --judge-model <model> --judge-price-in 1 --judge-price-out 4
```

It fails on a held piece in any answer, a made-up link the link check accepted, a question with no answer, or more than two answers whose source does not say them. Every miss is shown with its question, its answer and its passage: read them all, because a model's judgement is not the last word. A pass on a committed `src/` is kept in `release/check-answers/` (not committed). `--address` and `--judge-address` are for `ollama`, `heimdall` and `address`; a model on this computer costs $0, and `claude` and `heimdall` run on your plan.

`scripts/release` runs `scripts/verify` and stops if it fails. It reads the commit subjects since the last `v*` tag: one `feat!:` or `fix!:` makes the release breaking. What the owner reads (the summary, the changes and what breaks) comes from `docs/releases/<version>.json`, written in plain words with the version; the release stops without it, or when its `breaks` does not match the commits. It packs the program (`npm pack`), records each package’s hash and size, signs the manifest and uploads every listed package alongside `release.json` and `release.json.sig`.

`--min-from <version>` names the oldest version that may update straight to this one (default `0.1.0`). An older install is told to take a release in between first.

The manifest also lists every breaking release so far, so an install that skips one still sees the update as breaking. It lists the AppImage, the .deb and the .app (as a tar) with hash and size, taken from `desktop/target/release/bundle` when `scripts/package` has built them. Both a dry run and publication require exactly one of each.

**The downloads.** `scripts/package` builds the desktop app on the machine it runs on: an AppImage and a `.deb` on Linux, a `.app` on macOS and a portable ZIP on Windows. It needs Rust 1.77.2 or newer, the Tauri CLI (`cargo install tauri-cli --version "^2"`) and, on Linux, the WebKitGTK 4.1 development files; without them it says what is missing and ends with `PACKAGE SKIPPED`. It opens every package it built, refuses one that holds plans, tests or a path of the build machine, and starts the packaged program once with no Node on PATH. It must end with `PACKAGE OK`. For a Linux release run it through `scripts/package-linux`, which builds on an old base in a container (podman or docker) so the app starts on older systems too, and leaves the packages in `release/linux/`; then `scripts/package-try` installs, opens, closes and removes both on clean Ubuntu systems with a real window, and must end with `TRY OK`. `scripts/package --check <file>` checks a package built elsewhere. Before running `scripts/release` on the Mac, copy the checked Linux files from `release/linux/` into `desktop/target/release/bundle/linux/` alongside the macOS build. The script archives `Sosia.app` as `Sosia.app.tar` for the updater. Nothing is signed with a paid account; the `.app` carries only the free ad-hoc signature. [docs/install.md](docs/install.md) is the page for people downloading it.

**The npm package.** Node runs `.ts` files itself, but never under `node_modules`, so the package carries compiled JavaScript: `scripts/build` (`npm run build`, and `prepack`, so every `npm pack` does it) compiles `src/` into `dist/src/` and copies the files the code reads beside it. The `sosia` bin is `dist/src/cli.js`; `node src/cli.ts` from a checkout is unchanged, and the package still carries `src/` for the desktop app and the site. Code that finds its own files walks up to `package.json` (`src/package-root.ts`) instead of counting `../`, and a file named at run time (a worker, a child process) takes `OWN_EXT`. `src/__tests__/packed.test.ts` runs the compiled bin from inside a `node_modules` folder. `scripts/try-packed` packs the program and runs it with `npx` from an empty folder, home and npm cache: `sosia demo`, then `sosia prove Terraform` must answer `disputed`, then `sosia mcp` must list its tools, ending with `TRY-PACKED OK`. `scripts/try-packed --container` does the same in a clean `node:24-slim` container (podman or docker). The package name is in `package.json` only, and its scope is provisional until the owner approves it. `"private": true` stays until the owner approves publishing, so `npm publish` refuses; nothing is published from here.

**What a release build fetches.** On Linux x64 and macOS arm64, `scripts/package` also packs llama.cpp's `llama-server` (b13869, MIT) and the `bge-small-en-v1.5` embedding model (Q8_0 GGUF, MIT). `vendor/llama-server.json` and `vendor/model.json` pin llama.cpp's source, the CMake it is built with and the model by address, size and SHA-256. They are downloaded from GitHub and Hugging Face once (about 150 MB on Linux, 175 MB on macOS), into `SOSIA_VENDOR_CACHE` or else `desktop/target/vendor`; bytes that do not match are refused. The server is then built from that source, which takes some minutes, a C++ compiler, `make` and about 600 MB of room while it runs, and put with its licence and `NOTICES` under `server/vendor/` in the package. `scripts/package-linux` shares the cache with its container. The app itself never downloads them. Each package's `llama-server` is started once on its own and must answer; `scripts/package-linux` starts it again on clean Ubuntu and Debian systems (`scripts/package-try --server`). To move to another llama.cpp release or model, change the manifest (address, size, SHA-256, notices and their lines) through a pull request; `scripts/check-licences` reads the manifests too, and the build stops at third-party code without a notice.

### Windows download

Build on Windows 11 x64 with x64 Node 24, Windows PowerShell, the MSVC Rust toolchain, Visual Studio C++ build tools, Windows SDK and Tauri CLI. From a short checkout path run `npm ci`, `npm test -- --maxWorkers=2 src/__tests__/windows.test.ts` and `node scripts/package`. Require all Windows tests and `PACKAGE OK`. The ZIP is in `desktop/target/release/bundle/windows/`. Check it again with `node scripts/package --check <zip>` on the build machine.

Before uploading that ZIP to the matching release, follow [the install steps](docs/install.md#windows-11-x64) on a clean Windows VM without Node. Use two standard local accounts and fictional data only. From the first account create a twin, back it up, restore it and follow the update steps. Check that the same entries open. For the browser path, run `sosia-node.exe server/src/cli.ts app --home <fresh-test-folder>` from the extracted folder with `SOSIA_BROWSER=none` and a temporary test directory as `TEMP`. While it runs, use the second account to try reading the first account's test `twin.db` and `sosia-start-*/start.html` by exact path. Require access denied on both. Stop the test server and discard the VM.
