# Per-domain TLS bypass for web_fetch

[中文](README.md) | English

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)

## Features

Skip TLS certificate verification for `web_fetch` on the domains you list:
normally `web_fetch` verifies certificates for every HTTPS request; this
plugin makes the check skippable — but only inside the Harness host process.
It is typically used with reverse proxies — for example, when reaching sites
through a self-hosted TLS-intercepting proxy or an intranet tunneling tool.

## ⚠️ Security notice

**Use this plugin only in situations you have confirmed to be safe.** Skipping
certificate verification removes protection against man-in-the-middle
interception **for the listed domains only** — for example, when traffic is
forwarded through a reverse proxy, an intranet-tunneling tool, or another
trusted middle layer that you deploy and control yourself. Do not enable it on
untrusted networks, and do not add domains you do not control to the list.

If a certificate error comes from a corporate TLS-intercepting proxy, prefer
installing that proxy's CA certificate via `NODE_EXTRA_CA_CERTS`; this plugin
is the fallback for cases where that is not workable.

## Installation

```sh
dsh plugin add github:Alneys/dsh-web-fetch-tls-bypass
```

## What it does

![web_fetch before and after enabling the plugin: certificate verification fails before, succeeds after](compare.png)

- Wraps `tls.connect` (the single function undici calls for every HTTPS
  connection, direct or proxy-tunneled) for the lifetime of the plugin.
- Connections whose target hostname matches a configured domain — the domain
  itself or any subdomain of it, `NO_PROXY`-style — get
  `rejectUnauthorized: false` injected, so certificate errors no longer fail
  the request.
- Every other connection, including all other hosts any request touches,
  keeps full certificate validation.
- Unloading the plugin restores the original function. `domains` is a volatile
  setting: domains added or removed on the detail-page whitelist card apply
  immediately, without recomposing or restarting the plugin.

## Configuration

Edit the whitelist on the bundle's Plugin Manager detail page: type a domain
into the Domain whitelist card's input box and press Enter (or click Add);
click the × on an entry to remove it. Every change saves and applies
immediately, with no restart.

You can also edit the `domains` list in the bundle's `cordis.patch.yml`
(Plugin Manager → the bundle → its patch row `dsh-web-fetch-tls-bypass`):

```yaml
config:
  domains:
    - github.com
    - githubusercontent.com
    - githubassets.com
    - github.io
    - huggingface.co
    - hf.co
    - docker.com
    - docker.io
```

The eight domains above are also the defaults used when the `domains` key is
absent. Entries are case-insensitive; a leading `*.` or `.` is accepted and
ignored. Each entry matches the domain itself plus every subdomain under it.

## How it works

`dsh-web-fetch-http` fetches through undici's global dispatcher; undici's
connector (`lib/core/connect.js`) resolves `node:tls` with `require` and calls
`tls.connect({...})` at call time — for direct connections and for
`ProxyAgent`-tunneled ones alike. Patching that one property intercepts both
paths without touching the dispatcher, the proxy policy, or the web seam. The
patch records the `tls.connect` that was in place before this activation, so
with last-in-first-out disposal, stacked activations unwind one link at a time
and always restore the right chain; a bookkeeping failure can never break a
connection.

## License

[MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)
