# PURPLELAB test log

Latest run: 13 December 2026 (M4 build), in a Linux cloud container. Node v22.23.5, Playwright 1.63.0, Google Chrome for Testing 158.0.8127.88 (headless) against the built `dist/index.html` opened from `file://`, Python 3.13 with pySigma 2.4.0 in a local virtualenv.

Commands:

```
node build.js
node --test tests/domain.test.js                         # 24 engine unit tests
node --test tests/sigma.test.js                          # exports 9 rules, validates each with pySigma
node --test --test-concurrency=1 tests/e2e.test.js        # 17 browser tests, one shared page, in order
```

Result: **42 of 42 passed** (24 unit, 1 Sigma suite covering 9 exported rules, 17 end-to-end). Raw output is at the end.

## Requirement-to-test traceability (blueprint section 16, plus M4)

| ID | Status | Executed by |
|---|---|---|
| UI-01 drag, connect, save, reopen | Passed | e2e 2: real HTML5 drag from palette, pointer drag from output port to card, mouse move, Save revision, reload, positions/params/edges compared. |
| UI-02 keyboard Add and Move | Passed | e2e 3: Add via Enter inserts after selected card and re-routes edges; arrows move; C + Enter connects; Ctrl+Z / Ctrl+Y. |
| RUN-01 same graph and seed twice | Passed | unit 1; e2e 6 (two full runs in the browser). |
| RUN-02 cycle or over budget | Passed | unit 2, 3, 4; e2e 4. |
| RUN-03 pause, step, stop | Passed | unit 12; e2e 5. |
| DET-01 known positive and negative | Passed | unit 8, 15; e2e 8. |
| DET-02 required field absent | Passed | unit 7 (truth tables), 9; e2e 8. |
| DET-03 rule changed after run start | Passed | unit 13; e2e 9. |
| MET-01 zero denominators | Passed | unit 10, 11. |
| SOC-01 click alert | Passed | e2e 9 (exact event and pinned version; open in Telemetry Explorer). |
| M4 cases and evidence trace | Passed | unit 19 to 22 (migration, case reference checks, graph with unobserved parent, run-scoped GUIDs, trace set, loop detection); e2e 10 (alert to new case, second alert to same case, hypothesis and status saved, unobserved parent drawn, keyboard select highlights trace, timeline opens the event). |
| M4 coverage matrix | Passed | unit 23 (every state reachable from evidence; whole counts only); e2e 11 (cells match the engine, no percentages in the matrix, drill-down lists runs and recorded v1/v2 tests). |
| M4 Sigma subset | Passed | unit 24 (mapping, determinism, unsupported multi-source / Activity / EventID flagged, NOT warning, wildcard escaping, UUID shape); Sigma suite (9 exports parsed and validated by pySigma, escaped values round-trip); e2e 12 (export in the UI, unsupported draft shows reasons and no YAML). |
| DATA-01 reload | Passed | e2e 2 and 13 (rules, versions, runs, cases, evaluations, triage and journey progress, 10 of 10). |
| DATA-02 malformed import | Passed | unit 16, 20; e2e 14. |
| v1 to v2 migration | Passed | unit 19 (data preserved, lists added). Not exercised in the browser with a real v1 localStorage entry. |
| SEC-01 unknown node kind or script payload | Passed | unit 5, 18; e2e 14. |
| SEC-02 oversized file / XML entity | Partly | Oversized: unit 17, e2e 15. XML: not applicable, JSON import only. |
| SEC-03 unauthorized IPC | Not applicable | No desktop bridge (M6). |
| A11Y-01 keyboard-only exercise | Partly | e2e 3 (keyboard card editing), e2e 10 (graph nodes by keyboard), e2e 16 (accessible names on all 9 pages, studio at 1024x768). No full keyboard-only journey and no screen-reader pass. |
| ACADEMY-01 | Not built | M5. |
| E2E-01 fresh user completes starter journey | Partly | e2e 1 to 13 walk the whole journey in order (10 of 10). No Academy lesson yet. |
| Offline / no network | Passed | e2e 17: zero non-file requests, zero dialogs, zero console errors. |

## Not tested

- Behaviour inside the claude.ai artifact viewer (storage, download prompt). Tests ran on the file in Chrome.
- Firefox, Safari, touch and pen input, screen readers.
- Runs near the 10,000-event cap; very large evidence graphs.
- pySigma's ATT&CK tag validator (needs network). Conversion to any SIEM backend query language.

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
ok 19 - M4 v1 workspace files are migrated to v2 without losing data
ok 20 - M4 cases must reference alerts that exist; bad evaluations rejected
ok 21 - M4 evidence graph: run-scoped process nodes, parent chain, unobserved parent, children, trace
ok 22 - M4 evidence graph flags a looping parent chain instead of hanging
ok 23 - M4 coverage reports counts and evidence-based states, never percentages
ok 24 - M4 Sigma export: supported subset translates; unsupported features are flagged, not guessed
# tests 24
# pass 24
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
ok 13 - DATA-01 reload restores rules, runs, triage and journey progress
ok 14 - DATA-02 + SEC-01 malformed or unsafe imports change nothing; script-like text stays inert
ok 15 - SEC-02 oversized import is rejected
ok 16 - A11Y-01 (partial) every visible control has an accessible name; studio usable at 1024x768
ok 17 - SEC offline: no network requests, no dialogs, no console errors during the whole session
# tests 17
# pass 17
# fail 0
```
