# PURPLELAB: browser MVP (M0 to M4)

A detection-engineering learning workbench that runs entirely in one web page with synthetic data. Build a fictional scenario from cards, run a seeded simulator that emits Sysmon-like records, build rules visually with three-valued logic, test them on labeled data, triage alerts into cases with a process evidence graph, review per-technique coverage, and export rules as a documented Sigma subset.

Nothing in this app runs commands, touches the host, or makes network requests. Every event is synthetic and labelled as such.

## Use it

Open `dist/index.html` in a browser. That's it: no install, no server.

## Build and test

```
npm install            # only needed for the browser tests (Playwright)
node build.js          # inlines src/ into dist/index.html
node --test tests/domain.test.js
node --test tests/sigma.test.js                      # needs: python3 -m venv .venv && .venv/bin/pip install pysigma
node --test --test-concurrency=1 tests/e2e.test.js   # needs Chrome; set CHROME=/path/to/chrome
```

## Layout

- `src/domain.js`: engine (card registry, validator, seeded scheduler, rule AST evaluator, metrics, import checks). Pure, shared with tests.
- `src/app.js`, `src/style.css`, `src/index.template.html`: UI.
- `docs/DECISIONS.md`: design decisions. `docs/TESTLOG.md`: what was actually run, with a requirement-to-test table.
- `docs/screenshots/`: screenshots from the test run.

## Status

Built: shell, Scenario Studio (drag and drop plus keyboard), run controls (run, pause, step, stop), Telemetry Explorer, Detection Studio (rule builder, versions, tests, comparison, Sigma-subset export), Alerts, SOC cases (evidence graph, trace, timeline), Coverage matrix, ATT&CK subset, Settings with backup and import.

Not built yet: Lab manager, Academy, reports, replay import, desktop packaging.
