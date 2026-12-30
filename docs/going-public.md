# Going public

The repository is private today and is to become public before the first download (ap-08). Once it is public, everything in it and in its history is public for good: copies and caches outlive a deletion. This page is what the owner does on that day, and the list of what the history holds.

Nobody but the owner makes the repository public.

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

## On the day

1. On an up-to-date clone, with `SOSIA_PRIVATE_WORDS` set, run `scripts/check-public --history --all`. Every hit is fixed in the files through a pull request, or, if it is in the history only, added to the table below.
2. Read the table below. A hit there will be public. If one must not be, stop: the way out is a fresh repository from the current files, not a history rewrite of this one.
3. Delete branches that are merged or abandoned, so only `dev`, `main` and their tags remain to be read.
4. Look through the pictures in the repository, and through the titles and text of issues and pull requests: they become public too.
5. In the repository's settings, under **Security**, turn on private vulnerability reporting (`SECURITY.md` sends people there), secret scanning and push protection.
6. Make the repository public.
7. Make sure the **Security** tab offers **Report a vulnerability**, and the README, CONTRIBUTING.md and SECURITY.md read right on the repository's page.

## What the history holds

`scripts/check-public --history` fails on any hit in the history that is not in this table, and passes on those that are. Each row is a commit (at least its first 7 characters), the file (or `(commit message)`) and the rule. Never write the value found.

| commit | file | rule |
|---|---|---|
| 6ab3c90 | src/__tests__/meaning.test.ts | private-host |
| 9e6de8e | src/__tests__/model.test.ts | api-key |
| 9e6de8e | src/__tests__/model.test.ts | private-host |
| 079d136 | src/__tests__/backup.test.ts | api-key |
| 7f78bf14 | scripts/package-try | home-path |
| 600dce5c | scripts/package-linux | private-host |

On 2026-12-29 the check found nothing in the files or the history of any branch, without a private-words list. The owner's run with the list is still to come (step 1).

The row above is a made-up address in a test of the refusal of addresses that are not on this computer (so-04); the next commit replaced it with an address made for documentation.

The two rows for `9e6de8e` are made-up keys and addresses in the tests of the model setting (ap-04): keys that only look like a company's, and private addresses that the setting must refuse without https. A later commit replaced them with keys of no company's shape and addresses made for documentation.

The row for `079d136` is a made-up key in the tests of backing up (ap-10), there to prove a backup never holds the key; it only looked like a company's. A later commit replaced it with a key of no company's shape.

The rows for `7f78bf14` and `600dce5c` are made up too: the home folder of the test user `person` in a clean container, and a build address that stands for nobody (PANT-4421). The next commit replaced both.
