# Contributing

Work goes to a branch from `dev` and a pull request to `dev`. Run `scripts/verify` first; the pull request carries the output of `scripts/gate-summary`. Mark a breaking change with `!` in the commit subject (`feat!: ...`). Releases read it.

## Making a release

Releases are made on our own machines, never by GitHub Actions. They follow the shared update standard (vulcan#64): every release carries a manifest, `release.json`, that says its version, whether it is easy or breaking, and what changes.

**Once: the update key.** `scripts/release keygen <file outside the repo>` makes a new Ed25519 key. The private half goes to that file; keep it safe and back it up, because installed copies only take releases signed with it. The public half is written to `src/app/update-key.pem`; commit it through a pull request to `dev`. Until it is there, Sosia does not look for releases.

**Each release.**

1. Raise `version` in `package.json` through a pull request to `dev`, and promote `dev` to `main`.
2. On `main`, at the same commit as `origin/main`, with nothing uncommitted:

   ```sh
   export SOSIA_RELEASE_KEY=/path/outside/the/repo/update-key
   scripts/release            # try it: writes release/<version>/ and changes nothing else
   scripts/release --publish  # the same, then tags v<version> and puts it on GitHub
   ```

`scripts/release` runs `scripts/verify` and stops if it fails. It reads the commit subjects since the last `v*` tag: one `feat!:` or `fix!:` makes the release breaking, and the subject becomes the plain sentence the owner reads. `feat`, `fix` and `perf` subjects become the list of changes. It packs the program (`npm pack`), writes the file's hash into the manifest, signs the manifest and puts the three files on the release: the package, `release.json` and `release.json.sig`.

`--min-from <version>` names the oldest version that may update straight to this one (default `0.1.0`). An older install is told to take a release in between first.

The manifest also lists every breaking release so far, so an install that skips one still sees the update as breaking.
