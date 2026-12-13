# PURPLELAB test log

Run on 13 December 2026, in a Linux cloud container. Node v22.23.5, Playwright 1.63.0, Google Chrome for Testing 158.0.8127.88 (headless), against the built `dist/index.html` opened from `file://`.

Commands:

```
node build.js
node --test tests/domain.test.js                               # 18 unit tests
node --test --test-concurrency=1 tests/e2e.test.js              # 14 browser tests, one shared page, run in order
```

Result: **32 of 32 passed** (18 unit, 14 end-to-end). Raw output is at the end of this file.

## Requirement-to-test traceability (blueprint section 16)

| ID | Status | Executed by |
|---|---|---|
| UI-01 drag, connect, save, reopen | Passed | e2e 2: real HTML5 drag from palette, pointer drag from output port to card, mouse move of a card, Save revision, page reload, positions/params/edges compared. |
| UI-02 keyboard Add and Move | Passed | e2e 3: Add button via Enter inserts after selected card and re-routes edges; arrows move; C + Enter connects; Ctrl+Z / Ctrl+Y. |
| RUN-01 same graph and seed twice | Passed | unit 1 (engine) and e2e 6 (two full runs in the browser). |
| RUN-02 cycle or over budget | Passed | unit 2, 3, 4; e2e 4 (loop rejected in UI with explanation; broken graph blocks Run, no run created). |
| RUN-03 pause, step, stop | Passed | unit 12 and e2e 5 (clock frozen while paused, step adds exactly one event, no events after stop). |
| DET-01 known positive and negative | Passed | unit 8, 15; e2e 8 (v1 has FPs on lookalikes, v2 has 0 FP on training fixture). |
| DET-02 required field absent | Passed | unit 7 (full AND/OR/NOT truth tables), unit 9; e2e 8 shows "field missing" in the trace of an inconclusive event. |
| DET-03 rule changed after run start | Passed | unit 13; e2e 9 (alert from a v1 run still shows v1 after v2 is saved). |
| MET-01 zero denominators | Passed | unit 10, 11 (blueprint 8/2/18/2 example gives 80/80/80). Not checked in the browser UI separately. |
| SOC-01 click alert | Passed | e2e 9: alert pane shows the linked event's process GUID and pinned rule; "Open event" lands on that event in Telemetry Explorer. |
| DATA-01 reload | Passed | e2e 2 and 10 (rules, versions, runs, disposition, notes and journey progress survive reload). |
| DATA-02 malformed import | Passed | unit 16; e2e 11 (broken JSON and unknown card kind rejected, workspace byte-for-byte unchanged). |
| SEC-01 unknown node kind or script payload | Passed | unit 5, 18; e2e 11 (imported `<img onerror>` and `<script>` titles render as text, nothing executes, no img element created). |
| SEC-02 oversized file / XML entity | Partly | Oversized: unit 17 and e2e 12. XML: not applicable, this build imports JSON only. |
| SEC-03 unauthorized IPC | Not applicable | No desktop bridge exists yet (M6). |
| A11Y-01 keyboard-only exercise | Partly | e2e 3 covers keyboard card editing; e2e 13 checks every visible control has an accessible name on all pages and that the studio fits 1024x768. A full keyboard-only walk of the whole journey and a screen-reader pass were **not** done. |
| ACADEMY-01 | Not built | Academy is M5. |
| E2E-01 fresh user completes starter lesson | Partly | e2e 1 to 10 together walk the whole journey in order (journey shows 8 of 8). There is no Academy lesson yet. |
| Offline / no network | Passed | e2e 14: zero non-file requests, zero dialogs, zero console errors across the whole session. |

## Not tested

- Behaviour inside the claude.ai artifact viewer (storage availability, the download prompt). The tests ran on the file opened directly in Chrome.
- Firefox and Safari. Touch and pen input.
- Very large runs near the 10,000-event cap (performance and localStorage quota).
- Screen readers.

