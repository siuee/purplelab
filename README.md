# PURPLELAB

**A detection-engineering and purple-team learning lab that runs entirely in one web page, on synthetic data.**

You build a fictional adversary scenario from cards, a seeded simulator turns it into Sysmon-like telemetry, and you write detection rules with forms. Then you test those rules on labeled data, investigate the alerts in cases, check per-technique coverage and export an honest report. Guided Academy lessons walk you through each step.

Nothing in PURPLELAB executes anything. Cards are descriptions, not actions. There are no commands, no network requests and no changes to your computer. Every event is synthetic and labelled that way everywhere, including in exports.

![Scenario Studio](docs/screenshots/03-studio-after-run.png)

## Open it

- **Just use it:** open `dist/index.html` in a modern browser (Chrome or Edge is tested). There's nothing to install and no server.
- **Hosted copy:** the owner also has a private claude.ai artifact of the same file.
- Your work is saved in this browser's local storage. Use **Settings & backup** to export a JSON backup or import one.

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
| **Academy** | Lessons 1–10 plus a capstone. Each lesson has a concept text, a step diagram, optional narration (on-device voices only) with a transcript and speed control, tasks checked from your saved work, hints, a quiz with explanations, and saved progress. |
| **Reports** | Covers the whole workspace, one run or one case. You can preview it and export HTML or JSON. Every report has a synthetic-data watermark, can replace user and host names, and includes exact source records, rule versions, recorded tests, coverage counts and limitations. |
| **Settings & backup** | Shows where your data is kept, export/import (checked first and applied all at once), reset and reduced motion. |

Six scenario templates are included: process tree basics, the beginner discovery model with benign lookalikes, file activity, DNS activity, registry observation and a multi-stage SOC exercise.

## Safety model

- **Nothing is ever executed.** Cards come from a fixed list and only accept typed settings: a label, a fictional host, an event count and a duration. Unknown card kinds and extra settings are rejected by the engine, not just hidden in the interface.
- **No network.** No libraries or fonts are loaded from outside, and nothing is fetched. The browser test suite checks that zero network requests are made. External ATT&CK links are plain links you choose to open.
- **No code evaluation.** Rules are typed condition trees, with no regex and no expressions. The engine source is checked for `eval`, `new Function`, `fetch` and similar calls.
- **Untrusted text stays text.** Imported or typed text is always shown as text. Reports escape every value and contain no scripts. The in-app preview runs in a sandboxed frame.
- **Ground truth can't reach rules.** Training labels are stored apart from events and are never passed to the evaluator.
- **Honest results.** "Unknown" is never counted as "clean". Metrics show N/A for zero denominators. Coverage shows counts instead of a score, and everything is watermarked as synthetic.
- **Import is all-or-nothing.** Import checks size, schema, card kinds, rule trees, event shapes and references before anything changes.

## Build and test

```
npm install                                   # Playwright, only needed for browser tests
python3 -m venv .venv && .venv/bin/pip install pysigma   # only needed for the Sigma check
node build.js                                 # inlines src/ into dist/index.html
node --test tests/domain.test.js tests/m5.test.js
node --test tests/sigma.test.js
node --test --test-concurrency=1 tests/e2e.test.js       # set CHROME=/path/to/chrome if needed
```

The latest run passed 53 of 53 tests:
- 31 unit tests
- 10 Sigma exports validated with pySigma
- 21 end-to-end tests in real Chrome, including a keyboard-only journey and a check that no network requests are made

See [docs/TESTLOG.md](docs/TESTLOG.md) for exactly what ran and the requirement-to-test table.

## Project layout

```
src/domain.js     engine: card registry, validator, seeded scheduler, rule evaluator, metrics,
                  cases/coverage/evidence graph, Sigma subset, templates, import checks and migrations
src/academy.js    lessons, task checks, quiz grading
src/report.js     report data, HTML and JSON
src/app.js        user interface (plain JavaScript, no framework)
src/style.css, src/index.template.html
build.js          produces the single self-contained dist/index.html
tests/            unit, Sigma (pySigma) and Playwright end-to-end tests
docs/             DECISIONS.md, TESTLOG.md, screenshots/
```

## Limitations

- **Synthetic only.** The records look like Sysmon events but are not real Windows events. Results say nothing about real-world detection.
- **Browser storage.** Data lives in one browser profile. Clearing site data deletes it, and very large runs can exceed the storage quota; the header says when a save fails. Run history keeps 5 runs, plus any runs used by a case.
- **Tested environment.** The tests ran on desktop Chrome only. Firefox, Safari, touch input and screen readers were not tested.
- **ATT&CK data.** It's a hand-copied set of 5 techniques, not a pinned STIX release.
- **Sigma export** covers a documented subset only and is not full Sigma compliance.
- **Narration** depends on an on-device voice being available.

## Roadmap

| Milestone | Status |
|---|---|
| M0 Foundation, M1 Scenario Studio, M2 Telemetry, M3 Detection | Done |
| M4 SOC cases, evidence trace, coverage, Sigma subset | Done |
| M5 Academy | Done (module 11 waits for M7) |
| M8 Reports | Report export done; portfolio screenshots and walkthrough still to come |
| M6 Desktop packaging (SQLite, Windows installer) | Not started: needs a Windows build environment |
| M7 Optional read-only import of authorized lab Sysmon exports, plus Lab manager | Not started |
| Later: live isolated telemetry | Out of scope until it has its own threat model |

Design decisions and the defaults chosen along the way are in [docs/DECISIONS.md](docs/DECISIONS.md).
