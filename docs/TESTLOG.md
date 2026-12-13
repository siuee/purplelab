# PURPLELAB test log

Latest run: 13 December 2026 (M6 + M7 build), in a Linux cloud container.

- Web: Node v22.23.5, Playwright 1.63.0, Google Chrome for Testing 158 (headless) against the built `dist/index.html` opened from `file://`; pySigma 2.4.0 in a local virtualenv; axe-core 4.11.0.
- Desktop: Electron 45.7.0, sql.js 1.17.0, electron-builder 26.18.0, Xvfb. The desktop smoke test ran as a normal (non-root) user so Chromium's real sandbox was active.

Commands:

```
node build.js
node --test tests/domain.test.js tests/m5.test.js tests/m7.test.js    # 45 unit tests
node --test tests/sigma.test.js                                       # 11 exported rules validated with pySigma
node --test --test-concurrency=1 tests/e2e.test.js                    # 24 browser tests
node --test tests/a11y.test.js                                        # axe-core on 12 pages + 4 states
cd apps/desktop
npm run prepare-app && npm test                                       # 10 desktop unit tests (storage, IPC, CSP)
xvfb-run -a node --test --test-concurrency=1 test/smoke.test.js       # 5 Electron tests (run as a normal user)
npm run dist:linux && xvfb-run -a node --test test/packaged.test.js   # 2 checks on the packaged Linux build
npm run dist:winzip                                                   # Windows portable zip (built, not run)
```

Result: **88 of 88 passed**: 45 unit, 1 Sigma suite (11 rules), 24 end-to-end, 1 accessibility scan, 10 desktop unit, 5 desktop smoke, 2 packaged-build checks. Raw output is at the end.

Packages built here (not committed; rebuild with the commands above):

| Package | Built | Run here |
|---|---|---|
| `PURPLELAB-0.7.0.AppImage` (Linux x64, 140 MB) | Yes | Yes: started, database created and migrated, fuses checked |
| `release/linux-unpacked/` | Yes | Yes |
| `PURPLELAB-0.7.0-win.zip` (Windows x64 portable, 167 MB) | Yes | **No**: no Windows machine here. Fuses read from the .exe. |
| `PURPLELAB Setup 0.7.0.exe` (NSIS installer) | **No** | **No**: electron-builder runs the installer under Wine for its last step, and Wine crashes in this container. The GitHub Actions job `desktop-windows` builds it on `windows-latest`. |

## Requirement-to-test traceability (blueprint section 16, plus milestones)

