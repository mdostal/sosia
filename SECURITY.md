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

"On my other devices" is off by default. Sosia runs no Tailscale of its own and never runs `tailscale` or `tailscaled`. The tailnet name comes from Vulcan's local-names front door, which Sosia opts into as `own-sign-in`: being let through by the front door is never enough. Every window request from the tailnet still needs a paired device's key; `/mcp` needs a neighbour's token and `/connect` an invitation code or a neighbour's token, as on this computer. While the owner's setting is off, every tailnet request is refused, and a yes given to the old node does not carry over.

Sosia still listens only on `127.0.0.1`. It takes a request at another Host only when the front door signed it for Sosia's own entry (`X-Local-Names-Proof`, HMAC-SHA256 with the key in the list folder's `.tailnet-proof`, which must be the user's own `0600` file; 60 seconds either way, compared in constant time). Without that proof, every `Tailscale-*` and `X-Local-Names-*` header, also written with `_`, is removed before a handler sees it, so no program on the computer can pose as a tailnet user. A paired device gets its key from a short, single-use, expiring code; the key is stored only as a SHA-256 hash in `devices.json` beside the twin (never in a backup) and can be revoked at once in Settings.

What it does **not** open: Sosia always refuses any request carrying `Tailscale-Funnel-Request` (the public internet), whatever the settings say. A paired device can use the twin, but cannot pair, list or remove devices, or turn this off: that works on the computer Sosia runs on only, and a device's key counts on the tailnet address only. Any wrong Host, wrong Origin (including non-HTTPS), rebound DNS name, missing or wrong proof, or removed device key is refused.

Earlier versions could start their own userspace Tailscale node. Such a node passes every port it does not serve on to `127.0.0.1`, so whoever the tailnet's rules let reach it also reached other programs listening only on the computer. That node is gone; see [moving from Sosia's own node](docs/install.md#moving-from-sosias-own-tailnet-node).

## Supported versions

Only the newest release gets fixes. `sosia update` tells you when there is one.
