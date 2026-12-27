# dsh-opencode-go-limits

A small native [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) plugin for monitoring **OpenCode Go** subscription limits. It adds a compact indicator under the composer and a details panel painted with DSH's own design tokens, so it sits alongside the built-in readouts instead of looking like a separate dashboard. It does not change model routing, provider setup or chat history.

Русская документация: [README.ru.md](README.ru.md).

## Features

- **A native-looking composer indicator:** transparent, borderless and typographically identical to DSH's built-in activity and usage readouts. It shows `Go · 5h 2% · wk 8% · mo 0%` (localized in Russian as `Go · 5ч 2% · нед. 8% · мес. 0%`); each percentage is the used share of that window.
- **Click for details:** a panel using DSH's menu surface, blur, elevation, heading rule and compact progress bars. Each window shows used percent, remaining share, a bar, reset countdown and exact reset time in local time.
- **Automatic and manual refresh:** once a minute while the tab is visible, and immediately on return to a tab when the interval has elapsed. The header button forces a refresh.
- **Clear states:** loading, missing key, rejected key, timeout, OpenCode error and unexpected response shape. After a transient failure following a successful load, the last values remain visible with a stale notice in the panel and a neutral `stale` marker in the indicator.
- **Accessible controls:** focus moves into the panel on open, `Tab` stays inside it, `Escape` closes it and returns focus to the indicator. Buttons have labels and progress bars expose `progressbar` semantics.
- **Russian and English UI**, light and dark DSH themes.

## Requirements

- DeepSeek Harness `0.4.x` (built and verified on `0.4.0-rc.1`; the manifest declares `engines.dsh: ^0.4.0-rc.1`).
- An OpenCode Go API key in the DSH credential store. The plugin looks up `OPENCODE_API_KEY` first, then `OPENCODE_GO_API_KEY`. If OpenCode Go is already configured in DSH, the key is normally already stored; otherwise add it in DSH model settings.

## Installation

From the DSH interface:

1. Open **Plugins → Add plugin**.
2. Enter `dsh-opencode-go-limits` and install it.
3. Make sure it is enabled on the **Plugins** page.

From the command line (use your active profile, for example `desktop`):

```sh
dsh plugin --profile desktop add dsh-opencode-go-limits
```

Refresh the DSH page if the indicator does not appear immediately. Disabling or removing the plugin removes both the indicator and its API route.

## Where to look

Open any chat: the indicator appears in the row below the composer card, after the built-in readouts. Click it to open the limits panel; `Escape`, clicking the indicator again, or clicking outside closes it.

## Configuration

Every option has a working default. To override values, add `config` to the plugin row in your profile's `cordis.patch.yml`:

```yaml
- id: opencode-go-limits
  name: dsh-opencode-go-limits
  config:
    apiKeyRef: OPENCODE_API_KEY   # one name or an array of credential names
    quotaTtlSeconds: 30           # Host cache, 5..300 seconds
    requestTimeoutMs: 10000       # upstream timeout, 2000..30000 ms
```

When `apiKeyRef` is omitted, `OPENCODE_API_KEY` and `OPENCODE_GO_API_KEY` are tried in that order. Set it to your own credential name if your key is stored under a different reference.

## How it works

- The Host half registers an authenticated `GET /opencode-go-limits/api/usage` route and reads the API key from DSH's `credentials` service for each upstream request. The browser receives only a sanitized usage snapshot; the key never appears in a response, URL, session log or plugin config.
- The route uses the WebServer's default `auth: 'required'` admission, so it is reachable only through DSH's authenticated, same-origin browser session.
- Upstream requests go only to `https://opencode.ai`: `GET /inference/go/v1/usage` first, with `GET /zen/go/v1/usage` as a fallback when the first returns 404/405 or an unrecognized shape. Redirects are refused so the bearer token cannot be forwarded elsewhere.
- Responses are cached in Host memory (30 seconds by default) and shared across tabs. A manual refresh bypasses the cache at most once every 2.5 seconds.

## Limitations

- Tracks one active key/account; there is no multi-key pool or automatic account switching.
- Displays the percentages returned by OpenCode. It does not convert them to dollars or know the subscription plan.
- API latency and the 30-second cache mean values can lag real usage by a few seconds.
- Nothing is persisted to disk: after a DSH restart the first request fetches fresh data.

## Development

```sh
node --check index.js
node --check client.js
node --test test/host.test.mjs
npm pack --dry-run
```

There are no dependencies or build step. The Host half is plain ESM; the browser half borrows React from the Host module table and registers through DSH's public slot and locale APIs.

## License

[MIT](LICENSE). Not affiliated with DeepSeek or OpenCode.
