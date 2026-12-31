# dsh-opencode-go-limits

**OpenCode Go limits for DeepSeek Harness (DSH).** A small, native plugin that shows how much of your OpenCode Go subscription has been used in the rolling 5-hour, weekly and monthly windows, right in the DSH composer.

[npm](https://www.npmjs.com/package/dsh-opencode-go-limits) · [GitHub](https://github.com/VladimirDemenchuk/dsh-opencode-go-limits) · [Русская документация](https://github.com/VladimirDemenchuk/dsh-opencode-go-limits/blob/main/docs/README.ru.md)

## What is dsh-opencode-go-limits?

`dsh-opencode-go-limits` is a free, open-source DeepSeek Harness plugin for developers who use OpenCode Go models through DSH and want to keep an eye on their subscription limits without leaving the app or opening a separate dashboard.

It adds a compact usage indicator under the chat composer and a click-to-open details panel. Both use the same fonts, spacing, colours and surface treatment as DSH's built-in readouts, so the plugin looks and feels like part of the application. Once installed, there is nothing to run and no model calls, prompts or tools are added.

If you are searching for an **OpenCode Go usage monitor**, **OpenCode Go quota widget**, **OpenCode Go limit tracker** or a **DeepSeek Harness plugin for 5-hour, weekly and monthly limits**, this package is for you.

## At a glance

| | |
|---|---|
| **Package** | `dsh-opencode-go-limits` on npm |
| **Works in** | DeepSeek Harness `0.4.x` — built and verified on `0.4.0-rc.1` |
| **Shows** | Used share of the 5-hour (rolling), weekly and monthly OpenCode Go limits |
| **Where** | A compact indicator below the composer, plus a detailed panel opened by clicking it |
| **Data source** | The OpenCode Go usage API, called by the plugin's Host half |
| **Credentials** | Read from the DSH credential store on the Host; never exposed to the browser |
| **Refresh** | Automatic every minute while visible, plus a manual refresh button |
| **Interface** | Russian and English; light and dark DSH themes; keyboard accessible |
| **License** | MIT |

## Features

- **OpenCode Go limits at a glance.** The composer indicator shows all three windows in one quiet line, for example `Go · 5h 2% · wk 8% · mo 0%` (in Russian: `Go · 5ч 2% · нед. 8% · мес. 0%`). Each value is the percentage of that window already used.
- **Styled like native DSH.** The indicator matches DSH's built-in activity and usage pills: transparent, borderless, same text colour, spacing and hover state. The panel reuses the native menu surface, elevation, heading rule and compact progress bars instead of introducing a separate design language.
- **A detailed quota panel.** For every window you see used percent, remaining share, a progress bar, reset countdown and the exact reset time in your local timezone. A status label in the header summarises the account as OK, close to the limit, exhausted, stale or without data.
- **Automatic and manual refresh.** The browser checks once a minute while visible and at the next reported reset, whichever comes first. It catches up when you return. You can also refresh from the panel header.
- **Useful failure states.** The panel distinguishes an invalid key (401) from a key without Go access (403). During a temporary outage the last known values for the same key stay visible with a stale warning.
- **Keyboard and screen-reader friendly.** Focus moves into the panel when it opens, `Tab` stays inside it, and `Escape` closes it and returns focus to the trigger. Buttons and progress bars carry accessible labels.
- **No build step or runtime dependencies.** The Host uses plain ES modules. The browser uses React from DSH and the public slot, locale and WebServer APIs.

## Requirements

- **DeepSeek Harness `0.4.x`**, tested on `0.4.0-rc.1`. The manifest declares `engines.dsh: ^0.4.0-rc.1`.
- **An OpenCode Go API key in the DSH credential store.** The plugin looks for `OPENCODE_API_KEY` first, then `OPENCODE_GO_API_KEY`. If you already use OpenCode Go in DSH, the key is normally already saved; otherwise add it in the DSH model settings.

## Install

### From the DSH interface

1. Open **Plugins → Add plugin** in DeepSeek Harness.
2. Enter `dsh-opencode-go-limits` and install it.
3. Make sure the plugin is enabled on the **Plugins** page.

### From the command line

Use your active DSH profile (the desktop profile is `desktop`):

```sh
dsh plugin --profile desktop add dsh-opencode-go-limits
```

If the indicator does not appear immediately, refresh the DSH page. Disabling or removing the plugin removes both the indicator and its authenticated API route.

## Where to find it

Open any chat in DSH. The indicator sits in the row below the composer card, after the built-in readouts. Click it to open the limits panel. Press `Escape`, click the indicator again or click outside the panel to close it.

The plugin does not add a separate sidebar page or replace any built-in control.

## Configuration

Every option has a working default. To override a value, add `config` to the plugin row in your profile's `cordis.patch.yml`:

```yaml
- id: opencode-go-limits
  name: dsh-opencode-go-limits
  config:
    apiKeyRef: OPENCODE_API_KEY   # one credential name or an array of names
    quotaTtlSeconds: 30           # Host-side cache, 5..300 seconds
    requestTimeoutMs: 10000       # total timeout including fallback, 2000..30000 ms
```

Omit `apiKeyRef` to check `OPENCODE_API_KEY` and then `OPENCODE_GO_API_KEY`. The plugin uses the first non-empty entry. It stops if OpenCode rejects that key. To select a specific entry, set `apiKeyRef` to its **name**. Never paste an API key here.

## Privacy and security

- The API key is read on the Host through DSH's `credentials` service for each upstream request. It never enters the browser, a response body, a URL, a session log or plugin configuration.
- The browser calls only the plugin's own same-origin route, `GET /opencode-go-limits/api/usage`. That route uses the WebServer's default `auth: 'required'` admission, so it is available only inside an authenticated DSH browser session.
- The Host makes HTTPS requests only to `https://opencode.ai`: `GET /inference/go/v1/usage` first, with `GET /zen/go/v1/usage` as a fallback if the first route returns 404/405 or an unrecognized shape. Redirects are refused so the bearer token cannot be forwarded elsewhere.
- Tabs share an in-memory cache for the active credential (30 seconds by default). The Host compares the credential name and an in-memory fingerprint on every read. Changing or removing the key discards its cache. A reported reset ends the cache period early. Manual refresh can bypass the cache once every 2.5 seconds.
- No analytics, telemetry or remote configuration is sent to the plugin author. The only network calls are the OpenCode usage requests described above.

## How it works

The plugin has two halves:

1. **Host half (`index.js`).** Resolves the OpenCode Go credential, calls the OpenCode usage endpoint, normalizes the three limit windows, serves a sanitized JSON snapshot from an authenticated route and caches successful responses.
2. **Browser half (`client.js`).** Registers one entry in the `conversation.composer.dock` slot, loads the snapshot from the Host route, renders the compact indicator and optionally portals a details dialog with reset countdowns.

The Host never logs the key, and the browser never computes or caches credentials. The snapshot contains only percentages, reset timestamps, status strings and the name of the credential reference in use.

## FAQ

**Is this an OpenCode Go model provider or gateway?**  
No. It does not add models, proxy requests or change your provider route. It only monitors the limits of the OpenCode Go key you already use in DSH.

**Does it show remaining money, token counts or request counts?**  
No. OpenCode's usage API returns percentages for the three windows, and the plugin displays those percentages plus remaining share and reset times. It does not convert them to dollars or request counts.

**Which OpenCode Go plans does it support?**  
The plugin reads the percentages returned for your API key and does not depend on a plan setting. It works with any OpenCode Go key or plan that can call the same usage endpoint, including Go, Go Plus and member keys on Go Teams.

**Can I monitor several accounts or keys?**  
Not in this version. It monitors the one key resolved through `apiKeyRef` (or the default lookup order). Key pools and automatic account switching are intentionally out of scope.

**Why does the panel say the data is stale?**  
OpenCode could not be reached during a refresh, so the last successful snapshot is kept and marked stale. The panel shows the age of the data and the reason; use the refresh button or wait for the next automatic poll.

**Why is the indicator missing or showing “limits unavailable”?**  
Check that the plugin is enabled and that the Host can reach `opencode.ai`. If the key is missing, add it in DSH model settings or set `apiKeyRef` to the stored credential name. The panel's error message names the exact problem for missing, rejected and timed-out credentials.

**Does it add model calls or token overhead?**  
No. It adds no prompt sections, tools or model requests. The only outgoing traffic is the usage GET request.

## Development

Use Node.js 24 or newer for development.

```sh
npm ci
npm run check
npm pack --dry-run
```

The checks cover the shipped DSH patch, credential changes, endpoint fallback, caching, reset times and network failures. The client tests mount the actual React component in a simulated DOM and exercise both languages, keyboard focus, polling and recovery. All tests use simulated responses and require no account or API key.

## Keywords

DeepSeek Harness plugin · DSH plugin · OpenCode Go limits · OpenCode Go quota · OpenCode Go usage monitor · OpenCode Go limit tracker · OpenCode Go subscription limits · 5-hour weekly monthly quota · OpenCode Go usage widget · DeepSeek Harness OpenCode Go · DSH composer indicator · DSH quota panel · subscription usage indicator

## License

[MIT](LICENSE). Not affiliated with DeepSeek or OpenCode.
