/* PURPLELAB Academy (M5): lesson content, task checks and progress rules.
 * Task checks read the saved workspace state only. Clicking a button never completes a task by itself. */
(function (root) {
  'use strict';
  const PL = typeof module !== 'undefined' && module.exports ? require('./domain.js') : root.PL;
  const p = (ws, k) => !!(ws.progress && ws.progress[k]);
  const conds = node => node.type === 'cond' ? 1 : node.children.reduce((n, c) => n + conds(c), 0);
  const techCards = sc => sc.nodes.filter(n => PL.KINDS[n.kind] && PL.KINDS[n.kind].attack).length;
  const evals = ws => ws.evaluations || [];

  const LESSONS = [
    {
      id: 'safe-scope', n: 1, title: 'Purple teaming and safe scope',
      goal: 'Understand the red, blue and purple roles, and exactly what this lab does and does not do.',
      concept: [
        'A red team models how an adversary behaves. A blue team watches telemetry and builds detections. Purple teaming is the habit of doing both together: one side describes a behavior, the other checks whether it shows up in the logs and whether a rule catches it, and both improve from the gap.',
        'PURPLELAB keeps the red side entirely fictional. A technique card is a description, not an action. When a scenario runs, a seeded simulator writes records that look like Windows Sysmon telemetry: a program started, a file was created, a name was looked up. Nothing is executed, nothing touches your computer, and nothing goes over the network.',
        'That makes the lab safe, and it also sets a limit on what you can conclude. A rule that catches every modeled event here works on these records, generated under these assumptions. It says nothing yet about real attackers, real configurations or real noise. Every page carries the "simulation mode" label so that this is never forgotten, and every export is watermarked the same way.',
        'In this course you will build scenarios, read telemetry, write and test rules, investigate alerts and report honestly about what you found, including what you could not decide.',
      ],
      diagram: [['Model', 'A card describes a behavior in words.'], ['Simulate', 'The seeded simulator writes synthetic records.'], ['Detect', 'Your rule evaluates each record.'], ['Compare', 'Labels show what the rule caught and missed.'], ['Improve', 'Change the rule or the scenario and repeat.']],
      tasks: [
        { id: 'scope', manual: true, text: 'Read the simulation-mode label and the scope above. Mark this done when you can say what a card does and does not do.' },
        { id: 'own-scenario', text: 'Create a scenario of your own in Scenario Studio (New, Duplicate or From template).', check: ws => ws.scenarios.some(s => s.id !== 'sc-beginner') },
      ],
      hints: ['Open Scenario Studio from the left menu.', 'Use New for an empty scenario, Duplicate to copy the current one, or pick a template under "From template".', 'Your new scenario is saved automatically; it appears in the Scenario list.'],
      expected: 'A second scenario appears in the Scenario list.',
      trouble: 'If nothing appears, check the header: it says whether the last save worked.',
      quiz: [
        { q: 'What does a technique card in PURPLELAB do when a scenario runs?', options: ['Runs the technique on a lab machine', 'Generates labeled synthetic records that look like telemetry', 'Downloads a test tool', 'Changes your registry'], answer: 1, why: 'Cards only describe behavior. The simulator turns them into inert records.' },
        { q: 'What best describes purple teaming?', options: ['Red and blue teams work separately and never share results', 'People who model attacks and people who detect them work together to test and improve detections', 'Only the red team writes the report', 'A brand of security tool'], answer: 1, why: 'The value comes from closing the loop between modeled behavior and detection.' },
        { q: 'Your rule catches every modeled event in a run. What can you conclude?', options: ['It will catch real attackers', 'It works on these synthetic records under these assumptions', 'Your production coverage is 100%', 'The rule has no false positives anywhere'], answer: 1, why: 'Synthetic results are a teaching signal, not proof of real-world coverage.' },
      ],
    },
    {
      id: 'attack-basics', n: 2, title: 'Reading ATT&CK tactics and techniques',
      goal: 'Read tactics and techniques, and map a fictional scenario to them carefully.',
      concept: [
        'MITRE ATT&CK is a knowledge base of adversary behavior. Tactics are the goals, such as Discovery or Execution. Techniques are the ways those goals are reached, such as System Information Discovery (T1082). One technique can serve more than one tactic.',
        'ATT&CK is a vocabulary, not a list of commands. In this lab a card carries a technique ID as a pedagogical mapping: it tells you which behavior the card is meant to represent. It does not prove that any single record is that technique.',
        'That distinction matters in real work. A single process-creation event for a program named "TaskLister" is just a process starting. It only becomes evidence of process discovery when context supports it: who started it, from where, what happened around it. Good analysts write "consistent with T1057", not "T1057 observed", until the context is there.',
        'Open the ATT&CK subset page to see the five techniques used here, their tactics, and links to the official pages.',
      ],
      diagram: [['Tactic', 'The adversary’s goal, e.g. Discovery.'], ['Technique', 'How the goal is reached, e.g. T1083.'], ['Card', 'A fictional model mapped to it.'], ['Records', 'Synthetic events the card emits.'], ['Context', 'What turns a record into evidence.']],
      tasks: [
        { id: 'open-technique', text: 'Open a technique on the ATT&CK subset page.', check: ws => p(ws, 'viewedAttack') },
        { id: 'map-t1083', text: 'Add a File discovery model card (T1083) to one of your scenarios.', check: ws => ws.scenarios.some(s => s.nodes.some(n => n.kind === 'discovery_files')) },
      ],
      hints: ['Click any technique in the ATT&CK subset list.', 'In Scenario Studio, find "File discovery model" under Discovery in the card palette.', 'Drag it onto the canvas, or select a card and press the palette card’s Add button.'],
      expected: 'A card labelled T1083 is in one of your scenarios.',
      trouble: 'Editing the beginner scenario is fine too. Undo is available if you change your mind.',
      quiz: [
        { q: 'Which is a tactic?', options: ['T1082', 'Discovery', 'ExampleApp.exe', 'Event ID 1'], answer: 1, why: 'Discovery is a goal; T1082 is a technique under it.' },
        { q: 'A single process-creation event named TaskLister.exe appears. What is the honest statement?', options: ['T1057 confirmed', 'Consistent with process discovery; needs context', 'Malware detected', 'Nothing can ever be said'], answer: 1, why: 'One generic event does not establish a technique.' },
        { q: 'Can one technique belong to more than one tactic?', options: ['Yes', 'No'], answer: 0, why: 'ATT&CK allows a technique to serve several tactics.' },
      ],
    },
    {
      id: 'sysmon-process', n: 3, title: 'Sysmon process events',
      goal: 'Read process-creation records and follow parent-child relationships.',
      concept: [
        'Sysmon is a Windows tool that writes activity to the event log. Event ID 1 is process creation: which program started (Image), which program started it (ParentImage), who ran it (User), and stable identifiers for both processes (ProcessGuid and ParentProcessGuid).',
        'Process GUIDs are better than process IDs for linking events. A PID is reused by the operating system; a GUID is unique for the life of the process. In Telemetry Explorer the lineage view walks ParentProcessGuid back through earlier records to build the chain.',
        'Sometimes the chain stops early. The parent may have started before collection began, or its record may be missing. PURPLELAB shows that honestly as "parent not observed in this telemetry" and keeps the parent’s image from the child’s ParentImage field. Unknown is not the same as absent.',
        'Sysmon is a telemetry source, not a detection system, and what it records depends on its configuration. The records here only resemble its fields; they are not real Windows events.',
      ],
      diagram: [['Parent', 'DocViewer.exe (not observed)'], ['Process', 'ExampleApp.exe, event 1'], ['Child', 'TaskLister.exe, event 1'], ['Link', 'ParentProcessGuid = parent’s ProcessGuid']],
      tasks: [
        { id: 'inspect', text: 'Run a scenario and inspect an event in Telemetry Explorer.', check: ws => p(ws, 'inspectedEvent') },
        { id: 'unknown-parent', text: 'Find an event whose parent was not observed in the telemetry.', check: ws => p(ws, 'sawUnknownParent') },
      ],
      hints: ['Run the beginner scenario in Scenario Studio, then open Telemetry Explorer.', 'Filter by card "System info discovery model" and select an event.', 'Look at Process lineage: the document viewer is shown as not observed.'],
      expected: 'The lineage view shows a line starting with "? Parent not observed".',
      trouble: 'If the table is empty, the run has not emitted events yet: press Run or Step.',
      quiz: [
        { q: 'Which Sysmon event ID is process creation in this lab?', options: ['1', '11', '13', '22'], answer: 0, why: '11 is file creation, 13 registry value set, 22 DNS query.' },
        { q: 'Why prefer ProcessGuid over PID to link events?', options: ['It is shorter', 'PIDs are reused; GUIDs are unique per process', 'GUIDs show the user name', 'PIDs are encrypted'], answer: 1, why: 'Reuse makes PID-only correlation unreliable.' },
        { q: 'The parent of a process is not in the telemetry. What does that mean?', options: ['The parent did not exist', 'Its record is unknown to us; it may have started before collection or been missed', 'The child is malicious', 'Sysmon is broken'], answer: 1, why: 'Missing data is unknown, not evidence of absence.' },
      ],
    },
    {
      id: 'build-replay', n: 4, title: 'Build and replay a scenario',
      goal: 'Assemble a scenario from cards, validate it, and replay it deterministically.',
      concept: [
        'A scenario is a graph of cards from Start to End. Connections set the order of steps; they never mean network access. Validation rejects loops, cards that cannot be reached from Start, cards that never lead to End, and scenarios that would emit more than 10,000 events.',
        'Every run uses a seed. The same scenario and seed produce exactly the same events, apart from generated run IDs and wall-clock times. That makes experiments repeatable: change one thing, rerun, and compare.',
        'The run controls work on a virtual clock. Run plays it at the chosen speed. Pause freezes the clock. Step emits exactly one event and moves the clock to it. Stop cancels everything still scheduled, and a stopped run never emits again.',
        'Save revision records a version of the scenario separately from the runs made from it. Each run keeps a snapshot of the exact scenario and seed it used.',
      ],
      diagram: [['Cards', 'Add and connect from Start to End.'], ['Validate', 'No loops, all reachable, within budget.'], ['Seed', 'Same seed, same events.'], ['Run', 'Virtual clock: play, pause, step, stop.'], ['Snapshot', 'Each run keeps its exact scenario.']],
      tasks: [
        { id: 'saved-revision', text: 'Change a scenario and press Save revision.', check: ws => ws.scenarios.some(s => !!s.savedAt) },
        { id: 'finished-run', text: 'Let a run finish.', check: ws => ws.runs.some(r => r.status === 'done') },
        { id: 'replay', text: 'Run the same scenario with the same seed twice to completion.', check: ws => ws.runs.some((a, i) => a.status === 'done' && ws.runs.some((b, j) => j !== i && b.status === 'done' && b.scenarioId === a.scenarioId && b.seed === a.seed)) },
      ],
      hints: ['Validate shows problems in the inspector before you run.', 'New run starts a fresh run with the current seed; set Speed to 200× to finish quickly.', 'Compare the two runs in Telemetry Explorer: the event list is the same.'],
      expected: 'Two finished runs of the same scenario and seed show identical events.',
      trouble: 'If Run is blocked, read the validation list in the inspector.',
      quiz: [
        { q: 'What does Step do?', options: ['Skips to the end', 'Emits exactly one event and leaves the run paused', 'Restarts the run', 'Emits one card’s events'], answer: 1, why: 'Step is one event at a time.' },
        { q: 'You run the same scenario with the same seed twice. What changes?', options: ['The events', 'Only run IDs and wall-clock times', 'The alerts', 'Everything'], answer: 1, why: 'Runs are deterministic apart from generated IDs and times.' },
        { q: 'What does a connection between two cards mean?', options: ['A network connection', 'Order of steps', 'Shared credentials', 'A file transfer'], answer: 1, why: 'Connections only set order.' },
      ],
    },
    {
      id: 'filtering', n: 5, title: 'Logs and filtering',
      goal: 'Narrow a stream of events to what matters and keep useful views.',
      concept: [
        'A run produces a mix of modeled activity and normal background traffic. Filtering is how you find signal: by event type, host, scenario card or any text in a field value.',
        'Pause view freezes what you see while a run keeps going, so rows do not move under you. New events are counted and shown again when you resume.',
        'Training labels say which records the scenario meant as modeled-suspicious and which as benign. They are hidden by default and never available to rules. Turning them on is a training view: use it to check whether your filter really isolates what you think it does.',
        'A saved view remembers a set of filters under a name so you can return to it on later runs. A filter is for looking; a rule is for deciding. A good filter is often the first draft of a rule.',
      ],
      diagram: [['Stream', 'All events of a run.'], ['Filter', 'Type, host, card, text.'], ['Check', 'Training labels, hidden from rules.'], ['Save', 'Keep the view by name.']],
      tasks: [
        { id: 'saved-view', text: 'Save a telemetry view with at least one filter.', check: ws => Array.isArray(ws.settings.savedViews) && ws.settings.savedViews.some(v => Object.values(v.filters).some(Boolean)) },
        { id: 'labels', text: 'Turn on training labels to check what your filter shows.', check: ws => p(ws, 'showedLabels') },
      ],
      hints: ['In Telemetry Explorer, choose an event type or type text in the search box.', 'Press "Save view", give it a name and confirm.', 'Tick "Show training labels" and look at the Label column.'],
      expected: 'Your view appears in the Saved views list.',
      trouble: 'A view with no filters is not saved: pick at least one filter first.',
      quiz: [
        { q: 'Can a detection rule read the training labels?', options: ['Yes', 'No'], answer: 1, why: 'Labels are ground truth for scoring; rules never see them.' },
        { q: 'What does Pause view do?', options: ['Pauses the run', 'Freezes the table while the run continues', 'Deletes events', 'Exports events'], answer: 1, why: 'The run is controlled in Scenario Studio; the view only freezes the display.' },
        { q: 'What is the main difference between a filter and a rule?', options: ['None', 'A filter helps you look; a rule decides and raises alerts', 'Filters are faster', 'Rules cannot use text'], answer: 1, why: 'Rules are evaluated, versioned, pinned to runs and tested.' },
      ],
    },
    {
      id: 'visual-rules', n: 6, title: 'Write detection logic visually',
      goal: 'Build a rule from typed conditions, save a version and test it.',
      concept: [
        'A rule here is a tree of conditions: a field, an operator, a value. Groups combine conditions with AND (all must match) or OR (any can match), and NOT inverts a condition or group. There is no code to write and nothing is evaluated as code.',
        'Every rule has an event scope. A process rule only applies to event 1; other events are simply out of scope.',
        'Edits stay in a draft. Saving creates a numbered version that never changes again. Runs pin the latest saved version of each enabled rule when they start, so later edits never rewrite past results.',
        'Testing a saved version on a labeled dataset gives true and false positives and negatives. The training fixture is for building; the held-out fixture is for checking you did not just memorise the training data.',
      ],
      diagram: [['Field', 'e.g. ParentImage'], ['Operator', 'e.g. ends with'], ['Value', 'e.g. DocViewer.exe'], ['Group', 'AND / OR / NOT'], ['Version', 'Saved, immutable, pinned by runs']],
      tasks: [
        { id: 'two-conditions', text: 'Save a rule version with at least two conditions.', check: ws => ws.rules.some(r => r.versions.some(v => conds(v.rule.root) >= 2)) },
        { id: 'tested', text: 'Test a saved version on the training fixture.', check: ws => evals(ws).some(e => e.datasetId === 'fx-train') },
      ],
      hints: ['In Detection Studio press "+ Condition".', 'Choose ParentImage, "ends with" and type DocViewer.exe.', 'Press "Save as v…", then pick that version under Rule test and press Run test.'],
      expected: 'The test shows a confusion matrix and the result is recorded for coverage.',
      trouble: 'Drafts can be tested but are not recorded. Save a version first.',
      quiz: [
        { q: 'Image ends with "ExampleApp.exe" AND ParentImage ends with "DocViewer.exe". The event’s parent is SoftwareCenter.exe. Result?', options: ['true', 'false', 'unknown'], answer: 1, why: 'One part is false, so AND is false.' },
        { q: 'You edit a rule after a run started. What happens to that run’s alerts?', options: ['They are recomputed', 'They keep the version pinned at start', 'They are deleted', 'They switch to the draft'], answer: 1, why: 'Runs pin versions so results stay explainable.' },
        { q: 'Why test on a held-out fixture too?', options: ['It is bigger', 'To check the rule is not tuned only to the training examples', 'It has no labels', 'It is faster'], answer: 1, why: 'Held-out data guards against overfitting.' },
      ],
    },
    {
      id: 'false-positives', n: 7, title: 'Reduce false positives',
      goal: 'Use version comparison to cut false positives without losing what matters.',
      concept: [
        'The starter rule flags every start of ExampleApp.exe. The software center and users start it too, so the rule fires on benign lookalikes: false positives.',
        'Precision is TP / (TP + FP): of what the rule flagged, how much was meant to be flagged. Recall is TP / (TP + FN): of what should be flagged, how much was caught. When a denominator is zero the value is N/A, never 100%.',
        'Adding context, such as the parent process, usually raises precision. It can also lower recall, or turn some results into unknown when the context field is missing. Compare versions on the same dataset and read every number, not just one.',
        'Write down why a benign case looks similar in the rule’s false-positive notes. That note travels with the rule into alerts and reports.',
      ],
      diagram: [['v1', 'Image only: many FPs'], ['Compare', 'Same dataset, side by side'], ['v2', 'Image + ParentImage'], ['Check', 'Precision up? Recall kept? Unknowns?']],
      tasks: [
        { id: 'fewer-fp', text: 'Record tests of two versions of one rule on the same dataset where the later version has fewer false positives.', check: ws => evals(ws).some(a => evals(ws).some(b => a.ruleId === b.ruleId && a.datasetId === b.datasetId && b.version > a.version && b.fp < a.fp)) },
        { id: 'holdout', text: 'Test a saved version on the held-out fixture.', check: ws => evals(ws).some(e => e.datasetId === 'fx-holdout') },
      ],
      hints: ['Test v1 on the training fixture, then v2 on the same fixture.', 'Use Compare versions to see which events changed outcome.', 'Switch the dataset to the held-out fixture and test again.'],
      expected: 'The coverage page lists both tests; the later one has fewer FPs.',
      trouble: 'Only saved versions are recorded. The dataset must be the same for both tests.',
      quiz: [
        { q: 'A rule has TP 8, FP 2. What is its precision?', options: ['20%', '80%', '100%', 'N/A'], answer: 1, why: '8 / (8 + 2) = 80%.' },
        { q: 'A rule never fires and there are no positives in the data. What is precision?', options: ['100%', '0%', 'N/A'], answer: 2, why: 'The denominator is zero, so it is not defined.' },
        { q: 'Adding a ParentImage condition makes some results unknown. Why?', options: ['A bug', 'Some events are missing ParentImage, so the condition cannot be decided', 'The rule is disabled', 'Sigma requires it'], answer: 1, why: 'Missing data gives unknown, not false.' },
      ],
    },
    {
      id: 'investigate', n: 8, title: 'Investigate a multi-event alert',
      goal: 'Group alerts into a case, trace the evidence and write a balanced hypothesis.',
      concept: [
        'An alert means a rule matched. It does not mean an intent. Before a disposition, look at the exact record, the rule version that matched, and the activity around it.',
        'A case groups related alerts. The evidence graph joins their processes by GUID: parents, children, and parents that were never observed. Selecting a process highlights everything upstream and downstream of it.',
        'The timeline orders events in virtual time. Order in time is context, not proof of cause: two things close together may be unrelated.',
        'Write a hypothesis and at least one benign explanation you considered. A good case says what would change your mind.',
      ],
      diagram: [['Alert', 'Rule vN matched one record'], ['Case', 'Related alerts together'], ['Graph', 'Parents, children, unknowns'], ['Hypothesis', 'And benign alternatives'], ['Disposition', 'Benign, suspicious, needs more']],
      tasks: [
        { id: 'case-two', text: 'Put at least two alerts in one case.', check: ws => (ws.cases || []).some(c => c.alertRefs.length >= 2) },
        { id: 'case-reasoning', text: 'Write a hypothesis and a benign alternative in that case.', check: ws => (ws.cases || []).some(c => c.alertRefs.length >= 2 && c.hypothesis.trim() && c.alternatives.trim()) },
        { id: 'triage', text: 'Set a disposition and a note on an alert.', check: ws => ws.runs.some(r => r.alerts.some(a => a.disposition !== 'new' && a.notes.trim())) },
      ],
      hints: ['Open an alert, choose "New case from this alert", press Add to case.', 'Open another alert and add it to the same case.', 'In SOC cases, select a process in the graph to trace it.'],
      expected: 'The case shows two linked alerts, a graph and your reasoning.',
      trouble: 'No alerts? Enable a rule with a saved version and run a scenario.',
      quiz: [
        { q: 'A rule matched. What do you know for sure?', options: ['The activity was malicious', 'The record met the rule’s conditions', 'The user is compromised', 'Nothing'], answer: 1, why: 'A match is a fact about the record and the rule, not about intent.' },
        { q: 'Two events are one second apart. Did the first cause the second?', options: ['Yes', 'Not necessarily; time order is context, not proof', 'Only on the same host', 'Only if both alerted'], answer: 1, why: 'Use process links and other evidence, not timing alone.' },
        { q: 'What makes a hypothesis stronger?', options: ['Ignoring benign explanations', 'Stating benign alternatives and what would change your mind', 'More alerts', 'A higher severity'], answer: 1, why: 'Balanced reasoning avoids confirmation bias.' },
      ],
    },
    {
      id: 'missing-telemetry', n: 9, title: 'Missing telemetry and inconclusive results',
      goal: 'Recognise when data is missing and report it as inconclusive, not as clean.',
      concept: [
        'Real telemetry has gaps: a field is not collected, a log is dropped, a sensor starts late. The dropout setting removes fields at random so you can practise this.',
        'When a condition needs a field that is missing, its result is unknown. AND is false if any part is false; otherwise unknown if any part is unknown. OR is true if any part is true; otherwise unknown if any part is unknown. NOT keeps unknown. "exists" is always true or false.',
        'Unknown results are counted as inconclusive and kept out of precision and recall. They are never turned into a negative. A run with many inconclusive results has not shown that nothing happened; it has shown that you could not tell.',
        'In a report, say how many results were inconclusive and why.',
      ],
      diagram: [['Field missing', 'ParentImage not in record'], ['Condition', '? unknown'], ['AND', 'false if any false, else unknown'], ['Metrics', 'Inconclusive, kept separate'], ['Report', 'Say what you could not decide']],
      tasks: [
        { id: 'dropout-run', text: 'Run a scenario with telemetry dropout of 20% or more.', check: ws => ws.runs.some(r => r.events.length && r.scenarioSnapshot && (r.scenarioSnapshot.settings.dropout || 0) >= 20) },
        { id: 'inconclusive-test', text: 'Record a rule test that has inconclusive results.', check: ws => evals(ws).some(e => e.incPos + e.incNeg > 0) },
        { id: 'explain', manual: true, text: 'In your own words (for example in a case note), explain why inconclusive is not the same as clean. Mark done when written.' },
      ],
      hints: ['Select no card in Scenario Studio to see scenario settings, and set dropout to 20.', 'Or use the Multi-stage SOC exercise template, which already has 20% dropout.', 'Test a version that uses ParentImage: missing values show as inconclusive.'],
      expected: 'The test result shows a non-zero inconclusive count.',
      trouble: 'A rule that only uses Image rarely becomes unknown, because dropout removes ParentImage from process events.',
      quiz: [
        { q: 'false AND unknown = ?', options: ['true', 'false', 'unknown'], answer: 1, why: 'Any false part makes AND false.' },
        { q: 'true AND unknown = ?', options: ['true', 'false', 'unknown'], answer: 2, why: 'It could go either way, so unknown.' },
        { q: 'How are inconclusive results counted?', options: ['As true negatives', 'As false negatives', 'Separately, outside precision and recall'], answer: 2, why: 'They are reported, not hidden in the rates.' },
      ],
    },
    {
      id: 'coverage-report', n: 10, title: 'Measure coverage and communicate findings',
      goal: 'Read evidence-based coverage and export an honest report.',
      concept: [
        'The coverage page shows, per technique, what this workspace actually exercised: simulated, telemetry available, rule tested, detected, missed or inconclusive. Each state comes from runs, alerts and recorded tests, with counts and their scope. There is no single coverage percentage, on purpose.',
        'A report is for someone who was not there. It needs the scope, the exact rule versions, the source records behind each claim, what was inconclusive, and the limitations.',
        'Every PURPLELAB report is watermarked as synthetic training data and can redact user names and host names before you share it.',
      ],
      diagram: [['Evidence', 'Runs, alerts, tests'], ['Coverage', 'States with counts'], ['Report', 'Scope, versions, sources'], ['Redact', 'Users and hosts'], ['Share', 'Watermarked as synthetic']],
      tasks: [
        { id: 'coverage', text: 'Open the coverage page and review a technique.', check: ws => p(ws, 'viewedCoverage') },
        { id: 'report', text: 'Export a report from the Reports page.', check: ws => p(ws, 'reportExported') },
      ],
      hints: ['Click a technique cell on the Coverage page to see its evidence.', 'On Reports choose a scope, check the preview, then Download or Copy.'],
      expected: 'A report file with the synthetic-data watermark.',
      trouble: 'If downloads are blocked here, use Copy and paste the HTML into a file.',
      quiz: [
        { q: 'Why is there no single coverage percentage?', options: ['It is hard to compute', 'It would hide what was actually tested and on what data', 'ATT&CK forbids it', 'It is always 100%'], answer: 1, why: 'Counts with their scope are honest; a percentage invites over-reading.' },
        { q: 'A technique shows "detected". What does that mean here?', options: ['Real attacks using it will be caught', 'At least one modeled event for it raised an alert in a run', 'A rule is tagged with it', 'It is in the catalogue'], answer: 1, why: 'It is a statement about this workspace’s synthetic runs.' },
        { q: 'Which belongs in a shareable report?', options: ['Only the successes', 'Scope, rule versions, source records, inconclusive results and limitations', 'Raw data without labels', 'Nothing about the method'], answer: 1, why: 'A reader must be able to check every claim.' },
      ],
    },
    {
      id: 'import-safely', n: 11, title: 'Import authorized lab Sysmon data (optional)',
      goal: 'Bring exported lab logs in read-only, with scope confirmation, redaction and honest provenance, and compare them with simulated data.',
      concept: [
        'Simulated telemetry is clean by design. Real logs are messier: fields are missing, event types you do not model appear, and records repeat. Practicing on exported lab data closes that gap, but only if it is done carefully.',
        'PURPLELAB never collects logs itself. It reads a file that you export and choose: JSON or NDJSON (for example from Winlogbeat), CSV, or the XML that Event Viewer or wevtutil writes. Binary .evtx files are not read. The file is parsed with strict limits on size, records, columns and nesting, and XML with a document type, entity declarations or processing instructions is refused outright, because those features can make a parser read other files or expand a few bytes into gigabytes.',
        'Before an authorized import is saved you confirm three things: that you own the data or are allowed to use it, that it is an exported file and not a live connection, and that you have looked at the redaction preview. Command lines are dropped by default, because they often hold passwords, tokens and personal paths. User names are masked by default, and you can mask host names and any other terms you list.',
        'Every imported record keeps its provenance. Replayed fixtures are marked "replay", your own files "authorized import", and neither is ever called synthetic. Reports that include imported data carry a different watermark and say that the results are a training exercise. Imported runs do not change technique coverage, because a file has no ground truth unless it carries labels.',
      ],
      diagram: [['Export', 'You export a lab log to a file'], ['Choose', 'File picker only; nothing is fetched'], ['Check', 'Limits, safe parsing, dedupe'], ['Redact', 'Preview, then confirm scope'], ['Compare', 'Same rules, honest provenance']],
      tasks: [
        { id: 'imp-replay', text: 'Replay one of the bundled fixture files on the Lab and import page.', check: ws => ws.runs.some(r => r.kind === 'import' && r.source && r.source.provenance === 'replay') },
        { id: 'imp-compare', text: 'Record a rule test on an imported dataset (Detection Studio, choose the imported run as the dataset).', check: ws => evals(ws).some(e => ws.runs.some(r => r.kind === 'import' && r.id === e.datasetId)) },
        { id: 'imp-redact', manual: true, text: 'Open the redaction preview for a fixture and compare the before and after columns. Mark this done when you can say which fields were removed or masked and why.' },
      ],
      hints: ['Open "Lab and import" from the left menu.', 'Under "Bundled fixtures", pick the CSV fixture: it carries labels, so you get precision and recall.', 'In Detection Studio, the dataset list includes imported runs that have labels.'],
      expected: 'An imported run appears in Telemetry with a "replay" provenance banner, and a rule test on it is recorded.',
      trouble: 'If the import is refused, the message names the limit or the XML feature that was rejected. Fixtures never need the scope confirmation, because they are synthetic replays.',
      quiz: [
        { q: 'Why is an XML file with a DOCTYPE refused?', options: ['It is too old', 'Document type declarations can define entities that read other files or expand without limit', 'Sysmon never writes XML', 'It is slower'], answer: 1, why: 'Refusing DTDs removes external entity and entity expansion attacks entirely.' },
        { q: 'Which field is dropped by default during import?', options: ['Image', 'EventID', 'CommandLine', 'Host'], answer: 2, why: 'Command lines often contain secrets and personal data.' },
        { q: 'What provenance does a record from your own exported log get?', options: ['synthetic', 'replay', 'authorized_import', 'none'], answer: 2, why: 'Imported data is never presented as synthetic.' },
        { q: 'Why don\'t imported runs change the coverage matrix?', options: ['A bug', 'A file has no ground truth about techniques unless it is labeled, and labels are not technique proof', 'Coverage is disabled', 'Imports are too small'], answer: 1, why: 'Coverage is built from modeled cards, where the technique is known by construction.' },
      ],
    },
    {
      id: 'capstone', n: 12, title: 'Capstone: your own exercise',
      goal: 'Design a scenario, detect it, investigate it and report on it on your own.',
      concept: [
        'Put everything together without step-by-step guidance. Build your own scenario with at least two technique cards and some benign activity, choose a seed, and run it to the end.',
        'Write a new rule (not the starter), save a version and test it on labeled data. Group the alerts it raises into a case, trace the evidence, write a hypothesis, the benign alternatives you considered and a recommendation, and close the case.',
        'Finish by exporting a report scoped to that case, with user names redacted. Read it as if you were the person receiving it.',
      ],
      diagram: [['Design', 'Your scenario'], ['Detect', 'Your rule, tested'], ['Investigate', 'Your case, closed'], ['Report', 'Scoped to the case']],
      tasks: [
        { id: 'cap-scenario', text: 'A scenario of yours (not the beginner one) with at least two technique cards, saved and run to completion.', check: ws => ws.scenarios.some(s => s.id !== 'sc-beginner' && s.savedAt && techCards(s) >= 2 && ws.runs.some(r => r.scenarioId === s.id && r.status === 'done')) },
        { id: 'cap-rule', text: 'A rule other than the starter, with a saved version that has been tested.', check: ws => ws.rules.some(r => r.id !== 'rule-starter' && r.versions.length && evals(ws).some(e => e.ruleId === r.id)) },
        { id: 'cap-case', text: 'A closed case with a hypothesis, alternatives and a recommendation.', check: ws => (ws.cases || []).some(c => c.status === 'closed' && c.alertRefs.length && c.hypothesis.trim() && c.alternatives.trim() && c.recommendation.trim()) },
        { id: 'cap-report', text: 'A report exported with a case as its scope.', check: ws => p(ws, 'reportExportedCase') },
      ],
      hints: ['Start from a template if you like, then change it so it is yours.', 'Tag the rule with the techniques it is meant for.', 'The Reports page lets you pick a case as the scope.'],
      expected: 'All four parts are present in your workspace.',
      trouble: 'Each part is checked from what is saved, so the order does not matter.',
      quiz: [
        { q: 'Which is the most honest summary of a capstone result?', options: ['"We detect T1082."', '"On our synthetic scenario (seed 42), rule X v2 alerted on 4 of 4 modeled events; 2 results were inconclusive."', '"Coverage 100%."', '"No threats found."'], answer: 1, why: 'Scope, version, counts and unknowns.' },
        { q: 'Where should the benign explanations go?', options: ['Nowhere', 'In the case and the report', 'Only in your head', 'In the rule title'], answer: 1, why: 'Readers need to see what you ruled out and why.' },
        { q: 'What does the synthetic watermark protect against?', options: ['Nothing', 'Someone mistaking training results for real telemetry', 'Copying', 'Viruses'], answer: 1, why: 'It keeps simulated evidence from being presented as real.' },
      ],
    },
  ];
  const LOCKED = [];

  function lessonState(ws, lesson) {
    const rec = (ws.academy && ws.academy.lessons[lesson.id]) || { manual: [], quizAttempts: [], hints: 0 };
    const tasks = lesson.tasks.map(t => ({ id: t.id, text: t.text, manual: !!t.manual, done: t.manual ? rec.manual.includes(t.id) : !!t.check(ws) }));
    const best = rec.quizAttempts.reduce((m, a) => Math.max(m, a.score), -1);
    const passMark = lesson.quiz.length - 1;
    const quizPassed = best >= passMark;
    return { tasks, tasksDone: tasks.filter(t => t.done).length, best: best < 0 ? null : best, attempts: rec.quizAttempts.length, passMark, quizPassed, hints: rec.hints || 0,
      done: tasks.every(t => t.done) && quizPassed };
  }
  function gradeQuiz(lesson, answers) {
    if (!Array.isArray(answers) || answers.length !== lesson.quiz.length) throw new Error('Answer every question.');
    const results = lesson.quiz.map((q, i) => ({ correct: answers[i] === q.answer, answer: q.answer, why: q.why }));
    return { score: results.filter(r => r.correct).length, total: lesson.quiz.length, results };
  }
  const words = l => l.concept.join(' ').split(/\s+/).length;

  const api = { LESSONS, LOCKED, lessonState, gradeQuiz, words };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PLAcademy = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