| ID | Status | Executed by |
|---|---|---|
| UI-01 drag, connect, save, reopen | Passed | e2e 2 |
| UI-02 keyboard Add and Move | Passed | e2e 3, e2e 23 |
| RUN-01 same graph and seed twice | Passed | unit 1; e2e 6; m5 1 (all six templates) |
| RUN-02 cycle or over budget | Passed | unit 2, 3, 4; e2e 4 |
| RUN-03 pause, step, stop | Passed | unit 12; e2e 5 |
| DET-01 known positive and negative | Passed | unit 8, 15; e2e 8; m7 8 (on imported, labeled data) |
| DET-02 required field absent | Passed | unit 7, 9; e2e 8 |
| DET-03 rule changed after run start | Passed | unit 13; e2e 9 |
| MET-01 zero denominators | Passed | unit 10, 11; m5 6 |
| SOC-01 click alert | Passed | e2e 9, e2e 10 |
| M4 cases, evidence trace, coverage, Sigma | Passed | unit 19 to 24; Sigma suite (now 11 rules, including a network-connection rule); e2e 10, 11, 12 |
| DATA-01 reload | Passed | e2e 2, 19 (browser); desktop smoke 4 (restart of the Electron app, data read back from SQLite, imported run included) |
| DATA-02 malformed import | Passed | unit 16, 20; m5 5; m7 4, 5, 11; e2e 20; desktop storage 3 (invalid workspace refused, database unchanged) |
| Schema migration to v4 | Passed | unit 19 (v1 and v2 to current, data kept); m7 11 (v3 to v4) |
| SEC-01 unknown node kind or script payload | Passed | unit 5, 18; e2e 20; m5 6; m7 6 (script text in an imported record stays text and is escaped in reports) |
| SEC-02 oversized file / XML entity | Passed | m7 2 (DOCTYPE with external entity, billion laughs, custom entity, processing instruction, markup declaration all refused); m7 3 (depth, balance, bare ampersand); m7 4 (5 MB, 10,000 records, 64 columns, JSON depth, binary, .evtx); e2e 17 (XXE file refused in the UI, nothing changed); unit 17, e2e 21 (oversized backup) |
| SEC-03 unauthorized IPC | Passed | desktop ipc 1 to 4 (only seven channels, sender must be the top-level app:// frame of the main window, iframes refused, every argument validated, path traversal and executable extensions refused, no shell or server in main); desktop smoke 1 to 3 (no Node globals in the page, frozen API, CSP blocks fetch and injected scripts, new windows and navigation blocked, IPC refuses bad arguments from the real page) |
| Desktop storage (M6) | Passed | desktop storage 1 to 5: migrations once, normalized tables, FK and indexes, full round trip including an imported run, rollback on failure, FK violation refused, atomic writes leave no temp files, backups keep 10, restore validates, refuses traversal and corrupt files, makes a safety backup |
| Desktop packaging (M6) | Partly | Linux: built, started, database created (packaged 2), fuses verified (packaged 1). Windows: zip built, not run; installer not built here (see above). |
| M7 import | Passed | m7 1 (three formats give identical events), 7 (dedupe), 8 (labels kept apart from events), 9 (redaction defaults and options), 10 (scope confirmation required, provenance never synthetic), 12 (network Sigma), 13 (10,000 records under 3 s), 14 (report watermark and command lines); e2e 16 (fixture replay in the UI, provenance banners, event 3 filter, rule test on imported data), e2e 17 (authorized import with scope confirmation, redaction of user, host term and command line, report watermark, header badge, delete) |
| A11Y-01 keyboard-only exercise | Passed (Chrome) | e2e 23 (fresh workspace, keyboard only); e2e 22 (every visible control on all pages has an accessible name; studio fits 1024x768) |
| A11Y-02 automated WCAG scan | Passed | a11y 1: axe-core WCAG 2.0/2.1/2.2 A and AA rules on 12 pages and 4 states, zero violations. No screen-reader pass. |
| ACADEMY-01 quiz and progress retained | Passed | m5 3, 4; e2e 14, 18 (module 11 available, its tasks checked from state), 19 |
| M8 reports | Passed | m5 6; m7 6, 14; e2e 15, 17; desktop smoke 5 (report preview renders under the desktop CSP) |
| E2E-01 fresh user completes starter journey | Partly | e2e 1 to 19 walk the journey in order; e2e 23 covers a fresh workspace by keyboard. The full capstone is checked by unit logic, not end to end. |
| Performance at the 10,000-event cap | Passed (engine) | m5 7 (generate and evaluate 10,000 events); m7 13 (import 10,000 records). Browser rendering and storage at that size not tested. |
| Offline / no network | Passed | e2e 24: zero non-file requests from the page, zero dialogs, zero console errors. Desktop smoke 2, 5: zero non-app requests. |

## Not tested

- The Windows builds on Windows (zip not run; installer not built here). The CI workflow covers this once it runs on GitHub.
- macOS desktop builds (not attempted).
- Inside the claude.ai artifact viewer. Tests ran on the file in Chrome.
- Firefox, Safari, touch and pen input, screen readers.
- Narration audio (no local voice in headless Chrome).
- Browser rendering and localStorage quota with very large runs or imports. The desktop app has no such quota.
- Real third-party Sysmon exports. The importer was tested with the bundled synthetic fixtures (same records in three formats) and hand-written edge cases.
- pySigma's ATT&CK tag validator (needs network).

Note: during browser test runs, the proxy log showed Google Chrome itself trying to reach `redirector.gvt1.com` (its component updater). That request came from the test browser, not from the page: the page-level request listener recorded zero requests.

## Raw output

```
# Unit: tests/domain.test.js, tests/m5.test.js, tests/m7.test.js
ok 1 - RUN-01 same graph and seed give the same logical events and detection outcomes
ok 2 - RUN-02 cycle is rejected with an explanation and no run
ok 3 - RUN-02 event budget over 10,000 is rejected
ok 4 - validator rejects self-loops, missing start/end and unreachable cards
ok 5 - SEC-01 unknown node kind and extra parameters are rejected; script-like text stays inert data
ok 6 - scheduler respects topological order, labels are separate from events, dropout marks missing fields
ok 7 - three-valued truth tables for AND, OR, NOT
ok 8 - DET-01 known positive and negative records match as expected with explainable fields
ok 9 - DET-02 required field absent gives inconclusive, NOT keeps it inconclusive, exists is two-valued
ok 10 - MET-01 zero denominators show N/A, not 100%
ok 11 - metrics example from the blueprint: 8 TP, 2 FP, 18 TN, 2 FN gives 80/80/80 on 30 events; inconclusive counted separately
ok 12 - RUN-03 runner: pause freezes, step emits exactly one, stop prevents later emissions
ok 13 - DET-03 rule pinned at run start is not changed by later edits
ok 14 - rule validation rejects unknown fields/operators, empty groups and over-long values
ok 15 - starter rule on training fixture shows false positives from benign lookalikes; refined rule removes them
ok 16 - DATA-02 valid workspace round-trips; malformed imports are rejected whole
ok 17 - SEC-02 oversized import rejected before parsing
ok 18 - engine source contains no dynamic code execution or network APIs
ok 19 - M4/M5 v1 and v2 workspace files are migrated to the current version without losing data
ok 20 - M4 cases must reference alerts that exist; bad evaluations rejected
ok 21 - M4 evidence graph: run-scoped process nodes, parent chain, unobserved parent, children, trace
ok 22 - M4 evidence graph flags a looping parent chain instead of hanging
ok 23 - M4 coverage reports counts and evidence-based states, never percentages
ok 24 - M4 Sigma export: supported subset translates; unsupported features are flagged, not guessed
ok 25 - templates: all six blueprint scenarios validate, run deterministically and include benign lookalikes
ok 26 - registry model emits inert event 13 records with benign and modeled writes; Sigma maps it to registry_set
ok 27 - academy: 12 lessons with tasks, hints, quizzes of 3 or more, valid answers; nothing locked after M7
ok 28 - academy: tasks are checked from workspace state, not clicks; lesson needs tasks and a passing quiz
ok 29 - academy progress is validated on import
ok 30 - report: watermark, exact sources, redaction, escaping, no scripts, N/A metrics
ok 31 - performance: a 10,000-event scenario generates and evaluates quickly
ok 32 - all three bundled fixtures parse to the same 19 supported events
ok 33 - SEC-02: XML with DOCTYPE, external entities or entity expansion is rejected
ok 34 - XML depth, balance and bare ampersand checks
ok 35 - size, record, column and depth limits
ok 36 - CSV quoting, embedded commas, quotes and newlines
ok 37 - values are truncated, unknown fields dropped, script text stays plain text
ok 38 - dedupe by host and record id, else by content hash
ok 39 - labels become run labels, never event fields, and drive metrics
ok 40 - redaction: command lines dropped by default, users masked everywhere, hosts optional, custom terms
ok 41 - authorized import needs scope confirmation; provenance is recorded honestly
ok 42 - workspace v4 validates import runs and migrates v3
ok 43 - network connection rules export to Sigma network_connection
ok 44 - import of 10,000 records stays fast
ok 45 - report watermark and command-line handling for authorized imports

# Sigma: tests/sigma.test.js
ok 1 - Sigma exports parse and validate with pySigma

# Browser end-to-end: tests/e2e.test.js
ok 1 - M0/M4 shell: every route renders, demo dataset loads, disabled items explain why
ok 2 - UI-01 drag a card onto the canvas, connect it by dragging a port, save, reload: restored
ok 3 - UI-02 keyboard Add, Move and Connect work without a mouse
ok 4 - RUN-02 (UI) a loop is rejected with an explanation; an invalid graph cannot run
ok 5 - RUN-03 (UI) play, pause freezes the clock, step emits one, stop cancels the rest
ok 6 - RUN-01 (UI) two full runs with the same seed give identical logical events and alerts
ok 7 - M2 telemetry: filter, inspect fields, provenance, lineage and raw record; labels hidden by default
ok 8 - M3 detection: build the refined rule visually, save v2, test metrics, compare versions
ok 9 - DET-03 + SOC-01 alert opens the exact event and keeps the rule version pinned at run start
ok 10 - M4 case from alerts: hypothesis, evidence graph with unobserved parent, trace highlight, timeline to telemetry
ok 11 - M4 coverage matrix: states and counts match the engine, drill-down lists runs and recorded tests
ok 12 - M4 Sigma export: saved version exports, unsupported draft is flagged and not translated
ok 13 - M5 templates and registry model: create from template, run, filter event 13, save and apply a view
ok 14 - M5 Academy: tasks tick from workspace state, hints, diagram, quiz feedback, pass, manual task
ok 15 - M8 Reports: case-scoped preview is watermarked, redacted, script-free; export marks progress
ok 16 - M7 replay a bundled fixture: preview, redaction, provenance banners, alerts and a rule test on imported data
ok 17 - M7 authorized import: unsafe XML refused, scope confirmation required, command lines dropped, report watermark changes
ok 18 - M7 Academy module 11 is available and its replay task is checked from state
ok 19 - DATA-01 reload restores rules, runs, triage and journey progress
ok 20 - DATA-02 + SEC-01 malformed or unsafe imports change nothing; script-like text stays inert
ok 21 - SEC-02 oversized import is rejected
ok 22 - A11Y-01 (partial) every visible control has an accessible name; studio usable at 1024x768
ok 23 - A11Y-01 keyboard-only journey in a fresh workspace: add a card, run, inspect, edit and save a rule, test it, triage an alert
ok 24 - SEC offline: no network requests, no dialogs, no console errors during the whole session

# Accessibility: tests/a11y.test.js
ok 1 - A11Y-02 axe-core: no serious or critical WCAG A/AA violations on any page

# Desktop unit: apps/desktop/test/storage, ipc, csp
ok 1 - CSP hashes every inline script and forbids network, objects, frames and base changes
ok 2 - only seven fixed channels exist, none of them runs commands or opens paths
ok 3 - sender checks: only the top-level app:// page of the main window
ok 4 - argument validation
ok 5 - guarded handlers refuse bad senders and bad arguments without calling storage, and hide stack traces
ok 6 - fresh database: migrations table, schema v1, normalized tables with foreign keys and indexes
ok 7 - save and load round-trip the whole workspace, including an imported run, across restarts
ok 8 - invalid workspace is refused and the stored data is unchanged; failed transactions roll back
ok 9 - database file writes are atomic: no temp files are left behind
ok 10 - backups keep the newest 10 and restore validates fully, with a safety backup first

# Desktop smoke (Electron under Xvfb, normal user): apps/desktop/test/smoke.test.js
ok 1 - renderer is sandboxed and isolated: no Node, no require, no process; only the narrow API
ok 2 - CSP and network: fetch, inline script injection, new windows and navigation are blocked
ok 3 - IPC refuses bad arguments from the page
ok 4 - work is saved to SQLite, survives a restart, and backups can be made and restored
ok 5 - report preview renders inside its sandboxed frame under the desktop CSP

# Packaged Linux build: apps/desktop/test/packaged.test.js
ok 1 - packaged binary has hardened Electron fuses
ok 2 - packaged app starts, creates and migrates its database, and stays up
```
