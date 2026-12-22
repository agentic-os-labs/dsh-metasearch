# dsh-metasearch

[![npm version](https://img.shields.io/npm/v/dsh-metasearch.svg)](https://www.npmjs.com/package/dsh-metasearch)
[![CI](https://github.com/agentic-os-labs/dsh-metasearch/actions/workflows/ci.yml/badge.svg)](https://github.com/agentic-os-labs/dsh-metasearch/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

This bundle adds a DSH-managed metasearch process as the native `web_search` provider, plus a **Settings → Metasearch** page for provider API keys and search configuration. It needs no Docker or Python, and no paid search API key is required. The DSH-facing provider is backend-agnostic; the bundled backend is a RustXNG fork. On activation DSH downloads a pinned standalone RustXNG release for the current platform, verifies its SHA-256 checksum, renders the runtime provider overlay, starts it on loopback, waits for `/healthz`, and registers the `dsh-metasearch` search provider. Disabling the bundle kills the process and removes the provider.

## Install

In DeepSeek Harness choose **Plugins → Add plugin** and enter `dsh-metasearch` (optionally with a version, for example `dsh-metasearch@0.3.1`). For a local checkout, run `pnpm install && pnpm build` first, then install the directory. On first activation DSH downloads the pinned RustXNG fork binary; a new session then uses it for `web_search`.

If a version was published very recently, enter the exact version (`dsh-metasearch@0.3.1`) so pnpm does not skip that version during its 24-hour freshness window.

npm: <https://www.npmjs.com/package/dsh-metasearch> · Source: <https://github.com/agentic-os-labs/dsh-metasearch>.

Plugin metadata is localized for English, Chinese, German, Spanish, French, Japanese, Portuguese and Russian.

## Requirements

- DeepSeek Harness 0.2.2-rc.1 or newer, below 0.4.0 (`engines.dsh` is `>=0.2.2-rc.1 <0.4.0-0`). The required settings and credentials API surfaces were checked against 0.2.2-rc.1; the release was verified live on 0.3.0-rc.4.
- Network access on first activation (the pinned binary is downloaded into the DSH cache).
- Supported platforms: Windows x64, macOS x64/arm64, Linux x64/arm64.

## How it works

- The bundle pins RustXNG `1.3.0-fork.1`. It downloads the matching standalone binary and `.sha256` sidecar from the fork's GitHub release, verifies the binary before execution, and caches both under the DSH `cache` category at `$DSH_HOME/cache/dsh-metasearch/rustxng/1.3.0-fork.1/` (default `~/.dsh/cache/...`). Later activations reuse the verified cache and need no network for the binary. The plugin directory is never written to, so read-only installs work; the cache follows a custom `DSH_HOME`.
- The process runs as `rustxng --bind 127.0.0.1 --port <port> --profile <profile> --config <generated-settings.toml>`. The plugin renders that overlay from its bundled fallback profile and the current settings; it has the same shape whether the user changed nothing or reordered, disabled, or reweighted providers. The overlay lives in a private temporary directory under the operating system's temp directory, removed when the process stops.
- By default the plugin uses its bundled fallback profile as the base for the generated overlay. That profile is keyless-first and requires no search API key. `clean` serves only local indexes; `full` adds more providers and may require provider permissions or keys. Provider keys are optional upgrades; the plugin resolves them from DSH credentials and passes them to the child process.
- The runtime is a single binary: no Python, virtual environment, package manager, Python dependencies, Docker, or WSL. The bundle does not ship the binary; it downloads the pinned release.
- `node_modules/` is excluded from Git and package distribution. Runtime downloads go to the DSH cache directory, not the package directory.

## Backend

`MetasearchProvider` in `src/provider.ts` implements DSH's `WebSearchProvider` contract and owns only the provider identity, availability, timeout, cancellation, lifecycle, and error normalization. The actual search is delegated to a `SearchBackend` from `src/backend.ts`, which returns DSH's normalized `WebSearchResult`.

The bundled backend is `RustxngBackend` in `src/backends/rustxng/`. It manages the pinned binary and process, calls the local RustXNG HTTP API, maps its JSON results, and turns transport failures into `WebError`s. To use another search service later, implement `SearchBackend` and change the backend construction in `src/index.ts`; the DSH registration and timeout/cancellation behavior stay unchanged.

Search settings are backend-neutral. `src/settings.ts` owns the generic provider catalogue, settings validation, credential resolution, and the shared Config schema; `src/backends/rustxng/settings.ts` is the RustXNG adapter that supplies the provider catalogue and renders the TOML overlay. A different backend replaces that adapter and the process wiring, while keeping the same settings model and Settings page.

## Use and recover

Start a new session and ask the agent to use `web_search` for current information and citations. DSH waits for `/healthz` before offering the provider.

If the process exits unexpectedly, its provider becomes unavailable. Toggle the **Metasearch** bundle off and on to restart it. Disabling the bundle unregisters the provider, aborts active searches, waits for downloads and operations to settle, then terminates the process and waits for process cleanup.

If download, verification, or startup fails, DSH logs the error and leaves the provider unavailable. Fix the reported cause, then toggle the bundle off and on to retry. A checksum mismatch prevents the downloaded binary from running.

## Settings

Open **Settings → Metasearch** to manage:

- **Search**: language, safe-search level, results per search, and the request timeout.
- **Providers**: enable or disable a provider, move it up or down in the execution order, and adjust its weight and timeout in seconds.
- **API keys**: set, replace, or remove the DSH credential references the enabled providers use. Keys are stored by DSH credentials, never inside the plugin configuration, and only their configured/not-configured state is shown after saving.

Saving search or provider settings renders a new runtime overlay and restarts the search process automatically. Setting or removing a provider key does the same for the process environment. The process briefly goes unavailable during the restart; its provider registration comes back when the new process is healthy.

The default provider order is the bundled fallback profile's keyless-first order. A custom `configPath` bypasses the generated overlay, so edits to provider order, weights, timeouts, and disabled state do not apply while it is set; language, safe-search, result count, and request timeout still apply to requests.

## Configuration and limits

| Field | Default | Meaning |
|---|---|---|
| `port` | `18080` | Loopback port for the DSH-managed process |
| `startupTimeoutMs` | `60000` | Maximum wait for `/healthz` during activation, up to `2147483647` |
| `requestTimeoutMs` | `20000` | Maximum time for one search request, up to `2147483647` |
| `maxResults` | `10` | Maximum sources returned per search |
| `maxSnippetChars` | `800` | Maximum characters in one source snippet |
| `maxResponseBytes` | `5000000` | Maximum bytes read from one search response |
| `language` | `en` | Language passed to the search request |
| `safeSearch` | `1` | Safe-search level: `0`, `1`, or `2` |
| `profile` | `standard` | `standard`, `clean`, or `full` |
| `binaryPath` | none | Absolute path to a locally built RustXNG executable; skips the download |
| `configPath` | none | Absolute path to a custom TOML overlay passed as `--config`; when set, the generated fallback overlay is not used |
| `providers` | RustXNG provider catalogue | Search setting list managed by the Settings page: provider id, enabled, weight, timeout in seconds, label, and credential reference |

Queries go from the local process to its enabled upstream providers. Those providers can rate-limit, return errors, or change results. Partial engine failures do not appear in a successful search result; when no sources come back, the search returns a generic engine-unavailable notice without engine or backend names. The `standard` profile requires no API key; `full` can include providers with separate terms or credentials. The Settings page uses the generic provider list from the active backend adapter, not RustXNG-specific fields in the UI.

Provider keys are resolved from DSH credentials under the references the provider catalogue declares: `EXA_API_KEY`, `TAVILY_API_KEY`, `PARALLEL_API_KEY`, `FIRECRAWL_API_KEY`, `ANYSEARCH_API_KEY` and `YDC_API_KEY` for the RustXNG adapter. The Settings page writes those references through DSH credentials. When the credentials service is not mounted, the plugin reads the same names from its own process environment. Values are passed only to the search child process environment and are never written into configuration or search results.

This bundle changes only the native search provider. The existing HTTP fetch provider and Browser MCP remain separate.

## Development

The plugin is written in TypeScript under `src/` and compiled to `lib/` with `tsc`. DSH loads the compiled `lib/index.js`, so build before installing a local checkout:

```powershell
pnpm install
pnpm build
pnpm test
```

`pnpm test` compiles the tests to `.test-build/` and runs them with Node's test runner. The suite includes host settings/profile tests, a live restart test, and React-rendered client page tests (create, edit, save, discard, and credential actions). `pnpm typecheck` performs a type-only check. `@deepseek-ai/dsh-web` and `@deepseek-ai/dsh-subprocess` are development dependencies for types; `@deepseek-ai/dsh-web` is also the runtime peer.

## Releasing

GitHub Actions publishes the package when a GitHub release is published. Bump `version` in `package.json`, push a matching `vX.Y.Z` tag and create the release; the `Publish` workflow verifies that the tag matches `package.json`, runs typecheck, tests and the build, then runs `npm publish` through npm trusted publishing (OIDC), so no npm token is stored in the repository. Prerelease versions go to the `next` dist-tag. To retry a release manually:

```powershell
gh workflow run publish.yml -f tag=v0.3.1
```

The npm package's trusted publisher must name this repository and the `publish.yml` workflow, with direct publishing allowed.

## License

The plugin is MIT licensed. RustXNG is downloaded at runtime under its own AGPL-3.0 license; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
