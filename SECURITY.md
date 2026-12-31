# Security

Sosia holds one person's life: what they did, what they said, who they worked with. A hole in it matters more than a hole in most programs, and we would much rather hear about it from you than read about it.

## Reporting a hole

Report it privately through GitHub: on this repository's **Security** tab, choose **Report a vulnerability**. Only the maintainers see it.

Please do not open a public issue, pull request or discussion for it, and do not put it in a commit.

Tell us what you found, how to make it happen, and what somebody could do with it. Use a made-up twin to show it; never send anybody's real data, including your own.

## What happens next

- We answer within a week, even if only to say we have it.
- We tell you what we decide and when a fix is out.
- Once a fix is released, we credit you in the release notes, unless you would rather we did not.

## What counts

Anything that lets someone read, change or leak a twin without its owner's yes, make Sosia claim something its owner never confirmed, or slip an update past its signature check. Also anything in this repository or its history that should not be public: a key, a private address, a real person's details.

Sosia runs on its owner's own computer and has no accounts and no server. A report that needs the attacker to already control that computer is still welcome, but is unlikely to be urgent.

## Other devices (Tailscale)

"On my other devices" is off by default. Settings asks before creating a separate userspace Tailscale node, which needs its own Tailscale sign-in. Its private state and control socket are separate from the computer's Tailscale connection; enrollment keys are excluded from backups, and stopping Sosia stops its owned daemon. Node enrollment requires the owner's local session key, and sign-in URLs are withheld from paired-device responses. The previous computer-address connection remains an explicit fallback with command confirmation.

In both modes, Sosia still listens only on `127.0.0.1` and puts `tailscale serve` (HTTPS on the owner's private tailnet) in front of it. It opens access only to devices on the same tailnet that pair with a short, single-use, expiring code; each paired device gets its own bearer key stored only as a SHA-256 hash in `devices.json` beside the twin (never in a backup) and can be revoked at once in Settings. Unknown Serve configuration is refused instead of being treated as an empty configuration.

What it does **not** open: Sosia never turns on Tailscale Funnel and always refuses any request carrying `Tailscale-Funnel-Request` (the public internet), whatever the settings say. A paired device can use the twin, but cannot pair, list or remove devices, or turn this off: that works on the computer Sosia runs on only, and a device's key counts on the tailnet address only. Sosia takes no address another program uses or Funnel opens, and changes nothing when Tailscale does not say what it already serves. Any wrong Host, wrong Origin (including non-HTTPS), rebound DNS name, or removed device key is refused.

## Supported versions

Only the newest release gets fixes. `sosia update` tells you when there is one.