## Raw output
```
# Subtest: RUN-01 same graph and seed give the same logical events and detection outcomes
ok 1 - RUN-01 same graph and seed give the same logical events and detection outcomes
# Subtest: RUN-02 cycle is rejected with an explanation and no run
ok 2 - RUN-02 cycle is rejected with an explanation and no run
# Subtest: RUN-02 event budget over 10,000 is rejected
ok 3 - RUN-02 event budget over 10,000 is rejected
# Subtest: validator rejects self-loops, missing start/end and unreachable cards
ok 4 - validator rejects self-loops, missing start/end and unreachable cards
# Subtest: SEC-01 unknown node kind and extra parameters are rejected; script-like text stays inert data
ok 5 - SEC-01 unknown node kind and extra parameters are rejected; script-like text stays inert data
# Subtest: scheduler respects topological order, labels are separate from events, dropout marks missing fields
ok 6 - scheduler respects topological order, labels are separate from events, dropout marks missing fields
# Subtest: three-valued truth tables for AND, OR, NOT
ok 7 - three-valued truth tables for AND, OR, NOT
# Subtest: DET-01 known positive and negative records match as expected with explainable fields
ok 8 - DET-01 known positive and negative records match as expected with explainable fields
# Subtest: DET-02 required field absent gives inconclusive, NOT keeps it inconclusive, exists is two-valued
ok 9 - DET-02 required field absent gives inconclusive, NOT keeps it inconclusive, exists is two-valued
# Subtest: MET-01 zero denominators show N/A, not 100%
ok 10 - MET-01 zero denominators show N/A, not 100%
# Subtest: metrics example from the blueprint: 8 TP, 2 FP, 18 TN, 2 FN gives 80/80/80 on 30 events; inconclusive counted separately
ok 11 - metrics example from the blueprint: 8 TP, 2 FP, 18 TN, 2 FN gives 80/80/80 on 30 events; inconclusive counted separately
# Subtest: RUN-03 runner: pause freezes, step emits exactly one, stop prevents later emissions
ok 12 - RUN-03 runner: pause freezes, step emits exactly one, stop prevents later emissions
# Subtest: DET-03 rule pinned at run start is not changed by later edits
ok 13 - DET-03 rule pinned at run start is not changed by later edits
# Subtest: rule validation rejects unknown fields/operators, empty groups and over-long values
ok 14 - rule validation rejects unknown fields/operators, empty groups and over-long values
# Subtest: starter rule on training fixture shows false positives from benign lookalikes; refined rule removes them
ok 15 - starter rule on training fixture shows false positives from benign lookalikes; refined rule removes them
# Subtest: DATA-02 valid workspace round-trips; malformed imports are rejected whole
ok 16 - DATA-02 valid workspace round-trips; malformed imports are rejected whole
# Subtest: SEC-02 oversized import rejected before parsing
ok 17 - SEC-02 oversized import rejected before parsing
# Subtest: engine source contains no dynamic code execution or network APIs
ok 18 - engine source contains no dynamic code execution or network APIs
# tests 18
# suites 0
# pass 18
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 68.35776

# Subtest: M0 shell: every route renders, demo dataset loads, disabled items explain why
ok 1 - M0 shell: every route renders, demo dataset loads, disabled items explain why
# Subtest: UI-01 drag a card onto the canvas, connect it by dragging a port, save, reload: restored
ok 2 - UI-01 drag a card onto the canvas, connect it by dragging a port, save, reload: restored
# Subtest: UI-02 keyboard Add, Move and Connect work without a mouse
ok 3 - UI-02 keyboard Add, Move and Connect work without a mouse
# Subtest: RUN-02 (UI) a loop is rejected with an explanation; an invalid graph cannot run
ok 4 - RUN-02 (UI) a loop is rejected with an explanation; an invalid graph cannot run
# Subtest: RUN-03 (UI) play, pause freezes the clock, step emits one, stop cancels the rest
ok 5 - RUN-03 (UI) play, pause freezes the clock, step emits one, stop cancels the rest
# Subtest: RUN-01 (UI) two full runs with the same seed give identical logical events and alerts
ok 6 - RUN-01 (UI) two full runs with the same seed give identical logical events and alerts
# Subtest: M2 telemetry: filter, inspect fields, provenance, lineage and raw record; labels hidden by default
ok 7 - M2 telemetry: filter, inspect fields, provenance, lineage and raw record; labels hidden by default
# Subtest: M3 detection: build the refined rule visually, save v2, test metrics, compare versions
ok 8 - M3 detection: build the refined rule visually, save v2, test metrics, compare versions
# Subtest: DET-03 + SOC-01 alert opens the exact event and keeps the rule version pinned at run start
ok 9 - DET-03 + SOC-01 alert opens the exact event and keeps the rule version pinned at run start
# Subtest: DATA-01 reload restores rules, runs, triage and journey progress
ok 10 - DATA-01 reload restores rules, runs, triage and journey progress
# Subtest: DATA-02 + SEC-01 malformed or unsafe imports change nothing; script-like text stays inert
ok 11 - DATA-02 + SEC-01 malformed or unsafe imports change nothing; script-like text stays inert
# Subtest: SEC-02 oversized import is rejected
ok 12 - SEC-02 oversized import is rejected
# Subtest: A11Y-01 (partial) every visible control has an accessible name; studio usable at 1024x768
ok 13 - A11Y-01 (partial) every visible control has an accessible name; studio usable at 1024x768
# Subtest: SEC offline: no network requests, no dialogs, no console errors during the whole session
ok 14 - SEC offline: no network requests, no dialogs, no console errors during the whole session
# tests 14
# suites 0
# pass 14
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14514.073025
```
