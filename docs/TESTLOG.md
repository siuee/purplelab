# PURPLELAB test log

Latest run: 13 December 2026 (M5 build), in a Linux cloud container. Node v22.23.5, Playwright 1.63.0, Google Chrome for Testing 158.0.8127.88 (headless) against the built `dist/index.html` opened from `file://`; Python 3.13 with pySigma 2.4.0 in a local virtualenv.

Commands:

```
node build.js
node --test tests/domain.test.js                         # 24 engine unit tests
node --test tests/m5.test.js                             # 7 unit tests: templates, registry, Academy, reports, performance
node --test tests/sigma.test.js                          # exports 10 rules, validates each with pySigma
node --test --test-concurrency=1 tests/e2e.test.js        # 21 browser tests, run in order on one page (plus one fresh page)
```

Result: **53 of 53 passed** (24 + 7 unit, 1 Sigma suite covering 10 exported rules, 21 end-to-end). Raw output is at the end.

## Requirement-to-test traceability (blueprint section 16, plus milestones)

| ID | Status | Executed by |
|---|---|---|
| UI-01 drag, connect, save, reopen | Passed | e2e 2 |
| UI-02 keyboard Add and Move | Passed | e2e 3, e2e 20 |
| RUN-01 same graph and seed twice | Passed | unit 1; e2e 6; m5 1 (all six templates) |
| RUN-02 cycle or over budget | Passed | unit 2, 3, 4; e2e 4 |
| RUN-03 pause, step, stop | Passed | unit 12; e2e 5 |
| DET-01 known positive and negative | Passed | unit 8, 15; e2e 8 |
| DET-02 required field absent | Passed | unit 7, 9; e2e 8 |
| DET-03 rule changed after run start | Passed | unit 13; e2e 9 |
| MET-01 zero denominators | Passed | unit 10, 11; m5 6 (N/A in reports) |
| SOC-01 click alert | Passed | e2e 9, e2e 10 |
| M4 cases, evidence trace, coverage, Sigma | Passed | unit 19 to 24; Sigma suite; e2e 10, 11, 12 |
| DATA-01 reload | Passed | e2e 2, 16 (rules, runs, cases, tests, quiz attempts, hints, saved views, 10 of 10 journey) |
| DATA-02 malformed import | Passed | unit 16, 20; m5 5; e2e 17 |
| Schema migration v1/v2 to v3 | Passed | unit 19 (data preserved). Not exercised with real old data in a browser. |
| SEC-01 unknown node kind or script payload | Passed | unit 5, 18; e2e 17; m5 6 (hostile case title and notes stay escaped in reports) |
| SEC-02 oversized file / XML entity | Partly | Oversized: unit 17, e2e 18. XML: not applicable (JSON import only). |
| SEC-03 unauthorized IPC | Not applicable | No desktop bridge (M6). |
| A11Y-01 keyboard-only exercise | Passed (Chrome) | e2e 20: in a fresh workspace, using only Tab, Enter, arrow keys, End and typing: skip button, add a card after a selected card, set speed, run to completion, open an event, add and edit a rule condition, save v2, test it, set a disposition and a note. e2e 19: every visible control on all 11 pages has an accessible name; studio fits 1024x768. No screen-reader pass. |
| ACADEMY-01 quiz and progress retained | Passed | m5 4 (state-based tasks, pass mark, manual tasks); e2e 14 (tasks tick from real work, hints, diagram, wrong then right quiz, manual task); e2e 16 (attempts and hints survive reload). |
| M8 reports | Passed | m5 6 (watermark, exact sources, redaction of users and hosts in fields, raw records and case text, no script or img tags from hostile input, N/A metrics, scope errors, raw toggle); e2e 15 (case-scoped preview in a sandboxed frame, redaction toggle, export marks progress). |
| E2E-01 fresh user completes starter journey | Partly | e2e 1 to 16 walk the whole journey in order; e2e 20 covers a fresh workspace by keyboard. The full capstone is checked by unit logic, not end to end. |
| Performance at the 10,000-event cap | Passed (engine) | m5 7: generate and evaluate 10,000 events in under 3 s. Browser rendering and storage at that size not tested. |
| Offline / no network | Passed | e2e 21: zero non-file requests, zero dialogs, zero console errors. |

## Not tested

- Inside the claude.ai artifact viewer (storage, the download prompt, speech voices). Tests ran on the file in Chrome.
- Firefox, Safari, touch and pen input, screen readers.
- Narration audio itself: headless Chrome here has no local voice, so the test checks the disabled state and its message.
- Browser behaviour with a 10,000-event run (rendering, localStorage quota).
- pySigma's ATT&CK tag validator (needs network). Conversion to any SIEM query language.

## Raw output

```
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
ok 19 - M4/M5 v1 and v2 workspace files are migrated to v3 without losing data
ok 20 - M4 cases must reference alerts that exist; bad evaluations rejected
ok 21 - M4 evidence graph: run-scoped process nodes, parent chain, unobserved parent, children, trace
ok 22 - M4 evidence graph flags a looping parent chain instead of hanging
ok 23 - M4 coverage reports counts and evidence-based states, never percentages
ok 24 - M4 Sigma export: supported subset translates; unsupported features are flagged, not guessed
# tests 24
# pass 24
# fail 0

ok 1 - templates: all six blueprint scenarios validate, run deterministically and include benign lookalikes
ok 2 - registry model emits inert event 13 records with benign and modeled writes; Sigma maps it to registry_set
ok 3 - academy: 11 lessons with tasks, hints, 3-question quizzes, valid answers; module 11 locked with a reason
ok 4 - academy: tasks are checked from workspace state, not clicks; lesson needs tasks and a passing quiz
ok 5 - academy progress is validated on import
ok 6 - report: watermark, exact sources, redaction, escaping, no scripts, N/A metrics
ok 7 - performance: a 10,000-event scenario generates and evaluates quickly
# tests 7
# pass 7
# fail 0

ok 1 - Sigma exports parse and validate with pySigma
# tests 1
# pass 1
# fail 0
ok   starter | condition: selection_1
ok   refined | condition: selection_1 and selection_2
ok   nested-or-not | condition: selection_1 and not (selection_2 or selection_3)
ok   cased-exists | condition: selection_1 and selection_2
ok   wildcard-and-quotes | condition: selection_1 and selection_2
ok   numeric | condition: selection_1 and selection_2
ok   host-guid | condition: selection_1 and selection_2 and not selection_3
ok   dns | condition: selection_1
ok   file | condition: selection_1
ok   registry | condition: selection_1 and selection_2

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
ok 16 - DATA-01 reload restores rules, runs, triage and journey progress
ok 17 - DATA-02 + SEC-01 malformed or unsafe imports change nothing; script-like text stays inert
ok 18 - SEC-02 oversized import is rejected
ok 19 - A11Y-01 (partial) every visible control has an accessible name; studio usable at 1024x768
ok 20 - A11Y-01 keyboard-only journey in a fresh workspace: add a card, run, inspect, edit and save a rule, test it, triage an alert
ok 21 - SEC offline: no network requests, no dialogs, no console errors during the whole session
# tests 21
# pass 21
# fail 0
```
