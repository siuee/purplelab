/* PURPLELAB importer (M7): bounded, read-only parsing of exported Sysmon-style event files.
 * Formats: JSON array or object, NDJSON, CSV with a header row, and Windows event XML.
 * Safety model:
 *  - Reads text that the person chose in a file picker. Never opens paths, URLs or network resources.
 *  - Size, record, field, value and depth limits are checked before and during parsing.
 *  - XML: a small purpose-built parser. DOCTYPE, ENTITY declarations, processing instructions and
 *    named entities other than the five XML ones are rejected, so external entities and entity
 *    expansion attacks cannot happen. No external resource is ever resolved.
 *  - Values are kept as plain text and later rendered with textContent, never as HTML.
 *  - Only fields PURPLELAB understands are kept. Unknown fields are counted and dropped.
 * Pure logic: no DOM, no network, no eval. Works in Node (tests) and the browser. */
(function (root) {
  'use strict';
  const PL = root.PL || (typeof require === 'function' ? require('./domain.js') : null);

  const LIMITS = {
    maxBytes: 5 * 1024 * 1024, maxRecords: 10000, maxFields: 64, maxValue: 4096, maxDepth: 16,
    maxXmlElements: 400000, maxNameLen: 64, maxTerms: 20, maxRaw: 20000,
  };
  const SUPPORTED_IDS = [1, 3, 11, 13, 22];
  const KNOWN_UNSUPPORTED = { 2: 'File creation time changed', 5: 'Process terminated', 7: 'Image loaded', 8: 'CreateRemoteThread', 10: 'Process accessed',
    12: 'Registry object added or deleted', 14: 'Registry value renamed', 15: 'File stream created', 17: 'Pipe created', 23: 'File delete' };

  // Aliases are matched case-insensitively. Everything maps onto PL.FIELDS names or a few control keys.
  const ALIASES = {
    eventid: 'EventID', event_id: 'EventID', 'event.code': 'EventID',
    computer: 'Host', computername: 'Host', computer_name: 'Host', host: 'Host', hostname: 'Host', 'host.name': 'Host',
    utctime: 'Time', timecreated: 'Time', systemtime: 'Time', '@timestamp': 'Time', timestamp: 'Time',
    eventrecordid: 'RecordID', record_id: 'RecordID', recordid: 'RecordID',
    label: 'Label', training_label: 'Label',
    provider: 'Provider', provider_name: 'Provider',
  };
  const EXTRA_FIELDS = ['Image', 'ParentImage', 'User', 'IntegrityLevel', 'TargetFilename', 'QueryName', 'TargetObject', 'Details', 'ProcessGuid', 'ParentProcessGuid',
    'CommandLine', 'DestinationHostname', 'DestinationIp', 'DestinationPort', 'Protocol', 'Initiated'];
  EXTRA_FIELDS.forEach(f => { ALIASES[f.toLowerCase()] = f; });

  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const clip = (s, n) => String(s).slice(0, n);
  class ImportError extends Error { constructor(msg) { super(msg); this.importError = true; } }

  // ---------- format detection ----------
  function detectFormat(text, fileName) {
    const ext = String(fileName || '').toLowerCase().match(/\.([a-z]+)$/);
    const e = ext ? ext[1] : '';
    if (e === 'xml' || e === 'evtx') return e === 'evtx' ? 'evtx' : 'xml';
    if (e === 'csv') return 'csv';
    if (e === 'ndjson' || e === 'jsonl') return 'ndjson';
    const t = text.replace(/^﻿/, '').trimStart();
    if (t.startsWith('<')) return 'xml';
    if (t.startsWith('[')) return 'json';
    if (t.startsWith('{')) {
      const firstLine = t.split('\n', 1)[0].trim();
      if (firstLine.endsWith('}') && t.indexOf('\n') > 0 && t.slice(firstLine.length).trim().startsWith('{')) return 'ndjson';
      return 'json';
    }
    return 'csv';
  }

  // ---------- JSON / NDJSON ----------
  function checkDepth(v, d) {
    if (d > LIMITS.maxDepth) throw new ImportError('Data is nested deeper than ' + LIMITS.maxDepth + ' levels.');
    if (Array.isArray(v)) v.forEach(x => checkDepth(x, d + 1));
    else if (isObj(v)) for (const k in v) checkDepth(v[k], d + 1);
  }
  function parseJSON(text) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { throw new ImportError('Not valid JSON: ' + clip(e.message, 120)); }
    checkDepth(obj, 0);
    let list = Array.isArray(obj) ? obj : isObj(obj) ? (Array.isArray(obj.events) ? obj.events : Array.isArray(obj.Events) ? obj.Events : Array.isArray(obj.records) ? obj.records : [obj]) : null;
    if (!list) throw new ImportError('JSON must be a list of event objects, or an object with an "events" list.');
    if (list.length > LIMITS.maxRecords) throw new ImportError('File has ' + list.length + ' records. The limit is ' + LIMITS.maxRecords + '.');
    return list.map(flattenJSONRecord);
  }
  function parseNDJSON(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length > LIMITS.maxRecords) throw new ImportError('File has ' + lines.length + ' lines. The limit is ' + LIMITS.maxRecords + ' records.');
    return lines.map((l, i) => {
      let o;
      try { o = JSON.parse(l); } catch (e) { throw new ImportError('Line ' + (i + 1) + ' is not valid JSON.'); }
      checkDepth(o, 0);
      return flattenJSONRecord(o);
    });
  }
  // Accepts flat records and Winlogbeat-style { winlog: { event_id, computer_name, record_id, event_data: {...} } }.
  function flattenJSONRecord(o) {
    if (!isObj(o)) return { __bad: 'Record is not an object.' };
    const out = {};
    const put = (k, v) => { if (v === null || v === undefined) return; if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v; else out['__nested:' + k] = true; };
    const w = isObj(o.winlog) ? o.winlog : null;
    for (const k of Object.keys(o)) if (k !== 'winlog' && k !== 'event_data' && k !== 'EventData') put(k, o[k]);
    if (w) {
      put('EventID', w.event_id); put('Computer', w.computer_name); put('EventRecordID', w.record_id); put('Provider', w.provider_name);
      if (isObj(w.event_data)) for (const k of Object.keys(w.event_data)) put(k, w.event_data[k]);
    }
    for (const key of ['event_data', 'EventData']) if (isObj(o[key])) for (const k of Object.keys(o[key])) put(k, o[key][k]);
    return out;
  }

  // ---------- CSV (RFC 4180 style) ----------
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', q = false, i = 0;
    const n = text.length;
    while (i < n) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } q = false; i++; continue; }
        field += c; i++; continue;
      }
      if (c === '"' && field === '') { q = true; i++; continue; }
      if (c === ',') { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') {
        row.push(field); field = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
        if (rows.length > LIMITS.maxRecords + 1) throw new ImportError('File has more than ' + LIMITS.maxRecords + ' records.');
        i++; continue;
      }
      field += c; i++;
    }
    if (q) throw new ImportError('CSV has an unclosed quote.');
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    if (!rows.length) throw new ImportError('CSV is empty.');
    const header = rows[0].map(hd => hd.trim());
    if (header.length > LIMITS.maxFields) throw new ImportError('CSV has ' + header.length + ' columns. The limit is ' + LIMITS.maxFields + '.');
    if (!header.some(hd => ALIASES[hd.toLowerCase()] === 'EventID')) throw new ImportError('CSV header needs an EventID column.');
    const body = rows.slice(1);
    if (body.length > LIMITS.maxRecords) throw new ImportError('File has ' + body.length + ' records. The limit is ' + LIMITS.maxRecords + '.');
    return body.map((r, ri) => {
      if (r.length !== header.length) return { __bad: 'Row ' + (ri + 2) + ' has ' + r.length + ' cells but the header has ' + header.length + '.' };
      const o = {};
      header.forEach((hd, j) => { if (r[j] !== '') o[hd] = r[j]; });
      return o;
    });
  }

  // ---------- XML (minimal, no DTD, no entities) ----------
  const XML_ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  function decodeXmlText(s) {
    if (/&(?!(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]{0,15});)/.test(s)) throw new ImportError('XML contains a bare "&" or a malformed reference.');
    return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]{0,15});/g, (m, g) => {
      if (g[0] === '#') {
        const cp = g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
        if (!(cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xD7FF) || (cp >= 0xE000 && cp <= 0x10FFFF))) throw new ImportError('XML contains an invalid character reference.');
        return String.fromCodePoint(cp);
      }
      if (!Object.prototype.hasOwnProperty.call(XML_ENT, g)) throw new ImportError('XML uses the entity &' + clip(g, 16) + '; which is not allowed. Only &lt; &gt; &amp; &quot; &apos; are accepted.');
      return XML_ENT[g];
    });
  }
  function parseXmlTree(text) {
    const s = text.replace(/^﻿/, '');
    // Hard rejections before any parsing, so no declaration can take effect.
    if (/<!DOCTYPE/i.test(s)) throw new ImportError('XML with a DOCTYPE is rejected. Document type declarations can define entities or load external files.');
    if (/<!ENTITY/i.test(s)) throw new ImportError('XML with an ENTITY declaration is rejected.');
    const rootEl = { name: '#root', attrs: {}, children: [], text: '' };
    const stack = [rootEl];
    let i = 0, count = 0;
    const n = s.length;
    const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*/;
    while (i < n) {
      const lt = s.indexOf('<', i);
      const chunk = lt === -1 ? s.slice(i) : s.slice(i, lt);
      if (chunk) {
        if (stack.length === 1) { if (chunk.trim()) throw new ImportError('XML has text outside the root element.'); }
        else stack[stack.length - 1].text += decodeXmlText(chunk);
      }
      if (lt === -1) break;
      i = lt;
      if (s.startsWith('<?', i)) {
        const end = s.indexOf('?>', i);
        if (end === -1) throw new ImportError('XML declaration is not closed.');
        const body = s.slice(i + 2, end);
        if (!/^xml(\s|$)/.test(body) || i !== s.search(/\S/)) throw new ImportError('XML processing instructions are rejected.');
        i = end + 2; continue;
      }
      if (s.startsWith('<!--', i)) { const end = s.indexOf('-->', i + 4); if (end === -1) throw new ImportError('XML comment is not closed.'); i = end + 3; continue; }
      if (s.startsWith('<![CDATA[', i)) {
        const end = s.indexOf(']]>', i + 9); if (end === -1) throw new ImportError('XML CDATA section is not closed.');
        if (stack.length === 1) throw new ImportError('XML has text outside the root element.');
        stack[stack.length - 1].text += s.slice(i + 9, end); i = end + 3; continue;
      }
      if (s.startsWith('<!', i)) throw new ImportError('XML markup declarations are rejected.');
      if (s.startsWith('</', i)) {
        const end = s.indexOf('>', i);
        if (end === -1) throw new ImportError('XML end tag is not closed.');
        const name = s.slice(i + 2, end).trim();
        const top = stack.pop();
        if (!top || top.name !== name || stack.length === 0) throw new ImportError('XML tags are not balanced near </' + clip(name, 40) + '>.');
        i = end + 1; continue;
      }
      // start tag
      i++;
      const nm = NAME.exec(s.slice(i, i + LIMITS.maxNameLen + 1));
      if (!nm || nm[0].length > LIMITS.maxNameLen) throw new ImportError('XML has an invalid element name.');
      const el = { name: nm[0], attrs: {}, children: [], text: '' };
      i += nm[0].length;
      let selfClose = false;
      for (;;) {
        while (i < n && /\s/.test(s[i])) i++;
        if (s[i] === '>') { i++; break; }
        if (s[i] === '/' && s[i + 1] === '>') { i += 2; selfClose = true; break; }
        const an = NAME.exec(s.slice(i, i + LIMITS.maxNameLen + 1));
        if (!an) throw new ImportError('XML has a malformed attribute in <' + clip(el.name, 40) + '>.');
        i += an[0].length;
        while (/\s/.test(s[i])) i++;
        if (s[i] !== '=') throw new ImportError('XML attribute without a value in <' + clip(el.name, 40) + '>.');
        i++;
        while (/\s/.test(s[i])) i++;
        const qch = s[i];
        if (qch !== '"' && qch !== "'") throw new ImportError('XML attribute value must be quoted.');
        const close = s.indexOf(qch, i + 1);
        if (close === -1) throw new ImportError('XML attribute value is not closed.');
        const raw = s.slice(i + 1, close);
        if (raw.includes('<')) throw new ImportError('XML attribute values cannot contain "<".');
        el.attrs[an[0]] = decodeXmlText(raw);
        if (Object.keys(el.attrs).length > LIMITS.maxFields) throw new ImportError('XML element has too many attributes.');
        i = close + 1;
      }
      if (++count > LIMITS.maxXmlElements) throw new ImportError('XML has too many elements.');
      if (stack.length === 1 && rootEl.children.length) throw new ImportError('XML has more than one root element.');
      stack[stack.length - 1].children.push(el);
      if (!selfClose) {
        stack.push(el);
        if (stack.length - 1 > LIMITS.maxDepth) throw new ImportError('XML is nested deeper than ' + LIMITS.maxDepth + ' levels.');
      }
    }
    if (stack.length !== 1) throw new ImportError('XML ends before all elements are closed.');
    if (!rootEl.children.length) throw new ImportError('XML has no root element.');
    return rootEl.children[0];
  }
  const local = name => name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
  function parseXML(text) {
    const top = parseXmlTree(text);
    const events = local(top.name) === 'Event' ? [top] : top.children.filter(c => local(c.name) === 'Event');
    if (!events.length) throw new ImportError('XML has no <Event> elements. Export from Event Viewer as XML, or with wevtutil qe /f:xml.');
    if (events.length > LIMITS.maxRecords) throw new ImportError('File has ' + events.length + ' events. The limit is ' + LIMITS.maxRecords + '.');
    return events.map(ev => {
      const o = {};
      const sys = ev.children.find(c => local(c.name) === 'System');
      const data = ev.children.find(c => local(c.name) === 'EventData');
      if (sys) for (const c of sys.children) {
        const nm = local(c.name);
        if (nm === 'Provider' && c.attrs.Name) o.Provider = c.attrs.Name;
        else if (nm === 'TimeCreated' && c.attrs.SystemTime) o.TimeCreated = c.attrs.SystemTime;
        else if (['EventID', 'Computer', 'EventRecordID'].includes(nm)) o[nm] = c.text.trim();
      }
      if (data) for (const d of data.children) if (local(d.name) === 'Data' && d.attrs.Name) o[d.attrs.Name] = d.text;
      return o;
    });
  }

  // ---------- parse entry point ----------
  function parse(text, opts) {
    opts = opts || {};
    if (typeof text !== 'string') return { ok: false, errors: ['Nothing to import.'] };
    const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length;
    if (bytes > LIMITS.maxBytes) return { ok: false, errors: ['File is ' + (bytes / 1048576).toFixed(1) + ' MB. The import limit is ' + (LIMITS.maxBytes / 1048576) + ' MB.'] };
    if (/\u0000/.test(text)) return { ok: false, errors: ['File looks binary. Export the log as JSON, CSV or XML first.'] };
    const format = opts.format || detectFormat(text, opts.fileName);
    if (format === 'evtx') return { ok: false, errors: ['.evtx files are a binary format and are not read here. Export them as XML or CSV in Event Viewer first.'] };
    try {
      const records = format === 'json' ? parseJSON(text) : format === 'ndjson' ? parseNDJSON(text) : format === 'csv' ? parseCSV(text) : parseXML(text);
      return { ok: true, format, records, errors: [] };
    } catch (e) {
      if (e && e.importError) return { ok: false, format, errors: [e.message] };
      if (e instanceof RangeError) return { ok: false, format, errors: ['File is too deeply nested or too large to read safely.'] };
      throw e;
    }
  }

  // ---------- normalize ----------
  function canonicalKey(k) { return ALIASES[String(k).toLowerCase()] || null; }
  function parseTime(v) {
    if (v === undefined || v === null || v === '') return NaN;
    let s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) s = s.replace(' ', 'T') + 'Z';
    const m = s.match(/^(.*\.\d{3})\d+(Z|[+-]\d{2}:?\d{2})?$/);
    if (m) s = m[1] + (m[2] || 'Z');
    const t = Date.parse(s);
    return Number.isFinite(t) ? t : NaN;
  }
  function fnv(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16).padStart(8, '0'); }
  function normLabel(v) {
    const s = String(v).trim().toLowerCase();
    if (['suspicious', 'malicious', 'malicious-sim', 'true', '1', 'yes', 'positive'].includes(s)) return 'suspicious';
    if (['benign', 'false', '0', 'no', 'negative'].includes(s)) return 'benign';
    return null;
  }

  // Map parsed records to a list of normalized records. No redaction yet; see redact().
  function normalize(records) {
    const stats = { total: records.length, kept: 0, duplicates: 0, unsupported: {}, malformed: 0, truncated: 0, droppedFields: {}, nestedFields: 0, badTime: 0, tooManyFields: 0, labeled: 0 };
    const warnings = [];
    const seen = new Set();
    const out = [];
    records.forEach((rec, idx) => {
      if (!isObj(rec) || rec.__bad) { stats.malformed++; if (rec && rec.__bad && warnings.length < 20) warnings.push(rec.__bad); return; }
      const keys = Object.keys(rec);
      if (keys.length > LIMITS.maxFields * 2) { stats.tooManyFields++; return; }
      const f = {}; let host = null, time = NaN, recordId = null, label = null, eid = null;
      for (const k of keys) {
        if (k.startsWith('__nested:')) { stats.nestedFields++; continue; }
        const ck = canonicalKey(k);
        let v = rec[k];
        if (!ck) { stats.droppedFields[clip(k, 40)] = (stats.droppedFields[clip(k, 40)] || 0) + 1; continue; }
        if (typeof v === 'boolean') v = String(v);
        if (typeof v !== 'string' && typeof v !== 'number') { stats.nestedFields++; continue; }
        if (typeof v === 'string' && v.length > LIMITS.maxValue) { v = v.slice(0, LIMITS.maxValue); stats.truncated++; }
        if (ck === 'EventID') eid = Number(v);
        else if (ck === 'Host') host = clip(String(v).trim(), 255);
        else if (ck === 'Time') { if (!Number.isFinite(time)) time = parseTime(v); }
        else if (ck === 'RecordID') recordId = clip(String(v).trim(), 40);
        else if (ck === 'Label') label = normLabel(v);
        else if (ck === 'Provider') { /* informational only */ }
        else f[ck] = ck === 'DestinationPort' && /^\d{1,5}$/.test(String(v)) ? Number(v) : String(v);
      }
      if (!Number.isInteger(eid)) { stats.malformed++; if (warnings.length < 20) warnings.push('Record ' + (idx + 1) + ' has no usable EventID.'); return; }
      if (!SUPPORTED_IDS.includes(eid)) { stats.unsupported[eid] = (stats.unsupported[eid] || 0) + 1; return; }
      if (!Number.isFinite(time)) stats.badTime++;
      const dedupeKey = recordId && host ? 'r|' + host.toLowerCase() + '|' + recordId : 'h|' + fnv(JSON.stringify([eid, host, Number.isFinite(time) ? time : null, Object.keys(f).sort().map(k => [k, f[k]])]));
      if (seen.has(dedupeKey)) { stats.duplicates++; return; }
      seen.add(dedupeKey);
      if (label) stats.labeled++;
      out.push({ idx, eventId: eid, host: host || 'UNKNOWN-HOST', time, recordId, label, fields: f });
      stats.kept++;
    });
    if (stats.badTime) warnings.push(stats.badTime + ' record(s) had no readable time and keep their file order.');
    if (stats.truncated) warnings.push(stats.truncated + ' value(s) were longer than ' + LIMITS.maxValue + ' characters and were cut.');
    const unsup = Object.keys(stats.unsupported);
    if (unsup.length) warnings.push('Skipped unsupported event types: ' + unsup.map(k => k + (KNOWN_UNSUPPORTED[k] ? ' (' + KNOWN_UNSUPPORTED[k] + ')' : '') + ' × ' + stats.unsupported[k]).join(', ') + '.');
    if (stats.duplicates) warnings.push(stats.duplicates + ' duplicate record(s) skipped.');
    const dropped = Object.keys(stats.droppedFields);
    if (dropped.length) warnings.push('Fields PURPLELAB does not use were dropped: ' + dropped.slice(0, 12).join(', ') + (dropped.length > 12 ? ' and ' + (dropped.length - 12) + ' more' : '') + '.');
    return { records: out, stats, warnings };
  }

  // ---------- redaction ----------
  const DEFAULT_REDACTION = { dropCommandLine: true, maskUsers: true, maskHosts: false, terms: [] };
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function planRedaction(recs, opt) {
    const o = Object.assign({}, DEFAULT_REDACTION, opt || {});
    const terms = (Array.isArray(o.terms) ? o.terms : []).map(t => String(t).trim()).filter(t => t.length >= 3).slice(0, LIMITS.maxTerms);
    const userMap = new Map(), hostMap = new Map();
    if (o.maskUsers) for (const r of recs) {
      const u = r.fields.User; if (!u) continue;
      const full = String(u), short = full.includes('\\') ? full.slice(full.lastIndexOf('\\') + 1) : full;
      if (!userMap.has(full.toLowerCase())) userMap.set(full.toLowerCase(), 'USER-' + (userMap.size + 1));
      if (short.length >= 3 && !userMap.has(short.toLowerCase())) userMap.set(short.toLowerCase(), userMap.get(full.toLowerCase()));
    }
    if (o.maskHosts) for (const r of recs) {
      const hh = r.host; if (!hh || hh === 'UNKNOWN-HOST') continue;
      const short = hh.split('.')[0];
      if (!hostMap.has(hh.toLowerCase())) hostMap.set(hh.toLowerCase(), 'HOST-' + (hostMap.size + 1));
      if (short.length >= 3 && !hostMap.has(short.toLowerCase())) hostMap.set(short.toLowerCase(), hostMap.get(hh.toLowerCase()));
    }
    // Longest first so DOMAIN\\alice is replaced before alice.
    const pairs = [...userMap.entries(), ...hostMap.entries()].sort((a, b) => b[0].length - a[0].length).map(([k, v]) => [new RegExp(escRe(k), 'gi'), v]);
    terms.forEach(t => pairs.push([new RegExp(escRe(t), 'gi'), '[REDACTED]']));
    return { o, terms, pairs, users: userMap.size ? new Set(userMap.values()).size : 0, hosts: hostMap.size ? new Set(hostMap.values()).size : 0 };
  }
  function applyText(s, plan) { let x = String(s); for (const [re, v] of plan.pairs) x = x.replace(re, v); return x; }
  function redactRecord(r, plan) {
    const f = {};
    for (const k of Object.keys(r.fields)) {
      if (k === 'CommandLine' && plan.o.dropCommandLine) continue;
      f[k] = typeof r.fields[k] === 'number' ? r.fields[k] : applyText(r.fields[k], plan);
    }
    return Object.assign({}, r, { host: applyText(r.host, plan), fields: f });
  }
  function redact(recs, opt) {
    const plan = planRedaction(recs, opt);
    return { records: recs.map(r => redactRecord(r, plan)), summary: { dropCommandLine: !!plan.o.dropCommandLine, maskUsers: !!plan.o.maskUsers, maskHosts: !!plan.o.maskHosts, terms: plan.terms.length, usersMasked: plan.users, hostsMasked: plan.hosts } };
  }
  function preview(recs, opt, n) {
    const plan = planRedaction(recs, opt);
    return recs.slice(0, n || 3).map(r => ({ before: r, after: redactRecord(r, plan) }));
  }

  // ---------- build an imported run ----------
  function buildRun(recs, meta, pinned) {
    meta = meta || {};
    const provenance = meta.provenance === 'replay' ? 'replay' : 'authorized_import';
    if (provenance === 'authorized_import') {
      const sc = meta.scope || {};
      if (!(sc.authorized === true && sc.exportFile === true && sc.reviewed === true)) throw new Error('Scope confirmation is required for an authorized import.');
    }
    if (!recs.length) throw new Error('No supported events to import.');
    const runId = meta.runId;
    // Order by time; records without a time keep file order after the timed ones.
    const sorted = recs.slice().sort((a, b) => {
      const ta = Number.isFinite(a.time), tb = Number.isFinite(b.time);
      if (ta && tb) return a.time - b.time || a.idx - b.idx;
      if (ta !== tb) return ta ? -1 : 1;
      return a.idx - b.idx;
    });
    const t0 = sorted.find(r => Number.isFinite(r.time)); const base = t0 ? t0.time : PL.VIRTUAL_START;
    let lastOff = 0;
    const events = [], labels = {};
    sorted.forEach((r, i) => {
      const off = Number.isFinite(r.time) ? Math.max(0, r.time - base) : lastOff;
      lastOff = off;
      const id = runId + ':e' + (i + 1);
      const ts = new Date(Number.isFinite(r.time) ? r.time : base + off).toISOString();
      const fields = Object.assign({}, r.fields);
      const pg = fields.ProcessGuid, ppg = fields.ParentProcessGuid;
      delete fields.ProcessGuid; delete fields.ParentProcessGuid;
      const rec = Object.assign({ EventID: r.eventId, Computer: r.host, UtcTime: ts }, r.recordId ? { EventRecordID: r.recordId } : {},
        pg ? { ProcessGuid: pg } : {}, ppg ? { ParentProcessGuid: ppg } : {}, fields,
        { _note: provenance === 'replay' ? 'Replayed fixture record. Only the fields PURPLELAB uses are kept.' : 'Imported record after redaction. Only the fields PURPLELAB uses are kept.' });
      const warnings = [];
      if (r.eventId === 1 && !fields.ParentImage) warnings.push('ParentImage missing in the imported record.');
      if (!Number.isFinite(r.time)) warnings.push('No readable time in the imported record; placed by file order.');
      events.push({ id, run_id: runId, seq: i + 1, offset: off, node_id: null, source: 'import', provider: provenance === 'replay' ? 'Fixture-Replay' : 'Imported-Sysmon',
        event_id: r.eventId, timestamp: ts, host: r.host, process_guid: pg || null, parent_guid: ppg || null,
        fields, raw: clip(JSON.stringify(rec, null, 2), LIMITS.maxRaw), provenance, warnings });
      if (r.label) labels[id] = r.label;
    });
    const runner = new PL.Runner({ events, labels: {}, slots: [], totalMs: Math.max(lastOff, 1) }, pinned || []);
    runner.play(); runner.advance(Number.MAX_SAFE_INTEGER);
    const title = clip(meta.title || ('Import: ' + (meta.fileName || 'file')), 80);
    return {
      id: runId, kind: 'import', scenarioId: null, scenarioTitle: title, scenarioRevision: 0, scenarioEdited: false, scenarioSnapshot: null,
      seed: null, status: 'done', virtualStart: events[0].timestamp, startedAt: meta.now || new Date().toISOString(), totalMs: Math.max(lastOff, 1),
      planned: events.length, events: events.map(e => Object.assign({}, e, { ingested_at: meta.now || new Date().toISOString() })), labels,
      alerts: runner.alerts, pinned: runner.pinned, ruleStats: runner.ruleStats, now: Math.max(lastOff, 1),
      source: { fileName: clip(meta.fileName || 'file', 200), format: meta.format, provenance, importedAt: meta.now || new Date().toISOString(),
        scope: provenance === 'authorized_import' ? { authorized: true, exportFile: true, reviewed: true, note: clip(meta.scope.note || '', 300) } : null,
        redaction: meta.redaction || {}, stats: meta.stats || {}, fixtureId: meta.fixtureId || null },
    };
  }

  // ---------- one call for tests and the UI ----------
  function importText(text, opts) {
    const p = parse(text, opts);
    if (!p.ok) return { ok: false, errors: p.errors };
    const n = normalize(p.records);
    if (!n.records.length) return { ok: false, errors: ['No supported events found (supported event IDs: ' + SUPPORTED_IDS.join(', ') + ').'].concat(n.warnings.slice(0, 5)), stats: n.stats };
    return { ok: true, format: p.format, records: n.records, stats: n.stats, warnings: n.warnings };
  }

  // Bundled fixtures (synthetic, fictional, safe) are filled in by build.js; Node tests read them from fixtures/.
  const FIXTURES = /*FIXTURES*/null;

  const api = { LIMITS, SUPPORTED_IDS, KNOWN_UNSUPPORTED, DEFAULT_REDACTION, FIXTURES, detectFormat, parse, parseXmlTree, normalize, redact, preview, buildRun, importText, parseTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
