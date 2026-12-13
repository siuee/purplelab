# PURPLELAB

> **Status: in progress.** PURPLELAB is under active development. Features may change, and some areas are still being built and tested. Feedback and issues are welcome.

**A detection-engineering and purple-team learning lab that runs in one web page or as a locked-down desktop app, on synthetic data, with an optional read-only import of your own lab logs.**

You build a fictional adversary scenario from cards, a seeded simulator turns it into Sysmon-like telemetry, and you write detection rules with forms. Then you test those rules on labeled data, investigate the alerts in cases, check per-technique coverage and export an honest report. Guided Academy lessons walk you through each step.

Nothing in PURPLELAB executes anything. Cards are descriptions, not actions. There are no commands, no network requests and no changes to your computer. Simulated events are synthetic and labelled that way everywhere. If you import an exported lab log, every imported record is marked as imported, everywhere, including in reports.

![Scenario Studio](docs/screenshots/03-studio-after-run.png)

## Open it

- **In a browser:** open `dist/index.html` in a modern browser (Chrome or Edge is tested). There's nothing to install and no server. Your work is saved in this browser's local storage; use **Settings & backup** to export or import a JSON backup.
- **As a desktop app:** see [Desktop app](#desktop-app) below. Work is saved in a SQLite database on your computer, with one-click backups and restore.
- **Hosted copy:** the owner also has a private claude.ai artifact of the same page.

## What you can do

| Area | What it does |
|---|---|
| **Home** | A beginner journey checklist (ticked from real work), workspace summary, reset demo. |
| **Scenario Studio** | Drag cards onto a canvas, or use only the keyboard. Connect them, validate them (no loops, everything reachable, up to 10,000 events) and save revisions. There are six templates to start from. You also get undo/redo, zoom, fit and tidy layout. |
| **Run controls** | Run, pause, step and stop on a virtual clock at 5× to 200×. The same scenario and seed always give the same events. Background noise and telemetry dropout can be adjusted. |
| **Telemetry Explorer** | Filter by type, host, card or text, and save views. Each event shows its normalized fields with descriptions, provenance, virtual and ingest time, process lineage (with unobserved parents) and the raw record. Training labels can be shown on request and are never visible to rules. |
| **Detection Studio** | A visual rule builder with AND/OR/NOT groups and typed conditions. It uses three-valued logic, so missing data counts as unknown, never false. Saved versions can't be changed. A live preview shows matches as you edit. You can test on labeled training and held-out fixtures (TP/FP/FN/TN, precision, recall, F1, with N/A when a value can't be calculated) and compare versions. Rules export to a documented **Sigma subset** that is checked with pySigma. |
| **Alerts** | Each alert shows why it fired (condition by condition), the exact event, the rule version that was locked in when the run started, and a same-host timeline. You can set a disposition, add notes and add the alert to a case. |
| **SOC cases** | Group alerts into a case and record a hypothesis, benign alternatives and a recommendation. The **evidence graph** shows parents, children and unobserved parents, and selecting a process highlights its whole chain. A timeline lists the events in order. |
| **Coverage** | A matrix with one state per technique: detected, missed, inconclusive, rule tested, telemetry available, simulated or not tested. The states are worked out from your runs, alerts and recorded tests. It shows counts with their scope, with no single score. |
| **ATT&CK subset** | Five techniques with tactics, platforms and links, plus what in your workspace touches each one. |
| **Academy** | All 12 modules, including module 11 on importing authorized lab data safely. Each lesson has a concept text, a step diagram, optional narration (on-device voices only) with a transcript and speed control, tasks checked from your saved work, hints, a quiz with explanations, and saved progress. |
| **Reports** | Covers the whole workspace, one run or one case. You can preview it and export HTML or JSON. Every report carries a watermark that matches its data (synthetic, replayed fixtures, or imported data marked sensitive), replaces user names and removes command lines by default, and includes exact source records, rule versions, recorded tests, coverage counts and limitations. |
| **Lab and import** | The fictional lab topology and mode. Replay three bundled synthetic fixtures (CSV, Winlogbeat NDJSON, Event Viewer XML), or import your own exported Sysmon log read-only: strict size and depth limits, unsafe XML refused, duplicates and unsupported event types skipped and counted, a before-and-after redaction preview, and a three-part scope confirmation. Imported data is checked by your enabled rules once and shows up in Telemetry, Alerts, Detection Studio datasets and Reports with its provenance. |
| **Settings & backup** | Shows where your data is kept, export/import (checked first and applied all at once), reset and reduced motion. In the desktop app: database backups (newest 10 kept) and a validated restore. |

