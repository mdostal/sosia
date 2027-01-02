# Coming from GigRadar

Sosia needs no GigRadar. This page is for a twin that began in GigRadar: how to read it from there, feed it, and move its records over for good. Until the switch, GigRadar owns those records and Sosia keeps a copy (a **mirror**); in a mirror, each screen says GigRadar owns the twin and nothing has a button. How the switch works inside is in [the architecture](ARCHITECTURE.md#moving-out-of-gigradar).

## Reading and feeding

```sh
export SOSIA_HOME=/path/to/a/private/folder
node src/cli.ts import gigradar --db /path/to/gigs.db --owner "Your Name"   # as the transcripts spell it
node src/cli.ts feed /path/to/gigradar-export   # after the twin owns its records; nothing in the folder is confirmed
```

The feed waits in **Waiting**, grouped by employer with **Show more** for later pages. Existing words and dates stay unchanged on Yes; **Change it first** makes an explicit edit. Refused facts and forgotten sources stay out. Export writers follow the [format-1 contract](neighbours.md#gigradar-export-hand-over-format-1).

An hourly job should run `node src/cli.ts import gigradar --hourly --db /path/to/gigs.db --owner "Your Name"`. It successfully skips an own twin before accessing GigRadar's database. Normal import still refuses an own twin. This command does not install or update a system scheduler; existing jobs must adopt it separately.

In the window, a twin with nothing in it offers to bring your record in from GigRadar. What came with a GigRadar import waits in **Waiting** too, without buttons.

## The switch

Until the switch, GigRadar owns your records and Sosia keeps a copy. When you call Sosia solid, it can own them:

```sh
node src/cli.ts switch check --db <gigs.db>          # every count and link compared, and GigRadar's two quiet weeks; changes nothing
node src/cli.ts switch go --db <gigs.db> --solid     # only when that check passes; the copy from before is kept
node src/cli.ts switch back                          # within two weeks: names everything written since
node src/cli.ts switch back --yes                    # keeps that aside and puts the copy back; GigRadar owns again
```

The switch happens only when every count and link matches, GigRadar asked Sosia for facts for at least two weeks, and no difference that matters turned up in the last two. For now it also waits while GigRadar holds career interviews: moving them is not built yet. After two weeks there is no way back.

## Switching early

To take ownership early, first open the twin with the current Sosia (older formats are upgraded with a copy kept), and use the GigRadar installation that advertises continued collecting:

```sh
node src/cli.ts switch now --db /path/to/gigs.db --solid --gigradar /path/to/gigradar
node src/cli.ts switch now --db /path/to/gigs.db --solid --gigradar-never-asked   # an older GigRadar that never asked Sosia anything
node src/cli.ts switch back          # names what was written since
node src/cli.ts switch back --yes    # within fourteen days; keeps those writes in a separate copy
```

`now` explicitly skips the two quiet weeks. It requires the owner's `--solid` and a successful GigRadar `npm run --silent sosia:capabilities` response. An older GigRadar has no such response; if it never asked Sosia anything it does not notice the switch, and `--gigradar-never-asked` takes its place (it refuses when GigRadar's database shows otherwise). Evidence whose target GigRadar had removed stays as it is and is named in `brokenBefore`. Under the folder lock it creates its own backup immediately before the final import, restores it privately inside the twin folder and verifies every SQLite database plus counts and hashes against the live files. The backup defaults to `backups/`; optional `--backup <destination>` chooses a new output archive. A final import and link checks precede the atomic switch. Imported confirmations become proposals: “GigRadar says you confirmed this” until the owner confirms each fact in Sosia. The older `switch go` keeps its quiet-period checks.

## What GigRadar reads back

GigRadar makes resumes and profiles; Sosia does not. It asks the twin through `sosia mcp` like any other [neighbour](../README.md#neighbours), for example the two lists under the map ("Strong, but hardly shown" and "You talk about this often").
