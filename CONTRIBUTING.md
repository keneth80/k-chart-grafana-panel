# Contributing to KChart Panel

Search [existing issues](https://github.com/keneth80/k-chart-grafana-panel/issues)
before opening a [bug report or feature request](https://github.com/keneth80/k-chart-grafana-panel/issues/new/choose).
Use the [security policy](SECURITY.md) for suspected vulnerabilities. Redact
credentials, private URLs, and sensitive data from issues and pull requests.

## Local development

Use Node.js 22.13 or later (CI uses the latest 22.x), npm, and Docker with Compose
for local Grafana. The panel supports Grafana 12.3 and newer.

From the repository root:

```bash
npm ci
npm run dev
```

Leave the build watcher running and start Grafana in a second terminal:

```bash
npm run server
```

Open [Grafana at localhost:3000](http://localhost:3000) and use the provisioned
KChart Panel dashboard or add **KChart Panel** to a dashboard. The development
container loads the local plugin without a signature. If port 3000 is in use,
start the server with `GRAFANA_PORT=3010 npm run server`.

Read [AGENTS.md](AGENTS.md) and the
[Grafana plugin instructions](.config/AGENTS/instructions.md) before changing
the plugin. Keep scaffolded files under `.config/` unchanged, and preserve
compatibility with Grafana 12.3.

## Verification

Run the standard checks before opening a pull request:

```bash
npm run typecheck
npm run lint
npm run test:ci
npm run build
```

With the local Grafana container running, install Chromium and run the browser
tests:

```bash
npm exec playwright install chromium
npm run e2e
```

If Grafana is running on a different port, set `GRAFANA_URL` to its base URL
when running `npm run e2e`. Report any checks you could not run in the pull
request.

## Pull requests and commits

Keep changes focused. Describe what changed and why, link any related issue,
and note how you verified the change. Add regression coverage for behavior
changes and include sanitized screenshots when they help explain a UI change.

Write commit subjects in English and use the repository's Conventional Commits
style: `feat:`, `fix:`, `test:`, `docs:`, or `chore:`. For example:
`fix: preserve legend visibility during refreshes`.