Six scenario templates are included: process tree basics, the beginner discovery model with benign lookalikes, file activity, DNS activity, registry observation and a multi-stage SOC exercise.

## Safety model

- **Nothing is ever executed.** Cards come from a fixed list and only accept typed settings: a label, a fictional host, an event count and a duration. Unknown card kinds and extra settings are rejected by the engine, not just hidden in the interface.
- **No network.** No libraries or fonts are loaded from outside, and nothing is fetched. The browser test suite checks that zero network requests are made. External ATT&CK links are plain links you choose to open.
- **No code evaluation.** Rules are typed condition trees, with no regex and no expressions. The engine source is checked for `eval`, `new Function`, `fetch` and similar calls.
- **Untrusted text stays text.** Imported or typed text is always shown as text. Reports escape every value and contain no scripts. The in-app preview runs in a sandboxed frame.
- **Ground truth can't reach rules.** Training labels are stored apart from events and are never passed to the evaluator.
- **Honest results.** "Unknown" is never counted as "clean". Metrics show N/A for zero denominators. Coverage shows counts instead of a score, and everything is watermarked as synthetic.
- **Import is all-or-nothing.** Backup import checks size, schema, card kinds, rule trees, event shapes and references before anything changes. Log import builds the whole dataset, validates the workspace and saves, or adds nothing.
- **Log import is read-only and minimal.** PURPLELAB only reads a file you pick; it never connects to a log source. XML with a DOCTYPE, entity declarations or processing instructions is refused. Only fields PURPLELAB uses are kept. Command lines are removed and user names masked by default. Your own files are always stored as "authorized import", never as synthetic, and need a scope confirmation.
- **Desktop app is locked down.** Sandboxed renderer with context isolation and no Node access, a strict hash-based CSP with no network, no localhost server, every non-app request cancelled, permissions and new windows denied, seven validated IPC calls and nothing that runs commands. Electron fuses turn off Node-mode, `NODE_OPTIONS` and the inspector in packaged builds.

## Desktop app

The desktop app in `apps/desktop` wraps the same page in Electron and stores your work in SQLite (via sql.js, no native modules).

```
npm install                     # in the repository root (Playwright, axe-core)
cd apps/desktop && npm install  # Electron, sql.js, electron-builder
npm start                       # build the page and open the app
npm run dist:linux              # AppImage and an unpacked folder in apps/desktop/release/
npm run dist:win                # Windows NSIS installer (run this on Windows)
npm run dist:winzip             # Windows portable zip (can be built on Linux)
```

Data lives in the app's user-data folder (`purplelab.sqlite` plus `backups/`). Nothing is synced or sent anywhere.

What was verified here: the Linux build was built, started and checked; the Windows zip was built but not run; the Windows installer could not be built in this container (see [docs/TESTLOG.md](docs/TESTLOG.md)). The GitHub Actions workflow in `.github/workflows/ci.yml` builds and tests the installer on Windows. Builds are not code-signed, so Windows SmartScreen and macOS Gatekeeper will warn.

## Build and test

```
npm install                                   # Playwright and axe-core, only needed for tests
python3 -m venv .venv && .venv/bin/pip install pysigma   # only needed for the Sigma check
node build.js                                 # inlines src/ and fixtures/ into dist/index.html
node --test tests/domain.test.js tests/m5.test.js tests/m7.test.js
node --test tests/sigma.test.js
node --test --test-concurrency=1 tests/e2e.test.js       # set CHROME=/path/to/chrome if needed
node --test tests/a11y.test.js
cd apps/desktop && npm run prepare-app && npm test       # desktop storage, IPC and CSP
xvfb-run -a node --test --test-concurrency=1 test/smoke.test.js   # real Electron; run as a normal user, not root
```

