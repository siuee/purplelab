/* PURPLELAB domain engine: fixed registry, validator, seeded scheduler,
 * three-valued rule evaluator, metrics and workspace import checks.
 * Pure logic: no DOM, no network, no eval, no host access. Works in Node (tests) and the browser. */
(function (root) {
  'use strict';

  const SCHEMA = 'purplelab.workspace';
  const SCHEMA_VERSION = 4;
  const LIMITS = {
    maxNodes: 100, maxEvents: 10000, maxEventsPerNode: 200, maxDuration: 3600,
    maxLabel: 60, maxValue: 200, maxConds: 30, maxDepth: 4, maxBackground: 500,
    maxDropout: 50, maxImportBytes: 8 * 1024 * 1024, maxRuns: 20, maxRules: 50, maxScenarios: 30,
  };
  const VIRTUAL_START = Date.UTC(2026, 0, 5, 9, 0, 0);

  class PLError extends Error { constructor(errors) { super(errors.join(' ')); this.errors = errors; } }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const HOSTS = [
    { id: 'LAB-WS01', role: 'Fictional training workstation' },
    { id: 'LAB-WS02', role: 'Fictional training workstation' },
    { id: 'LAB-SRV01', role: 'Fictional file server' },
  ];
  const HOST_IDS = HOSTS.map(h => h.id);

  const ATTACK = {
    note: 'Teaching subset of MITRE ATT&CK Enterprise. IDs and names copied for offline use; verify against a pinned STIX release before relying on them. Mappings from node cards are pedagogical, not proof of a technique.',
    techniques: [
      { id: 'T1082', name: 'System Information Discovery', tactics: ['Discovery'], platforms: ['Windows', 'Linux', 'macOS'] },
      { id: 'T1057', name: 'Process Discovery', tactics: ['Discovery'], platforms: ['Windows', 'Linux', 'macOS'] },
      { id: 'T1083', name: 'File and Directory Discovery', tactics: ['Discovery'], platforms: ['Windows', 'Linux', 'macOS'] },
      { id: 'T1059', name: 'Command and Scripting Interpreter', tactics: ['Execution'], platforms: ['Windows', 'Linux', 'macOS'], note: 'Modeled as an abstract launch event only. No interpreter content exists in this app.' },
      { id: 'T1074', name: 'Data Staged', tactics: ['Collection'], platforms: ['Windows', 'Linux', 'macOS'], note: 'Pedagogical mapping for fictional file-creation records.' },
    ],
  };
  ATTACK.techniques.forEach(t => { t.url = 'https://attack.mitre.org/techniques/' + t.id + '/'; });

  // Fixed node registry. Nodes accept typed parameters only; nothing here can execute anything.
  const KINDS = {
    start: { label: 'Start', group: 'Flow', emits: false, desc: 'Entry point of the scenario. Emits no events.' },
    end: { label: 'End', group: 'Flow', emits: false, desc: 'End of the scenario. Emits no events.' },
    benign_activity: { label: 'Benign activity', group: 'Benign', emits: true, eventId: 1, attack: null, def: { eventCount: 4, durationSec: 60 },
      desc: 'Normal fictional software activity that looks similar to the modeled behavior. These are the benign lookalikes your rule must not flag.',
      expected: ['Image', 'ParentImage', 'User', 'IntegrityLevel', 'Activity'],
      notes: 'The same program (ExampleApp.exe) also starts here, launched by the software center or by the user. A rule on Image alone will flag these.' },
    discovery_sysinfo: { label: 'System info discovery model', group: 'Discovery', emits: true, eventId: 1, attack: 'T1082', def: { eventCount: 2, durationSec: 30 },
      desc: 'Modeled inventory activity: ExampleApp.exe started by a document viewer. Inert record only.',
      expected: ['Image', 'ParentImage', 'User', 'IntegrityLevel', 'Activity'],
      notes: 'The unusual part is the parent process, not the program itself.' },
    discovery_process: { label: 'Process discovery model', group: 'Discovery', emits: true, eventId: 1, attack: 'T1057', def: { eventCount: 2, durationSec: 30 },
      desc: 'Modeled process listing: a fictional TaskLister.exe started from the modeled ExampleApp process.',
      expected: ['Image', 'ParentImage', 'User', 'IntegrityLevel', 'Activity'],
      notes: 'Follow ParentProcessGuid to see the chain back to the document viewer.' },
    discovery_files: { label: 'File discovery model', group: 'Discovery', emits: true, eventId: 1, attack: 'T1083', def: { eventCount: 2, durationSec: 30 },
      desc: 'Modeled directory browsing: a fictional FileBrowser.exe started from the modeled chain.',
      expected: ['Image', 'ParentImage', 'User', 'IntegrityLevel', 'Activity'], notes: 'A generic process event alone does not establish a technique.' },
    interpreter_model: { label: 'Interpreter launch model', group: 'Execution model', emits: true, eventId: 1, attack: 'T1059', def: { eventCount: 1, durationSec: 20 },
      desc: 'Abstract event: a fictional ScriptHost.exe starts. No script or command content is modeled.',
      expected: ['Image', 'ParentImage', 'User', 'IntegrityLevel', 'Activity'], notes: 'This card is a placeholder for a concept. It carries no content to run.' },
    file_activity: { label: 'File activity model', group: 'Telemetry model', emits: true, eventId: 11, attack: 'T1074', def: { eventCount: 2, durationSec: 30 },
      desc: 'Fictional file-creation records (Sysmon-like event 11) in a staging folder.',
      expected: ['Image', 'TargetFilename', 'User'], notes: 'Benign background traffic also creates cache files. Compare the folders.' },
    dns_activity: { label: 'DNS activity model', group: 'Telemetry model', emits: true, eventId: 22, attack: null, def: { eventCount: 2, durationSec: 30 },
      desc: 'Fictional name lookups (Sysmon-like event 22) for a .invalid domain that cannot resolve anywhere.',
      expected: ['Image', 'QueryName', 'User'], notes: 'No technique mapping: a DNS lookup on its own proves nothing.' },
    registry_observation: { label: 'Registry observation model', group: 'Telemetry model', emits: true, eventId: 13, attack: null, def: { eventCount: 4, durationSec: 40 },
      desc: 'Prewritten, fictional registry value records (Sysmon-like event 13). Nothing touches a real registry. About half are normal updater writes.',
      expected: ['Image', 'TargetObject', 'Details', 'User'],
      notes: 'Compare which program wrote the value and under which key. Registry telemetry needs context before it means anything.' },
    delay: { label: 'Delay', group: 'Flow', emits: false, def: { durationSec: 30 }, desc: 'Advances the virtual clock without emitting events.' },
    checkpoint: { label: 'Detection checkpoint', group: 'Flow', emits: false, def: { durationSec: 5 }, desc: 'Marks a point where you check which alerts have fired so far. Emits no events.' },
  };

  const FIELDS = {
    EventID: { desc: 'Sysmon-like event type: 1 process creation, 3 network connection (imported data only), 11 file creation, 13 registry value set, 22 DNS query.', numeric: true },
    Host: { desc: 'Fictional host that recorded the event.' },
    Image: { desc: 'Full path of the program that started (or that performed the action).' },
    ParentImage: { desc: 'Program that started this process. Missing when the telemetry dropout model removes it.' },
    User: { desc: 'Fictional account the process ran as.' },
    IntegrityLevel: { desc: 'Windows integrity level label (fictional).' },
    Activity: { desc: 'Plain-language description of the modeled activity. Teaching aid, not a real Sysmon field.' },
    TargetFilename: { desc: 'File path created (event 11).' },
    QueryName: { desc: 'Name looked up (event 22). Fictional .invalid domains only.' },
    TargetObject: { desc: 'Registry key and value name that was set (event 13). Fictional keys only.' },
    Details: { desc: 'Data written to the registry value (event 13). Fictional text.' },
    ProcessGuid: { desc: 'Stable identifier of the process. Better than PID for correlation.' },
    ParentProcessGuid: { desc: 'Stable identifier of the parent process.' },
    CommandLine: { desc: 'Command line recorded for a process start. Only present in imported data, and dropped by default during import because it often holds secrets or personal data.' },
    DestinationHostname: { desc: 'Remote host name of a network connection (event 3). Imported data only.' },
    DestinationIp: { desc: 'Remote address of a network connection (event 3). Imported data only.' },
    DestinationPort: { desc: 'Remote port of a network connection (event 3). Imported data only.', numeric: true },
    Protocol: { desc: 'Network protocol of a connection (event 3). Imported data only.' },
    Initiated: { desc: 'Whether the local process started the connection (event 3). Imported data only.' },
  };
  const OPERATORS = {
    equals: 'equals', contains: 'contains', startswith: 'starts with', endswith: 'ends with', exists: 'exists',
    gt: '>', gte: '≥', lt: '<', lte: '≤',
  };
  const NUMERIC_OPS = ['gt', 'gte', 'lt', 'lte'];
  const EVENT_TYPES = { 1: 'Process creation', 3: 'Network connection', 11: 'File creation', 13: 'Registry value set', 22: 'DNS query' };
  const RUN_KINDS = ['simulation', 'import'];
  const PROVENANCE = ['synthetic', 'replay', 'authorized_import'];
  const SEVERITIES = ['informational', 'low', 'medium', 'high'];
  const DISPOSITIONS = ['new', 'needs investigation', 'benign', 'suspicious', 'insufficient evidence'];

  // ---------- helpers ----------
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const ID_RE = /^[A-Za-z0-9_:.-]{1,64}$/;
  const clip = (s, n) => String(s).slice(0, n);

  // ---------- scenario ----------
  function newNode(kind, id, x, y, host) {
    const k = KINDS[kind];
    const d = k.def || {};
    return { id, kind, x, y, params: { label: k.label, host: host || 'LAB-WS01', eventCount: k.emits ? d.eventCount : 0, durationSec: d.durationSec || 1 } };
  }

  function validateScenario(sc) {
    const errors = [], warnings = [];
    if (!isObj(sc)) return { ok: false, errors: ['Scenario is not an object.'], warnings, order: [] };
    if (typeof sc.title !== 'string' || !sc.title.trim() || sc.title.length > 80) errors.push('Title must be 1 to 80 characters.');
    if (!isInt(sc.seed, 0, 2147483647)) errors.push('Seed must be a whole number from 0 to 2147483647.');
    const st = isObj(sc.settings) ? sc.settings : {};
    if (!isInt(st.background || 0, 0, LIMITS.maxBackground)) errors.push('Background events must be 0 to ' + LIMITS.maxBackground + '.');
    if (!isInt(st.dropout || 0, 0, LIMITS.maxDropout)) errors.push('Telemetry dropout must be 0 to ' + LIMITS.maxDropout + '%.');
    const nodes = Array.isArray(sc.nodes) ? sc.nodes : null, edges = Array.isArray(sc.edges) ? sc.edges : null;
    if (!nodes || !edges) { errors.push('Scenario needs node and edge lists.'); return { ok: false, errors, warnings, order: [] }; }
    if (nodes.length > LIMITS.maxNodes) errors.push('Too many nodes: ' + nodes.length + ' (limit ' + LIMITS.maxNodes + ').');
    const byId = new Map();
    let starts = 0, ends = 0, budget = st.background || 0;
    for (const n of nodes) {
      if (!isObj(n) || typeof n.id !== 'string' || !ID_RE.test(n.id)) { errors.push('A node has an invalid id.'); continue; }
      if (byId.has(n.id)) { errors.push('Duplicate node id ' + n.id + '.'); continue; }
      byId.set(n.id, n);
      const k = Object.prototype.hasOwnProperty.call(KINDS, n.kind) ? KINDS[n.kind] : null;
      if (!k) { errors.push('Unknown node kind "' + clip(n.kind, 40) + '" is not in the fixed registry, so it was rejected.'); continue; }
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) errors.push('Node ' + n.id + ' has no position.');
      const p = n.params;
      const name = isObj(p) && typeof p.label === 'string' ? p.label : n.id;
      if (!isObj(p)) { errors.push('Node ' + n.id + ' has no parameters.'); continue; }
      const extra = Object.keys(p).filter(x => !['label', 'host', 'eventCount', 'durationSec'].includes(x));
      if (extra.length) errors.push('"' + clip(name, 40) + '" has unsupported parameters: ' + extra.map(x => clip(x, 20)).join(', ') + '.');
      if (typeof p.label !== 'string' || !p.label.trim() || p.label.length > LIMITS.maxLabel) errors.push('Node label must be 1 to ' + LIMITS.maxLabel + ' characters.');
      if (!HOST_IDS.includes(p.host)) errors.push('"' + clip(name, 40) + '" uses a host that is not a fictional lab host.');
      if (!isInt(p.durationSec, 1, LIMITS.maxDuration)) errors.push('"' + clip(name, 40) + '" duration must be 1 to ' + LIMITS.maxDuration + ' seconds.');
      if (k.emits) {
        if (!isInt(p.eventCount, 1, LIMITS.maxEventsPerNode)) errors.push('"' + clip(name, 40) + '" event count must be 1 to ' + LIMITS.maxEventsPerNode + '.');
        else budget += p.eventCount;
      } else if (p.eventCount !== 0) errors.push('"' + clip(name, 40) + '" cannot emit events.');
      if (n.kind === 'start') starts++;
      if (n.kind === 'end') ends++;
    }
    if (starts !== 1) errors.push('The scenario needs exactly one Start card (found ' + starts + ').');
    if (ends !== 1) errors.push('The scenario needs exactly one End card (found ' + ends + ').');
    if (budget > LIMITS.maxEvents) errors.push('Event budget exceeded: ' + budget + ' events planned (limit ' + LIMITS.maxEvents + ').');
    const out = new Map(), indeg = new Map(), seen = new Set();
    for (const id of byId.keys()) { out.set(id, []); indeg.set(id, 0); }
    for (const e of edges) {
      if (!isObj(e) || !byId.has(e.from) || !byId.has(e.to)) { errors.push('A connection points to a missing card.'); continue; }
      const key = e.from + '>' + e.to;
      if (e.from === e.to) { errors.push('A card cannot connect to itself.'); continue; }
      if (seen.has(key)) { errors.push('Duplicate connection.'); continue; }
      seen.add(key);
      if (byId.get(e.from).kind === 'end') errors.push('End cannot have outgoing connections.');
      if (byId.get(e.to).kind === 'start') errors.push('Start cannot have incoming connections.');
      out.get(e.from).push(e.to); indeg.set(e.to, indeg.get(e.to) + 1);
    }
    const order = topoOrder(nodes.filter(n => byId.get(n.id) === n).map(n => n.id), out, indeg);
    if (order.length < byId.size) {
      const stuck = [...byId.keys()].filter(id => !order.includes(id)).map(id => labelOf(byId.get(id)));
      errors.push('Cycle detected between: ' + stuck.slice(0, 6).join(', ') + '. Connections set order, so they must not loop.');
    }
    const startNode = nodes.find(n => n && n.kind === 'start'), endNode = nodes.find(n => n && n.kind === 'end');
    if (startNode && endNode && !errors.some(e => e.startsWith('Cycle'))) {
      const fwd = reach(startNode.id, out);
      const rev = new Map(); for (const id of byId.keys()) rev.set(id, []);
      for (const [f, ts] of out) for (const t of ts) rev.get(t).push(f);
      const back = reach(endNode.id, rev);
      for (const [id, n] of byId) {
        if (!fwd.has(id)) errors.push('"' + clip(labelOf(n), 40) + '" is not reachable from Start.');
        else if (!back.has(id)) errors.push('"' + clip(labelOf(n), 40) + '" does not lead to End.');
      }
    }
    if (!errors.length && budget === 0) warnings.push('This scenario emits no events.');
    return { ok: errors.length === 0, errors, warnings, order, budget };
  }
  function labelOf(n) { return isObj(n.params) && typeof n.params.label === 'string' ? n.params.label : n.id; }
  function reach(from, adj) { const s = new Set([from]), q = [from]; while (q.length) for (const t of adj.get(q.shift()) || []) if (!s.has(t)) { s.add(t); q.push(t); } return s; }
  // Kahn's algorithm; ties broken by the order cards appear in the scenario, so output is deterministic.
  function topoOrder(ids, out, indeg) {
    const deg = new Map(indeg), pos = new Map(ids.map((id, i) => [id, i])), ready = ids.filter(id => deg.get(id) === 0), order = [];
    while (ready.length) {
      ready.sort((a, b) => pos.get(a) - pos.get(b));
      const id = ready.shift(); order.push(id);
      for (const t of out.get(id)) { deg.set(t, deg.get(t) - 1); if (deg.get(t) === 0) ready.push(t); }
    }
    return order;
  }

  // ---------- synthetic event templates (inert data only) ----------
  const P = {
    app: 'C:\\Lab\\ExampleApp.exe', viewer: 'C:\\Lab\\DocViewer.exe', center: 'C:\\Lab\\SoftwareCenter.exe', explorer: 'C:\\Lab\\Explorer.exe',
    updater: 'C:\\Lab\\Updater\\ExampleAppUpdater.exe', notepad: 'C:\\Lab\\Notepad.exe', lister: 'C:\\Lab\\TaskLister.exe',
    browser: 'C:\\Lab\\FileBrowser.exe', script: 'C:\\Lab\\ScriptHost.exe',
  };
  function proc(image, parentImage, user, activity, integrity) {
    return { event_id: 1, fields: { Image: image, ParentImage: parentImage, User: user, IntegrityLevel: integrity || 'Medium', Activity: activity } };
  }
  function makeEvent(kind, host, rnd, ctx) {
    const g = () => 'lab-' + host + '-p' + (ctx.guid++);
    const parentGuid = name => 'lab-' + host + '-' + name;
    let e, guid = g(), parent, label;
    switch (kind) {
      case 'benign_activity':
      case '_background': {
        const pick = Math.floor(rnd() * (kind === '_background' ? 7 : 4));
        label = 'benign';
        if (pick === 0) { e = proc(P.app, P.center, 'LAB\\svc-software', 'Scheduled inventory refresh by the software center (benign)', 'System'); parent = parentGuid('softwarecenter'); }
        else if (pick === 1) { e = proc(P.app, P.explorer, 'LAB\\trainee', 'User opened ExampleApp from the desktop (benign)'); parent = parentGuid('explorer'); }
        else if (pick === 2) { e = proc(P.updater, P.center, 'LAB\\svc-software', 'Updater checks its version (benign)', 'System'); parent = parentGuid('softwarecenter'); }
        else if (pick === 3) { e = proc(P.notepad, P.explorer, 'LAB\\trainee', 'User opened a text editor (benign)'); parent = parentGuid('explorer'); }
        else if (pick === 4) { e = { event_id: 22, fields: { Image: P.updater, QueryName: 'updates.example-lab.invalid', User: 'LAB\\svc-software', Activity: 'Updater looks up its update server (benign)' } }; guid = parentGuid('updater'); parent = parentGuid('softwarecenter'); }
        else if (pick === 5) { e = { event_id: 11, fields: { Image: P.updater, TargetFilename: 'C:\\Lab\\Cache\\update-' + (ctx.file++) + '.tmp', User: 'LAB\\svc-software', Activity: 'Updater writes a cache file (benign)' } }; guid = parentGuid('updater'); parent = parentGuid('softwarecenter'); }
        else { e = proc(P.app, P.center, 'LAB\\svc-software', 'Software center launches ExampleApp for licensing check (benign)', 'System'); parent = parentGuid('softwarecenter'); }
        break;
      }
      case 'discovery_sysinfo':
        e = proc(P.app, P.viewer, 'LAB\\trainee', 'Modeled system information inventory started from a document viewer');
        parent = parentGuid('docviewer'); ctx.chain[host] = { guid, image: P.app }; label = 'suspicious'; break;
      case 'interpreter_model':
        e = proc(P.script, P.viewer, 'LAB\\trainee', 'Abstract interpreter launch (no content modeled)');
        parent = parentGuid('docviewer'); ctx.chain[host] = { guid, image: P.script }; label = 'suspicious'; break;
      case 'discovery_process':
      case 'discovery_files': {
        const c = ctx.chain[host];
        const img = kind === 'discovery_process' ? P.lister : P.browser;
        e = proc(img, c ? c.image : P.viewer, 'LAB\\trainee', kind === 'discovery_process' ? 'Modeled process listing' : 'Modeled directory browsing');
        parent = c ? c.guid : parentGuid('docviewer'); label = 'suspicious'; break;
      }
      case 'file_activity': {
        const c = ctx.chain[host];
        e = { event_id: 11, fields: { Image: c ? c.image : P.app, TargetFilename: 'C:\\Lab\\Staging\\inventory-' + (ctx.file++) + '.tmp', User: 'LAB\\trainee', Activity: 'Modeled staging of a fictional inventory file' } };
        guid = c ? c.guid : guid; parent = c ? parentGuid('docviewer') : parentGuid('docviewer'); label = 'suspicious'; break;
      }
      case 'registry_observation': {
        const c = ctx.chain[host];
        if (rnd() < 0.5) {
          e = { event_id: 13, fields: { Image: P.updater, TargetObject: 'HKLM\\SOFTWARE\\ExampleApp\\Version', Details: 'fictional version 4.' + (ctx.file++), User: 'LAB\\svc-software', Activity: 'Updater records its version (benign)' } };
          guid = parentGuid('updater'); parent = parentGuid('softwarecenter'); label = 'benign';
        } else {
          e = { event_id: 13, fields: { Image: c ? c.image : P.app, TargetObject: 'HKCU\\SOFTWARE\\ExampleLab\\Inventory\\LastRun', Details: 'fictional marker ' + (ctx.file++), User: 'LAB\\trainee', Activity: 'Modeled program records when it last ran inventory' } };
          guid = c ? c.guid : guid; parent = parentGuid('docviewer'); label = 'suspicious';
        }
        break;
      }
      case 'dns_activity': {
        const c = ctx.chain[host];
        e = { event_id: 22, fields: { Image: c ? c.image : P.app, QueryName: 'inventory-sink.example-lab.invalid', User: 'LAB\\trainee', Activity: 'Modeled lookup of a fictional collection server' } };
        guid = c ? c.guid : guid; parent = parentGuid('docviewer'); label = 'suspicious'; break;
      }
      default: throw new PLError(['No template for ' + kind]);
    }
    return { event_id: e.event_id, fields: e.fields, process_guid: guid, parent_guid: parent, label };
  }

  // Builds the full deterministic run plan. Same scenario + seed => same logical events.
  function generateRun(sc, runId) {
    const v = validateScenario(sc);
    if (!v.ok) throw new PLError(v.errors);
    const rnd = mulberry32(sc.seed);
    const byId = new Map(sc.nodes.map(n => [n.id, n]));
    const st = sc.settings || {};
    const ctx = { guid: 1, file: 1, chain: {} };
    const raw = [], slots = [];
    let t = 0, k = 0;
    for (const id of v.order) {
      const n = byId.get(id), kd = KINDS[n.kind], dur = n.params.durationSec * 1000, s0 = t;
      if (kd.emits) {
        const c = n.params.eventCount;
        for (let i = 0; i < c; i++) {
          const off = s0 + Math.floor((i + rnd() * 0.9) * dur / c);
          raw.push(Object.assign({ off, k: k++, node_id: n.id }, makeEvent(n.kind, n.params.host, rnd, ctx)));
        }
      }
      t += dur;
      slots.push({ nodeId: n.id, start: s0, end: t });
    }
    const total = Math.max(t, 1000);
    for (let i = 0; i < (st.background || 0); i++) {
      const off = Math.floor(rnd() * total), host = HOST_IDS[Math.floor(rnd() * HOST_IDS.length)];
      raw.push(Object.assign({ off, k: k++, node_id: null }, makeEvent('_background', host, rnd, ctx), { host }));
    }
    raw.sort((a, b) => a.off - b.off || a.k - b.k);
    const events = [], labels = {};
    raw.forEach((r, i) => {
      const host = r.host || byId.get(r.node_id).params.host;
      const fields = Object.assign({}, r.fields);
      const warnings = [];
      if (st.dropout && rnd() * 100 < st.dropout) {
        const drop = r.event_id === 1 ? 'ParentImage' : 'Image';
        delete fields[drop];
        warnings.push(drop + ' missing: removed by the telemetry dropout model.');
      }
      const id = runId + ':e' + (i + 1);
      const ts = new Date(VIRTUAL_START + r.off).toISOString();
      const rec = Object.assign({ Provider: 'Synthetic-Sysmon', EventID: r.event_id, Computer: host, UtcTime: ts, ProcessGuid: r.process_guid, ParentProcessGuid: r.parent_guid }, fields,
        { _note: 'Synthetic training record. Not a real Windows event.' });
      events.push({
        id, run_id: runId, seq: i + 1, offset: r.off, node_id: r.node_id, source: 'simulation', provider: 'Synthetic-Sysmon',
        event_id: r.event_id, timestamp: ts, host, process_guid: r.process_guid, parent_guid: r.parent_guid,
        fields, raw: JSON.stringify(rec, null, 2), provenance: 'synthetic', warnings,
      });
      labels[id] = r.label;
    });
    return { events, labels, slots, totalMs: total, order: v.order };
  }

  // ---------- rules: typed AST, three-valued logic ----------
  const T = 'T', F = 'F', U = 'U';
  const not3 = r => (r === T ? F : r === F ? T : U);
  function and3(rs) { if (!rs.length) return U; if (rs.includes(F)) return F; if (rs.includes(U)) return U; return T; }
  function or3(rs) { if (!rs.length) return U; if (rs.includes(T)) return T; if (rs.includes(U)) return U; return F; }

  function getField(ev, f) {
    if (f === 'EventID') return ev.event_id;
    if (f === 'Host') return ev.host;
    if (f === 'ProcessGuid') return ev.process_guid;
    if (f === 'ParentProcessGuid') return ev.parent_guid;
    return isObj(ev.fields) && Object.prototype.hasOwnProperty.call(ev.fields, f) ? ev.fields[f] : undefined;
  }
  function evalCond(c, ev) {
    const v = getField(ev, c.field);
    let r;
    if (c.op === 'exists') r = v === undefined || v === null || v === '' ? F : T;
    else if (v === undefined || v === null) r = U;
    else if (NUMERIC_OPS.includes(c.op)) {
      const a = Number(v), b = Number(c.value);
      if (String(v).trim() === '' || !Number.isFinite(a) || !Number.isFinite(b)) r = U;
      else r = (c.op === 'gt' ? a > b : c.op === 'gte' ? a >= b : c.op === 'lt' ? a < b : a <= b) ? T : F;
    } else {
      let a = String(v), b = String(c.value);
      if (!c.caseSensitive) { a = a.toLowerCase(); b = b.toLowerCase(); }
      const m = c.op === 'equals' ? a === b : c.op === 'contains' ? a.includes(b) : c.op === 'startswith' ? a.startsWith(b) : c.op === 'endswith' ? a.endsWith(b) : null;
      r = m === null ? U : m ? T : F;
    }
    if (c.negate) r = not3(r);
    return { r, actual: v === undefined ? null : v };
  }
  function evalNode(node, ev, trace, depth) {
    if (node.type === 'cond') {
      const { r, actual } = evalCond(node, ev);
      trace.push({ depth, kind: 'cond', field: node.field, op: node.op, value: node.value, negate: !!node.negate, caseSensitive: !!node.caseSensitive, actual, r });
      return r;
    }
    const at = trace.length;
    trace.push({ depth, kind: 'group', op: node.op, negate: !!node.negate, r: null });
    const rs = node.children.map(ch => evalNode(ch, ev, trace, depth + 1));
    let r = node.op === 'OR' ? or3(rs) : and3(rs);
    if (node.negate) r = not3(r);
    trace[at].r = r;
    return r;
  }
  // The evaluator only ever sees the event object. Training labels are never passed in.
  function evaluateRule(rule, ev) {
    if (Array.isArray(rule.eventIds) && rule.eventIds.length && !rule.eventIds.includes(ev.event_id))
      return { r: F, outOfScope: true, trace: [] };
    const trace = [];
    const r = evalNode(rule.root, ev, trace, 0);
    return { r, outOfScope: false, trace };
  }

  function countConds(node, depth, acc) {
    if (depth > LIMITS.maxDepth) acc.deep = true;
    if (node && node.type === 'cond') acc.n++;
    else if (node && Array.isArray(node.children)) node.children.forEach(c => countConds(c, depth + 1, acc));
    return acc;
  }
  function validateNode(node, errs, depth) {
    if (!isObj(node)) { errs.push('Invalid logic block.'); return; }
    if (node.type === 'group') {
      if (!['AND', 'OR'].includes(node.op)) errs.push('Group must be AND or OR.');
      if (!Array.isArray(node.children) || !node.children.length) { errs.push('Empty ' + (node.op || '') + ' group: add a condition or remove the group.'); return; }
      if (depth >= LIMITS.maxDepth) { errs.push('Groups can nest at most ' + LIMITS.maxDepth + ' levels.'); return; }
      node.children.forEach(c => validateNode(c, errs, depth + 1));
    } else if (node.type === 'cond') {
      if (!Object.prototype.hasOwnProperty.call(FIELDS, node.field)) errs.push('Unknown field "' + clip(node.field, 30) + '".');
      if (!Object.prototype.hasOwnProperty.call(OPERATORS, node.op)) errs.push('Unknown operator "' + clip(node.op, 20) + '".');
      if (node.op !== 'exists') {
        if (typeof node.value !== 'string' || !node.value.length) errs.push('Condition on ' + clip(node.field, 30) + ' needs a value.');
        else if (node.value.length > LIMITS.maxValue) errs.push('Values are limited to ' + LIMITS.maxValue + ' characters.');
        else if (NUMERIC_OPS.includes(node.op) && !Number.isFinite(Number(node.value))) errs.push('Numeric comparison on ' + clip(node.field, 30) + ' needs a number.');
      }
    } else errs.push('Unknown logic block type.');
  }
  function validateRule(rule) {
    const errs = [];
    if (!isObj(rule)) return ['Rule is not an object.'];
    if (typeof rule.title !== 'string' || !rule.title.trim() || rule.title.length > 80) errs.push('Title must be 1 to 80 characters.');
    if (!SEVERITIES.includes(rule.severity)) errs.push('Pick a severity.');
    if (!Array.isArray(rule.eventIds) || rule.eventIds.some(x => !EVENT_TYPES[x])) errs.push('Event scope must be 1, 3, 11, 13 or 22.');
    if (!Array.isArray(rule.attack) || rule.attack.some(x => !ATTACK.techniques.some(t => t.id === x))) errs.push('ATT&CK tags must come from the catalogue.');
    if (typeof rule.description !== 'string' || rule.description.length > 500) errs.push('Description is limited to 500 characters.');
    if (typeof rule.fpNotes !== 'string' || rule.fpNotes.length > 500) errs.push('False-positive notes are limited to 500 characters.');
    if (!isObj(rule.root) || rule.root.type !== 'group') errs.push('Rule logic must start with a group.');
    else {
      validateNode(rule.root, errs, 0);
      const c = countConds(rule.root, 0, { n: 0 });
      if (c.n > LIMITS.maxConds) errs.push('At most ' + LIMITS.maxConds + ' conditions.');
    }
    return errs;
  }
  function describeLogic(node, indent) {
    indent = indent || '';
    if (node.type === 'cond') {
      const val = node.op === 'exists' ? '' : ' "' + node.value + '"';
      return indent + (node.negate ? 'NOT ' : '') + node.field + ' ' + OPERATORS[node.op] + val + (node.caseSensitive && node.op !== 'exists' ? ' (case-sensitive)' : '');
    }
    const inner = node.children.map(c => describeLogic(c, indent + '  ')).join('\n' + indent + '  ' + node.op + '\n');
    return indent + (node.negate ? 'NOT ' : '') + '(\n' + inner + '\n' + indent + ')';
  }

  // ---------- metrics ----------
  function metrics(results, labels) {
    const m = { tp: 0, fp: 0, tn: 0, fn: 0, incPos: 0, incNeg: 0, unlabeled: 0, n: 0 };
    for (const { id, r } of results) {
      const l = labels[id];
      if (l !== 'suspicious' && l !== 'benign') { m.unlabeled++; continue; }
      m.n++;
      const pos = l === 'suspicious';
      if (r === U) { pos ? m.incPos++ : m.incNeg++; continue; }
      if (r === T) pos ? m.tp++ : m.fp++; else pos ? m.fn++ : m.tn++;
    }
    m.precision = m.tp + m.fp ? m.tp / (m.tp + m.fp) : null;
    m.recall = m.tp + m.fn ? m.tp / (m.tp + m.fn) : null;
    m.f1 = m.precision !== null && m.recall !== null && m.precision + m.recall > 0 ? 2 * m.precision * m.recall / (m.precision + m.recall) : null;
    m.evaluated = m.tp + m.fp + m.tn + m.fn;
    m.inconclusive = m.incPos + m.incNeg;
    return m;
  }

  // ---------- run controller ----------
  // Emits a precomputed plan on a virtual clock. Pinned rules are deep copies taken at start.
  class Runner {
    constructor(plan, pinnedRules) {
      this.plan = plan; this.pinned = JSON.parse(JSON.stringify(pinnedRules || []));
      this.cursor = 0; this.now = 0; this.status = 'ready'; this.alerts = []; this.ruleStats = {};
      this.pinned.forEach(p => { this.ruleStats[p.ruleId] = { T: 0, F: 0, U: 0 }; });
    }
    get done() { return this.cursor >= this.plan.events.length; }
    _emit(ev) {
      for (const p of this.pinned) {
        const res = evaluateRule(p.rule, ev);
        this.ruleStats[p.ruleId][res.r]++;
        if (res.r === T) this.alerts.push({ id: ev.run_id + ':a' + (this.alerts.length + 1), run_id: ev.run_id, rule_id: p.ruleId, rule_version: p.version,
          rule_title: p.rule.title, severity: p.rule.severity, event_ids: [ev.id], vtime: ev.timestamp, disposition: 'new', notes: '', trace: res.trace });
      }
      this.cursor++;
      return ev;
    }
    advance(ms) {
      if (this.status !== 'playing') return [];
      this.now = Math.min(this.now + ms, this.plan.totalMs);
      const out = [];
      while (!this.done && this.plan.events[this.cursor].offset <= this.now) out.push(this._emit(this.plan.events[this.cursor]));
      if (this.now >= this.plan.totalMs && this.done) this.status = 'done';
      return out;
    }
    play() { if (this.status === 'ready' || this.status === 'paused') this.status = 'playing'; return this.status; }
    pause() { if (this.status === 'playing') this.status = 'paused'; return this.status; }
    // Step: emit exactly one event and move the clock to its time; leaves the run paused.
    step() {
      if (this.status === 'stopped' || this.status === 'done') return [];
      if (this.done) { this.now = this.plan.totalMs; this.status = 'done'; return []; }
      const ev = this.plan.events[this.cursor];
      this.now = Math.max(this.now, ev.offset);
      this._emit(ev);
      this.status = this.done ? 'done' : 'paused';
      if (this.done) this.now = this.plan.totalMs;
      return [ev];
    }
    stop() { if (this.status !== 'done') this.status = 'stopped'; return this.status; }
    emitted() { return this.plan.events.slice(0, this.cursor); }
    activeNode() { const s = this.plan.slots.find(s => this.now >= s.start && this.now < s.end); return s ? s.nodeId : null; }
  }

  // ---------- workspace import ----------
  function validateWorkspace(ws) {
    const errs = [];
    if (!isObj(ws)) return ['File is not a PURPLELAB workspace object.'];
    if (ws.schema !== SCHEMA) errs.push('Not a PURPLELAB workspace (schema field missing or wrong).');
    if (ws.schemaVersion !== SCHEMA_VERSION) errs.push('Unsupported schema version ' + clip(ws.schemaVersion, 10) + '. This build reads version ' + SCHEMA_VERSION + '.');
    if (errs.length) return errs;
    if (!Array.isArray(ws.scenarios) || ws.scenarios.length > LIMITS.maxScenarios) errs.push('Scenario list missing or too long.');
    else {
      const ids = new Set();
      ws.scenarios.forEach((s, i) => {
        if (!isObj(s) || typeof s.id !== 'string' || !ID_RE.test(s.id) || ids.has(s.id)) errs.push('Scenario ' + (i + 1) + ' has a missing or duplicate id.');
        else ids.add(s.id);
        if (!isInt(s && s.revision, 0, 1e6)) errs.push('Scenario ' + (i + 1) + ' has no revision number.');
        const v = validateScenario(s);
        // Saved drafts may be incomplete graphs, but every card kind and parameter type must be valid.
        v.errors.filter(e => !/reachable|lead to End|exactly one|Cycle|emits no/.test(e)).forEach(e => errs.push('Scenario ' + (i + 1) + ': ' + e));
      });
    }
    if (!Array.isArray(ws.rules) || ws.rules.length > LIMITS.maxRules) errs.push('Rule list missing or too long.');
    else {
      const ids = new Set();
      ws.rules.forEach((r, i) => {
        if (!isObj(r) || typeof r.id !== 'string' || !ID_RE.test(r.id) || ids.has(r.id)) { errs.push('Rule ' + (i + 1) + ' has a missing or duplicate id.'); return; }
        ids.add(r.id);
        if (typeof r.enabled !== 'boolean') errs.push('Rule ' + (i + 1) + ' enabled flag must be true or false.');
        if (!Array.isArray(r.versions)) { errs.push('Rule ' + (i + 1) + ' has no version list.'); return; }
        r.versions.forEach((v, j) => {
          if (!isObj(v) || v.version !== j + 1) errs.push('Rule ' + (i + 1) + ' versions must be numbered 1, 2, 3 in order.');
          else validateRule(v.rule).forEach(e => errs.push('Rule ' + (i + 1) + ' v' + (j + 1) + ': ' + e));
        });
        if (!isObj(r.draft) || r.draft.type === 'cond') errs.push('Rule ' + (i + 1) + ' draft missing.');
        else { const de = []; validateNode(r.draft.root, de, 0); if (de.some(e => /Unknown/.test(e))) errs.push('Rule ' + (i + 1) + ' draft: ' + de.filter(e => /Unknown/.test(e)).join(' ')); }
      });
    }
    if (!Array.isArray(ws.runs) || ws.runs.length > LIMITS.maxRuns) errs.push('Run list missing or too long.');
    else ws.runs.forEach((r, i) => {
      if (!isObj(r) || typeof r.id !== 'string' || !ID_RE.test(r.id)) { errs.push('Run ' + (i + 1) + ' has an invalid id.'); return; }
      if (!RUN_KINDS.includes(r.kind)) { errs.push('Run ' + (i + 1) + ' has an unknown kind.'); return; }
      if (!Array.isArray(r.events) || r.events.length > LIMITS.maxEvents) { errs.push('Run ' + (i + 1) + ' events missing or over budget.'); return; }
      const evIds = new Set();
      for (const e of r.events) {
        if (!isObj(e) || typeof e.id !== 'string' || !isObj(e.fields) || !EVENT_TYPES[e.event_id] || typeof e.raw !== 'string' || e.raw.length > 20000) { errs.push('Run ' + (i + 1) + ' has a malformed event.'); return; }
        if (Object.values(e.fields).some(v => typeof v !== 'string' && typeof v !== 'number')) { errs.push('Run ' + (i + 1) + ' event fields must be text or numbers.'); return; }
        if (!PROVENANCE.includes(e.provenance)) { errs.push('Run ' + (i + 1) + ' event has unknown provenance.'); return; }
        if (r.kind === 'import' && e.provenance === 'synthetic') { errs.push('Run ' + (i + 1) + ' is an import but an event claims to be synthetic.'); return; }
        if (r.kind !== 'import' && e.provenance !== 'synthetic') { errs.push('Run ' + (i + 1) + ' is a simulation but an event is marked as imported.'); return; }
        evIds.add(e.id);
      }
      if (r.kind === 'import') {
        const src = r.source;
        if (!isObj(src) || !PROVENANCE.includes(src.provenance) || src.provenance === 'synthetic' || typeof src.fileName !== 'string' || src.fileName.length > 200 ||
          !['json', 'ndjson', 'csv', 'xml'].includes(src.format) || !isObj(src.redaction) || !isObj(src.stats)) errs.push('Run ' + (i + 1) + ' import details are missing or malformed.');
        else if (src.provenance === 'authorized_import' && !(isObj(src.scope) && src.scope.authorized === true && src.scope.exportFile === true && src.scope.reviewed === true))
          errs.push('Run ' + (i + 1) + ' is an authorized import without a recorded scope confirmation.');
        else if (r.events.some(e => e.provenance !== src.provenance)) errs.push('Run ' + (i + 1) + ' mixes provenance values.');
      }
      if (!Array.isArray(r.alerts)) errs.push('Run ' + (i + 1) + ' alert list missing.');
      else for (const a of r.alerts) {
        if (!isObj(a) || !Array.isArray(a.event_ids) || a.event_ids.some(x => !evIds.has(x))) { errs.push('Run ' + (i + 1) + ' has an alert that points to a missing event.'); break; }
        if (!DISPOSITIONS.includes(a.disposition)) { errs.push('Run ' + (i + 1) + ' has an alert with an unknown disposition.'); break; }
      }
      if (!Array.isArray(r.pinned)) errs.push('Run ' + (i + 1) + ' pinned rule list missing.');
      else r.pinned.forEach(p => validateRule(p && p.rule).forEach(e => errs.push('Run ' + (i + 1) + ' pinned rule: ' + e)));
    });
    if (!isObj(ws.settings)) errs.push('Settings missing.');
    if (!errs.length) validateCasesAndEvals(ws, errs);
    if (!errs.length) validateAcademy(ws, errs);
    return errs.slice(0, 25);
  }
  function parseWorkspace(text) {
    if (typeof text !== 'string') return { ok: false, errors: ['Nothing to import.'] };
    if (text.length > LIMITS.maxImportBytes) return { ok: false, errors: ['File is larger than ' + (LIMITS.maxImportBytes / 1048576) + ' MB.'] };
    let obj;
    try { obj = JSON.parse(text); } catch (e) { return { ok: false, errors: ['Not valid JSON: ' + clip(e.message, 120)] }; }
    const m = migrateWorkspace(obj);
    const errors = validateWorkspace(m.ws);
    return errors.length ? { ok: false, errors } : { ok: true, ws: m.ws, errors: [], migratedFrom: m.migrated ? m.from : null };
  }

  // ---------- built-in content ----------
  function starterRuleDraft() {
    return { title: 'ExampleApp started', description: 'Starter teaching rule: flags any start of ExampleApp.exe. Expect false positives from benign lookalikes.',
      severity: 'medium', attack: ['T1082'], eventIds: [1], fpNotes: 'The software center and users start ExampleApp normally.',
      root: { type: 'group', op: 'AND', negate: false, children: [{ type: 'cond', field: 'Image', op: 'endswith', value: 'ExampleApp.exe', caseSensitive: false, negate: false }] } };
  }
  function beginnerScenario() {
    const N = (kind, id, x, y, extra) => { const n = newNode(kind, id, x, y, 'LAB-WS01'); Object.assign(n.params, extra || {}); return n; };
    const nodes = [
      N('start', 'n-start', 40, 200),
      N('benign_activity', 'n-benign', 250, 80, { label: 'Morning software activity', eventCount: 6, durationSec: 60 }),
      N('discovery_sysinfo', 'n-sysinfo', 470, 200, { eventCount: 2, durationSec: 30 }),
      N('discovery_process', 'n-proc', 690, 200, { eventCount: 2, durationSec: 30 }),
      N('benign_activity', 'n-benign2', 690, 340, { label: 'Afternoon software activity', eventCount: 4, durationSec: 40 }),
      N('checkpoint', 'n-check', 910, 200),
      N('end', 'n-end', 1110, 200),
    ];
    const edges = [['n-start', 'n-benign'], ['n-benign', 'n-sysinfo'], ['n-sysinfo', 'n-proc'], ['n-sysinfo', 'n-benign2'], ['n-proc', 'n-check'], ['n-benign2', 'n-check'], ['n-check', 'n-end']]
      .map(([from, to]) => ({ from, to }));
    return { id: 'sc-beginner', title: 'Beginner: discovery model with benign lookalikes', revision: 1, seed: 42, settings: { background: 8, dropout: 10 }, nodes, edges,
      objectives: 'Watch process-creation telemetry, tell the modeled discovery chain apart from normal ExampleApp starts, and build a rule that flags only the modeled chain.' };
  }
  // Scenario template library (blueprint section 10). Each is a ready-to-edit graph of fixed cards.
  function templateScenario(spec) {
    const nodes = [newNode('start', 'n-start', 40, 200)], edges = [];
    let prev = ['n-start'], x = 250;
    spec.steps.forEach((step, i) => {
      const ids = (Array.isArray(step) ? step : [step]).map((st, j) => {
        const id = 'n' + (i + 1) + (j ? String.fromCharCode(97 + j) : '');
        const n = newNode(st.kind, id, x, 80 + j * 150 + (Array.isArray(step) ? 0 : 120), st.host || 'LAB-WS01');
        Object.assign(n.params, st.params || {});
        nodes.push(n);
        prev.forEach(p => edges.push({ from: p, to: id }));
        return id;
      });
      prev = ids; x += 220;
    });
    nodes.push(newNode('end', 'n-end', x, 200));
    prev.forEach(p => edges.push({ from: p, to: 'n-end' }));
    return { id: spec.id, title: spec.title, revision: 1, seed: spec.seed, settings: spec.settings, nodes, edges, objectives: spec.objectives };
  }
  const TEMPLATES = [
    { id: 'tpl-process-tree', title: 'Process tree basics', seed: 7, settings: { background: 6, dropout: 0 },
      objectives: 'Follow parent and child processes. Find the processes whose parent never appears in the telemetry.',
      steps: [{ kind: 'benign_activity', params: { label: 'Normal desktop activity', eventCount: 5 } }, { kind: 'interpreter_model', params: { eventCount: 1 } }, { kind: 'discovery_process', params: { eventCount: 2 } }] },
    { id: 'sc-beginner', title: 'Beginner: discovery model with benign lookalikes', builtin: true,
      objectives: 'Tell the modeled discovery chain apart from normal ExampleApp starts, and build a rule that flags only the chain.' },
    { id: 'tpl-file', title: 'File activity model', seed: 11, settings: { background: 20, dropout: 5 },
      objectives: 'Compare modeled staging files with the updater\u2019s cache files and write a field-based file rule.',
      steps: [{ kind: 'discovery_sysinfo', params: { eventCount: 1 } }, { kind: 'file_activity', params: { eventCount: 5, durationSec: 60 } }, { kind: 'benign_activity', params: { eventCount: 4 } }] },
    { id: 'tpl-dns', title: 'DNS activity model', seed: 22, settings: { background: 24, dropout: 5 },
      objectives: 'Test a DNS rule against the updater\u2019s normal lookups. Every name ends in .invalid and resolves nowhere.',
      steps: [{ kind: 'discovery_sysinfo', params: { eventCount: 1 } }, { kind: 'dns_activity', params: { eventCount: 4, durationSec: 60 } }] },
    { id: 'tpl-registry', title: 'Registry observation model', seed: 13, settings: { background: 8, dropout: 0 },
      objectives: 'Triage prewritten registry records. Decide which writes need context before they mean anything. No registry is changed.',
      steps: [{ kind: 'benign_activity', params: { eventCount: 3 } }, { kind: 'discovery_sysinfo', params: { eventCount: 1 } }, { kind: 'registry_observation', params: { eventCount: 8, durationSec: 60 } }] },
    { id: 'tpl-multistage', title: 'Multi-stage SOC exercise', seed: 99, settings: { background: 40, dropout: 20 },
      objectives: 'Several hosts, several stages and missing telemetry. Write more than one rule, group alerts into a case, and report what stayed inconclusive.',
      steps: [{ kind: 'benign_activity', params: { label: 'Start of day', eventCount: 6 } },
        [{ kind: 'discovery_sysinfo', params: { eventCount: 2 } }, { kind: 'interpreter_model', host: 'LAB-WS02', params: { eventCount: 1 } }],
        [{ kind: 'discovery_process', params: { eventCount: 2 } }, { kind: 'discovery_files', host: 'LAB-WS02', params: { eventCount: 2 } }],
        [{ kind: 'file_activity', params: { eventCount: 3 } }, { kind: 'dns_activity', host: 'LAB-WS02', params: { eventCount: 3 } }, { kind: 'registry_observation', host: 'LAB-SRV01', params: { eventCount: 4 } }],
        { kind: 'checkpoint' }] },
  ];
  function templates() { return TEMPLATES.map(t => ({ id: t.id, title: t.title, objectives: t.objectives })); }
  function fromTemplate(id) { const t = TEMPLATES.find(x => x.id === id); if (!t) throw new PLError(['Unknown template.']); return t.builtin ? beginnerScenario() : templateScenario(t); }

  // Labeled evaluation fixtures, generated from the built-in template with fixed seeds (not from the user's edits).
  function fixtures() {
    const base = beginnerScenario();
    const mk = (id, title, seed, bg, dropout) => {
      const sc = Object.assign({}, base, { seed, settings: { background: bg, dropout } });
      const plan = generateRun(sc, id);
      return { id, title, seed, events: plan.events, labels: plan.labels };
    };
    return [mk('fx-train', 'Training fixture', 1001, 60, 10), mk('fx-holdout', 'Held-out fixture', 2002, 80, 15)];
  }

  // ---------- M4: cases, evidence graph, coverage, Sigma subset ----------
  const CASE_STATUS = ['open', 'investigating', 'closed'];
  const COVERAGE_STATES = {
    'not tested': 'No run or rule test touches this technique yet.',
    'simulated': 'A run included a card mapped to it, but no events from that card were emitted.',
    'telemetry available': 'Modeled events were emitted, but no enabled rule was pinned to those runs and no saved rule tagged with it has been tested.',
    'rule tested': 'A saved rule version tagged with it was tested on a labeled dataset; no run has evaluated it on modeled events yet.',
    'detected': 'At least one modeled event for it raised an alert in a run.',
    'missed': 'Rules ran on its modeled events and none matched.',
    'inconclusive': 'Rules ran on its modeled events; none matched and at least one result was unknown because data was missing.',
  };

  // Non-destructive upgrade of older workspace files. Returns a new object; never deletes data.
  function migrateWorkspace(obj) {
    if (!isObj(obj) || obj.schema !== SCHEMA) return { ws: obj, migrated: false };
    const from = obj.schemaVersion;
    let ws = obj;
    if (ws.schemaVersion === 1) ws = Object.assign({}, ws, { schemaVersion: 2, cases: [], evaluations: [] });
    if (ws.schemaVersion === 2) ws = Object.assign({}, ws, { schemaVersion: 3, academy: { lessons: {} } });
    // v3 -> v4: runs gain a kind ('simulation' or 'import'). Every earlier run was a simulation.
    if (ws.schemaVersion === 3) ws = Object.assign({}, ws, { schemaVersion: 4, runs: Array.isArray(ws.runs) ? ws.runs.map(r => isObj(r) && !r.kind ? Object.assign({}, r, { kind: 'simulation' }) : r) : ws.runs });
    return ws === obj ? { ws: obj, migrated: false } : { ws, migrated: true, from };
  }

  function validateCasesAndEvals(ws, errs) {
    if (!Array.isArray(ws.cases) || ws.cases.length > 100) { errs.push('Case list missing or too long.'); return; }
    const alertIndex = new Set();
    (ws.runs || []).forEach(r => (r.alerts || []).forEach(a => alertIndex.add(r.id + '|' + a.id)));
    const ids = new Set();
    ws.cases.forEach((c, i) => {
      if (!isObj(c) || typeof c.id !== 'string' || !ID_RE.test(c.id) || ids.has(c.id)) { errs.push('Case ' + (i + 1) + ' has a missing or duplicate id.'); return; }
      ids.add(c.id);
      if (typeof c.title !== 'string' || !c.title.trim() || c.title.length > 120) errs.push('Case ' + (i + 1) + ' title must be 1 to 120 characters.');
      if (!CASE_STATUS.includes(c.status)) errs.push('Case ' + (i + 1) + ' has an unknown status.');
      for (const k of ['hypothesis', 'alternatives', 'recommendation', 'notes']) if (typeof c[k] !== 'string' || c[k].length > 4000) errs.push('Case ' + (i + 1) + ' ' + k + ' must be text up to 4000 characters.');
      if (!Array.isArray(c.alertRefs) || c.alertRefs.length > 200) { errs.push('Case ' + (i + 1) + ' alert list missing.'); return; }
      for (const ref of c.alertRefs) if (!isObj(ref) || !alertIndex.has(ref.runId + '|' + ref.alertId)) { errs.push('Case ' + (i + 1) + ' points to an alert that is not in this workspace.'); break; }
    });
    if (!Array.isArray(ws.evaluations) || ws.evaluations.length > 500) { errs.push('Evaluation list missing or too long.'); return; }
    ws.evaluations.forEach((e, i) => {
      if (!isObj(e) || typeof e.ruleId !== 'string' || !Number.isInteger(e.version) || e.version < 1 || typeof e.datasetId !== 'string' ||
        ['tp', 'fp', 'tn', 'fn', 'incPos', 'incNeg', 'n'].some(k => !Number.isInteger(e[k]) || e[k] < 0) || !Array.isArray(e.attack) || e.attack.some(a => typeof a !== 'string'))
        errs.push('Evaluation ' + (i + 1) + ' is malformed.');
    });
  }

  function validateAcademy(ws, errs) {
    const a = ws.academy;
    if (!isObj(a) || !isObj(a.lessons)) { errs.push('Academy progress missing.'); return; }
    const keys = Object.keys(a.lessons);
    if (keys.length > 50) { errs.push('Too many lesson records.'); return; }
    for (const k of keys) {
      const l = a.lessons[k];
      if (!/^[a-z0-9-]{1,40}$/.test(k) || !isObj(l)) { errs.push('Lesson record "' + clip(k, 30) + '" is malformed.'); continue; }
      if (!Array.isArray(l.manual) || l.manual.some(x => typeof x !== 'string' || x.length > 40) || l.manual.length > 30) errs.push('Lesson ' + clip(k, 30) + ' manual-completion list is malformed.');
      if (!Array.isArray(l.quizAttempts) || l.quizAttempts.length > 200 || l.quizAttempts.some(q => !isObj(q) || !Number.isInteger(q.score) || !Number.isInteger(q.total) || q.score < 0 || q.score > q.total)) errs.push('Lesson ' + clip(k, 30) + ' quiz attempts are malformed.');
      if (!Number.isInteger(l.hints || 0) || (l.hints || 0) < 0) errs.push('Lesson ' + clip(k, 30) + ' hint count is malformed.');
    }
    const views = isObj(ws.settings) && ws.settings.savedViews;
    if (views !== undefined && (!Array.isArray(views) || views.length > 30 || views.some(v => !isObj(v) || typeof v.name !== 'string' || v.name.length > 60 || !isObj(v.filters)))) errs.push('Saved telemetry views are malformed.');
  }

  // Process graph for a set of alerted events. Keys are run-scoped: the same GUID in two runs is two processes.
  function evidenceGraph(items) {
    const nodes = new Map(), edges = new Map();
    let cycle = false;
    const addNode = (run, guid, info) => {
      const key = run.id + '|' + guid;
      if (!nodes.has(key)) nodes.set(key, Object.assign({ key, runId: run.id, guid, seed: false, eventIds: run.events.filter(e => e.process_guid === guid).map(e => e.id) }, info));
      return nodes.get(key);
    };
    const addEdge = (a, b) => { edges.set(a + '>' + b, { from: a, to: b }); };
    for (const { run, eventIds } of items) {
      const procByGuid = new Map();
      run.events.forEach(e => { if (e.event_id === 1 && !procByGuid.has(e.process_guid)) procByGuid.set(e.process_guid, e); });
      for (const id of eventIds) {
        const ev = run.events.find(e => e.id === id);
        if (!ev) continue;
        const own = procByGuid.get(ev.process_guid);
        const me = addNode(run, ev.process_guid, { host: ev.host, image: (own || ev).fields.Image || null, observed: !!own });
        me.seed = true;
        // ancestors
        let child = me, childEv = own || ev, seen = new Set([ev.process_guid]), guard = 0;
        while (childEv && childEv.parent_guid && guard++ < 25) {
          const pg = childEv.parent_guid;
          if (seen.has(pg)) { cycle = true; break; }
          seen.add(pg);
          const pe = procByGuid.get(pg);
          const pn = addNode(run, pg, { host: ev.host, image: pe ? pe.fields.Image || null : childEv.fields.ParentImage || null, observed: !!pe });
          addEdge(pn.key, child.key);
          if (!pe) break;
          child = pn; childEv = pe;
        }
        // direct children
        run.events.filter(e => e.event_id === 1 && e.parent_guid === ev.process_guid && e.process_guid !== ev.process_guid).forEach(c => {
          const cn = addNode(run, c.process_guid, { host: c.host, image: c.fields.Image || null, observed: true });
          addEdge(me.key, cn.key);
        });
      }
    }
    // depth = longest path from a root, bounded
    const list = [...nodes.values()], E = [...edges.values()];
    list.forEach(n => { n.depth = 0; });
    for (let i = 0; i < list.length; i++) for (const e of E) { const a = nodes.get(e.from), b = nodes.get(e.to); if (b.depth < a.depth + 1 && a.depth + 1 < 50) b.depth = a.depth + 1; }
    return { nodes: list, edges: E, cycle };
  }
  function traceSet(graph, key) {
    const up = new Set([key]), down = new Set([key]);
    let changed = true;
    while (changed) { changed = false; for (const e of graph.edges) { if (up.has(e.to) && !up.has(e.from)) { up.add(e.from); changed = true; } if (down.has(e.from) && !down.has(e.to)) { down.add(e.to); changed = true; } } }
    return new Set([...up, ...down]);
  }

  function coverage(ws) {
    const res = {};
    for (const t of ATTACK.techniques) {
      const kinds = Object.keys(KINDS).filter(k => KINDS[k].attack === t.id);
      const c = { id: t.id, kinds, scenarios: new Set(), runsSimulated: 0, runsWithEvents: 0, runsEvaluated: 0, events: 0, detected: 0, missed: 0, inconclusive: 0, unevaluated: 0, perRun: [], rules: [], evaluations: [] };
      for (const run of ws.runs || []) {
        const snap = run.scenarioSnapshot;
        if (!snap) continue;
        const nodeIds = new Set(snap.nodes.filter(n => kinds.includes(n.kind)).map(n => n.id));
        if (!nodeIds.size) continue;
        c.runsSimulated++; c.scenarios.add(snap.title);
        const evs = run.events.filter(e => nodeIds.has(e.node_id));
        if (!evs.length) continue;
        c.runsWithEvents++;
        const alerted = new Set(run.alerts.flatMap(a => a.event_ids));
        const pr = { runId: run.id, title: snap.title, events: evs.length, detected: 0, missed: 0, inconclusive: 0, unevaluated: 0, rules: run.pinned.map(p => p.rule.title + ' v' + p.version) };
        for (const ev of evs) {
          if (!run.pinned.length) { pr.unevaluated++; continue; }
          if (alerted.has(ev.id)) { pr.detected++; continue; }
          const rs = run.pinned.map(p => evaluateRule(p.rule, ev).r);
          if (rs.includes(T)) pr.detected++; else if (rs.includes(U)) pr.inconclusive++; else pr.missed++;
        }
        if (run.pinned.length) c.runsEvaluated++;
        ['detected', 'missed', 'inconclusive', 'unevaluated'].forEach(k => { c[k] += pr[k]; });
        c.events += evs.length;
        c.perRun.push(pr);
      }
      c.rules = (ws.rules || []).filter(r => r.versions.length && r.versions[r.versions.length - 1].rule.attack.includes(t.id))
        .map(r => ({ id: r.id, title: r.versions[r.versions.length - 1].rule.title, version: r.versions.length, enabled: r.enabled }));
      c.evaluations = (ws.evaluations || []).filter(e => e.attack.includes(t.id));
      const evaluatedEvents = c.detected + c.missed + c.inconclusive;
      c.status = evaluatedEvents ? (c.detected ? 'detected' : c.inconclusive ? 'inconclusive' : 'missed')
        : c.evaluations.length ? 'rule tested' : c.runsWithEvents ? 'telemetry available' : c.runsSimulated ? 'simulated' : 'not tested';
      c.scenarios = [...c.scenarios];
      res[t.id] = c;
    }
    return res;
  }

  // ---- Sigma subset export. Only what maps cleanly; everything else is reported, not guessed. ----
  const SIGMA_LOGSOURCE = { 1: 'process_creation', 3: 'network_connection', 11: 'file_event', 13: 'registry_set', 22: 'dns_query' };
  const SIGMA_FIELD = { Image: 'Image', ParentImage: 'ParentImage', User: 'User', IntegrityLevel: 'IntegrityLevel', TargetFilename: 'TargetFilename', QueryName: 'QueryName', TargetObject: 'TargetObject', Details: 'Details', ProcessGuid: 'ProcessGuid', ParentProcessGuid: 'ParentProcessGuid', Host: 'Computer', CommandLine: 'CommandLine', DestinationHostname: 'DestinationHostname', DestinationIp: 'DestinationIp', DestinationPort: 'DestinationPort', Protocol: 'Protocol', Initiated: 'Initiated' };
  const SIGMA_MOD = { equals: '', contains: '|contains', startswith: '|startswith', endswith: '|endswith', exists: '|exists', gt: '|gt', gte: '|gte', lt: '|lt', lte: '|lte' };
  const SIGMA_LEVEL = { informational: 'informational', low: 'low', medium: 'medium', high: 'high' };
  function fnv(str, seed) { let h = seed >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function stableUuid(str) {
    const hex = [0x811c9dc5, 0x01000193, 0xdeadbeef, 0x12345678].map(s => fnv(str, s).toString(16).padStart(8, '0')).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-4' + hex.slice(13, 16) + '-' + ((parseInt(hex[16], 16) & 3) | 8).toString(16) + hex.slice(17, 20) + '-' + hex.slice(20, 32);
  }
  const yq = s => "'" + String(s).replace(/\s+/g, ' ').replace(/'/g, "''") + "'";
  // Sigma wildcards are * and ?; a backslash before *, ? or another backslash is an escape. Make values literal.
  const sigmaLiteral = v => String(v).replace(/\\(?=[*?\\]|$)/g, '\\\\').replace(/([*?])/g, '\\$1');
  function toSigma(rule, meta) {
    meta = meta || {};
    const unsupported = [], warnings = [];
    const errs = validateRule(rule);
    if (errs.length) return { yaml: null, unsupported: errs, warnings };
    if (rule.eventIds.length !== 1) unsupported.push('A Sigma rule has one log source. Scope this rule to exactly one event type (now: ' + (rule.eventIds.join(', ') || 'all') + ').');
    const sels = [];
    let hasNot = false, usesHost = false;
    const walk = (node, top) => {
      if (node.type === 'cond') {
        if (!SIGMA_FIELD[node.field]) { unsupported.push('Field "' + node.field + '" has no Sigma equivalent' + (node.field === 'EventID' ? ' (use the event scope instead).' : ' (it is a PURPLELAB teaching field).')); return 'x'; }
        if (node.field === 'Host') usesHost = true;
        if (node.negate) hasNot = true;
        let key = SIGMA_FIELD[node.field] + SIGMA_MOD[node.op];
        let val;
        if (node.op === 'exists') val = 'true';
        else if (NUMERIC_OPS.includes(node.op)) val = String(Number(node.value));
        else if (node.op === 'equals' && FIELDS[node.field].numeric && /^\d{1,9}$/.test(node.value)) val = String(Number(node.value));
        else { if (node.caseSensitive) key += '|cased'; val = yq(sigmaLiteral(node.value)); }
        const name = 'selection_' + (sels.length + 1);
        sels.push({ name, key, val });
        return (node.negate ? 'not ' : '') + name;
      }
      if (node.negate) hasNot = true;
      const inner = node.children.map(c => walk(c, false)).join(node.op === 'AND' ? ' and ' : ' or ');
      return node.negate ? 'not (' + inner + ')' : top || node.children.length === 1 ? inner : '(' + inner + ')';
    };
    const cond = walk(rule.root, true);
    if (unsupported.length) return { yaml: null, unsupported, warnings };
    if (hasNot) warnings.push('NOT behaves differently: Sigma backends treat a missing field as "does not match", so NOT over a missing field matches. In PURPLELAB the same case is unknown.');
    warnings.push('A missing field in Sigma is simply a non-match. PURPLELAB’s "inconclusive" results have no Sigma equivalent.');
    if (usesHost) warnings.push('Host is exported as the Computer field.');
    const tactics = [...new Set(rule.attack.flatMap(id => (ATTACK.techniques.find(t => t.id === id) || { tactics: [] }).tactics))];
    const tags = tactics.map(t => 'attack.' + t.toLowerCase().replace(/\s+/g, '-')).concat(rule.attack.map(id => 'attack.' + id.toLowerCase()));
    const date = (meta.savedAt || '2026-01-01').slice(0, 10);
    const lines = [
      'title: ' + yq(rule.title),
      'id: ' + stableUuid((meta.ruleId || rule.title) + ':' + (meta.version || 0)),
      'status: experimental',
      'description: ' + yq((rule.description ? rule.description.trim().replace(/\.?$/, '. ') : '') + 'Exported from PURPLELAB ' + (meta.version ? 'v' + meta.version : 'draft') + ' of a teaching rule tested only on synthetic data. Not a production detection.'),
      'author: PURPLELAB learner',
      'date: ' + date,
    ];
    if (tags.length) lines.push('tags:', ...tags.map(t => '  - ' + t));
    lines.push('logsource:', '  category: ' + SIGMA_LOGSOURCE[rule.eventIds[0]], '  product: windows', 'detection:');
    for (const s of sels) lines.push('  ' + s.name + ':', '    ' + s.key + ': ' + s.val);
    lines.push('  condition: ' + cond, 'falsepositives:', '  - ' + yq(rule.fpNotes || 'Unknown'), 'level: ' + SIGMA_LEVEL[rule.severity]);
    return { yaml: lines.join('\n') + '\n', unsupported, warnings };
  }

  const api = { RUN_KINDS, PROVENANCE, SCHEMA, SCHEMA_VERSION, LIMITS, HOSTS, HOST_IDS, ATTACK, KINDS, FIELDS, OPERATORS, NUMERIC_OPS, SEVERITIES, DISPOSITIONS, VIRTUAL_START,
    PLError, mulberry32, newNode, validateScenario, generateRun, evaluateRule, evalCond, and3, or3, not3, validateRule, describeLogic, metrics, Runner,
    validateWorkspace, parseWorkspace, starterRuleDraft, beginnerScenario, fixtures, T, F, U,
    CASE_STATUS, COVERAGE_STATES, EVENT_TYPES, templates, fromTemplate, migrateWorkspace, evidenceGraph, traceSet, coverage, toSigma, sigmaLiteral, stableUuid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