The latest run passed 88 of 88 tests:
- 45 unit tests, including 14 for the importer (unsafe XML, limits, CSV quoting, dedupe, redaction, provenance)
- 11 Sigma exports validated with pySigma
- 24 end-to-end tests in real Chrome, including fixture replay, an authorized import with scope confirmation, a keyboard-only journey and a check that no network requests are made
- An axe-core WCAG A/AA scan of every page: no violations
- 17 desktop tests: SQLite storage and backups, IPC validation, CSP, the real Electron app under its sandbox, and the packaged Linux build

See [docs/TESTLOG.md](docs/TESTLOG.md) for exactly what ran and the requirement-to-test table.

## Project layout

```
src/domain.js     engine: card registry, validator, seeded scheduler, rule evaluator, metrics,
                  cases/coverage/evidence graph, Sigma subset, templates, import checks and migrations
src/academy.js    lessons, task checks, quiz grading
src/report.js     report data, HTML and JSON
src/importer.js   bounded read-only log import: JSON, NDJSON, CSV, XML; normalization, dedupe, redaction
src/app.js        user interface (plain JavaScript, no framework)
src/style.css, src/index.template.html
fixtures/         three synthetic replay fixtures (same records in CSV, NDJSON and XML)
build.js          produces the single self-contained dist/index.html
apps/desktop/     Electron main process, preload, IPC, CSP, SQLite storage, tests, packaging config
tests/            unit, Sigma (pySigma), Playwright end-to-end and axe-core tests
tools/            fixture generator
docs/             DECISIONS.md, TESTLOG.md, screenshots/
.github/workflows CI for web, Linux desktop and the Windows installer
```

## Limitations

- **Simulated data is synthetic.** The records look like Sysmon events but are not real Windows events. Results say nothing about real-world detection.
- **Import is narrow.** Event IDs 1, 3, 11, 13 and 22 only; other types are skipped and counted. Only mapped fields are kept. Imported data has no technique ground truth, so it never changes coverage. `.evtx` must be exported to XML first. Tested on the bundled fixtures and edge cases, not on a range of real third-party exports.
- **Browser storage.** In the browser, data lives in one profile. Clearing site data deletes it, and large runs or imports can exceed the storage quota; the import is then rolled back and the header says so. The desktop app has no such limit. Run history keeps 5 simulation runs (plus any used by a case) and up to 5 imported datasets.
- **Desktop builds** are unsigned. The Windows installer was not built or run in this environment; the Linux build was. macOS was not attempted.
- **Tested environment.** The tests ran on desktop Chrome only. Firefox, Safari, touch input and screen readers were not tested.
- **ATT&CK data.** It's a hand-copied set of 5 techniques, not a pinned STIX release.
- **Sigma export** covers a documented subset only and is not full Sigma compliance.
- **Narration** depends on an on-device voice being available.

## Roadmap

| Milestone | Status |
|---|---|
| M0 Foundation, M1 Scenario Studio, M2 Telemetry, M3 Detection | Done |
| M4 SOC cases, evidence trace, coverage, Sigma subset | Done |
| M5 Academy | Done, all 12 modules |
| M6 Desktop: Electron shell, SQLite, backups, restore, accessibility pass | Done. Linux package built and verified; Windows zip built; Windows installer built by CI on Windows |
| M7 Read-only replay and authorized import, Lab and import page | Done |
| M8 Reports | Report export done; portfolio screenshots and walkthrough still to come |
| Managing real lab machines (start, snapshot, reset) | Not built on purpose: needs its own authorization design |
| Later: live isolated telemetry | Out of scope until it has its own threat model |

Design decisions and the defaults chosen along the way are in [docs/DECISIONS.md](docs/DECISIONS.md).
