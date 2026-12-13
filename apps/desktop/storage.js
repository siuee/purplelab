/* PURPLELAB desktop storage: a SQLite database (sql.js, WebAssembly) in the app's user-data folder.
 * - Normalized tables with foreign keys and indexes; every save is one transaction.
 * - The database file is written atomically: temp file, fsync, rename.
 * - Backups are copies of the database file; the newest 10 are kept.
 * - Every load and restore is checked with the same validator as browser imports (PL.parseWorkspace).
 * No network, no shell, no paths from the renderer: file names are generated here. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = 'purplelab.sqlite';
const BACKUP_DIR = 'backups';
const KEEP_BACKUPS = 10;
const BACKUP_RE = /^purplelab-\d{8}T\d{6}-\d{3}Z(-[a-z0-9-]{1,24})?\.sqlite$/;

const MIGRATIONS = [
  { version: 1, sql: `
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE scenarios (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE TABLE rules (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL, draft TEXT NOT NULL, pos INTEGER NOT NULL);
    CREATE TABLE rule_versions (rule_id TEXT NOT NULL REFERENCES rules(id) ON DELETE CASCADE, version INTEGER NOT NULL, saved_at TEXT, body TEXT NOT NULL, PRIMARY KEY (rule_id, version));
    CREATE TABLE runs (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('simulation','import')), pos INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE TABLE events (run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, seq INTEGER NOT NULL, id TEXT NOT NULL, event_id INTEGER NOT NULL, host TEXT, ts TEXT,
      provenance TEXT NOT NULL CHECK (provenance IN ('synthetic','replay','authorized_import')), body TEXT NOT NULL, PRIMARY KEY (run_id, seq));
    CREATE INDEX events_by_type ON events(run_id, event_id);
    CREATE INDEX events_by_host ON events(host);
    CREATE TABLE alerts (run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, pos INTEGER NOT NULL, id TEXT NOT NULL, rule_id TEXT, disposition TEXT, body TEXT NOT NULL, PRIMARY KEY (run_id, pos));
    CREATE INDEX alerts_by_rule ON alerts(rule_id);
    CREATE TABLE cases (id TEXT PRIMARY KEY, pos INTEGER NOT NULL, body TEXT NOT NULL);
    CREATE TABLE evaluations (pos INTEGER PRIMARY KEY, rule_id TEXT NOT NULL, body TEXT NOT NULL);
    CREATE INDEX evaluations_by_rule ON evaluations(rule_id);
  ` },
];

function stamp(d) { return d.toISOString().replace(/[-:]/g, '').replace('.', '-'); }

function writeAtomic(file, bytes) {
  const tmp = file + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

class Storage {
  /** @param {object} SQL sql.js module; @param {object} PL domain engine; @param {string} dir user-data folder */
  constructor(SQL, PL, dir, opts) {
    this.SQL = SQL; this.PL = PL; this.dir = dir; this.file = path.join(dir, DB_FILE); this.backupDir = path.join(dir, BACKUP_DIR);
    this.now = (opts && opts.now) || (() => new Date());
    fs.mkdirSync(this.backupDir, { recursive: true, mode: 0o700 });
    this.db = fs.existsSync(this.file) ? new SQL.Database(fs.readFileSync(this.file)) : new SQL.Database();
    this.db.run('PRAGMA foreign_keys = ON');
    this.migrate();
  }
  migrate() {
    this.db.run('CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    const done = new Set(this.all('SELECT version FROM migrations').map(r => r.version));
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      this.tx(() => { this.db.exec(m.sql); this.db.run('INSERT INTO migrations VALUES (?, ?)', [m.version, this.now().toISOString()]); });
    }
    this.flush();
  }
  schemaVersion() { const r = this.all('SELECT MAX(version) AS v FROM migrations'); return r[0].v; }
  all(sql, params) {
    const st = this.db.prepare(sql); const out = [];
    try { if (params) st.bind(params); while (st.step()) out.push(st.getAsObject()); } finally { st.free(); }
    return out;
  }
  tx(fn) {
    this.db.run('BEGIN');
    try { fn(); this.db.run('COMMIT'); } catch (e) { try { this.db.run('ROLLBACK'); } catch (e2) { /* already rolled back */ } throw e; }
  }
  flush() { writeAtomic(this.file, Buffer.from(this.db.export())); this.db.run('PRAGMA foreign_keys = ON'); }

  /** Returns the workspace JSON text, or null for a fresh install. */
  load() {
    const meta = Object.fromEntries(this.all('SELECT key, value FROM meta').map(r => [r.key, r.value]));
    if (!meta.workspace) return null;
    const ws = JSON.parse(meta.workspace);
    ws.scenarios = this.all('SELECT body FROM scenarios ORDER BY rowid').map(r => JSON.parse(r.body));
    const versions = new Map();
    for (const v of this.all('SELECT rule_id, body FROM rule_versions ORDER BY rule_id, version')) {
      if (!versions.has(v.rule_id)) versions.set(v.rule_id, []);
      versions.get(v.rule_id).push(JSON.parse(v.body));
    }
    ws.rules = this.all('SELECT id, enabled, draft FROM rules ORDER BY pos').map(r => ({ id: r.id, enabled: !!r.enabled, draft: JSON.parse(r.draft), versions: versions.get(r.id) || [] }));
    const evs = new Map(), als = new Map();
    for (const e of this.all('SELECT run_id, body FROM events ORDER BY run_id, seq')) { if (!evs.has(e.run_id)) evs.set(e.run_id, []); evs.get(e.run_id).push(JSON.parse(e.body)); }
    for (const a of this.all('SELECT run_id, body FROM alerts ORDER BY run_id, pos')) { if (!als.has(a.run_id)) als.set(a.run_id, []); als.get(a.run_id).push(JSON.parse(a.body)); }
    ws.runs = this.all('SELECT id, body FROM runs ORDER BY pos').map(r => Object.assign(JSON.parse(r.body), { events: evs.get(r.id) || [], alerts: als.get(r.id) || [] }));
    ws.cases = this.all('SELECT body FROM cases ORDER BY pos').map(r => JSON.parse(r.body));
    ws.evaluations = this.all('SELECT body FROM evaluations ORDER BY pos').map(r => JSON.parse(r.body));
    return JSON.stringify(ws);
  }

  /** Validates, then replaces the stored workspace in one transaction and writes the file atomically. */
  save(text) {
    const r = this.PL.parseWorkspace(text);
    if (!r.ok) return { ok: false, errors: r.errors };
    const ws = r.ws;
    const rest = Object.assign({}, ws); ['scenarios', 'rules', 'runs', 'cases', 'evaluations'].forEach(k => delete rest[k]);
    this.tx(() => {
      for (const t of ['evaluations', 'cases', 'alerts', 'events', 'runs', 'rule_versions', 'rules', 'scenarios', 'meta']) this.db.run('DELETE FROM ' + t);
      this.db.run('INSERT INTO meta VALUES (?, ?)', ['workspace', JSON.stringify(rest)]);
      this.db.run('INSERT INTO meta VALUES (?, ?)', ['savedAt', this.now().toISOString()]);
      for (const s of ws.scenarios) this.db.run('INSERT INTO scenarios VALUES (?, ?, ?, ?)', [s.id, s.title, s.revision, JSON.stringify(s)]);
      ws.rules.forEach((rl, i) => {
        this.db.run('INSERT INTO rules VALUES (?, ?, ?, ?)', [rl.id, rl.enabled ? 1 : 0, JSON.stringify(rl.draft), i]);
        for (const v of rl.versions) this.db.run('INSERT INTO rule_versions VALUES (?, ?, ?, ?)', [rl.id, v.version, v.savedAt || null, JSON.stringify(v)]);
      });
      ws.runs.forEach((run, i) => {
        const body = Object.assign({}, run); delete body.events; delete body.alerts;
        this.db.run('INSERT INTO runs VALUES (?, ?, ?, ?)', [run.id, run.kind, i, JSON.stringify(body)]);
        const ins = this.db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        try { run.events.forEach((e, j) => ins.run([run.id, j + 1, e.id, e.event_id, e.host || null, e.timestamp || null, e.provenance, JSON.stringify(e)])); } finally { ins.free(); }
        run.alerts.forEach((a, j) => this.db.run('INSERT INTO alerts VALUES (?, ?, ?, ?, ?, ?)', [run.id, j, a.id, a.rule_id || null, a.disposition || null, JSON.stringify(a)]));
      });
      ws.cases.forEach((c, i) => this.db.run('INSERT INTO cases VALUES (?, ?, ?)', [c.id, i, JSON.stringify(c)]));
      ws.evaluations.forEach((e, i) => this.db.run('INSERT INTO evaluations VALUES (?, ?, ?)', [i, e.ruleId, JSON.stringify(e)]));
      const fk = this.all('PRAGMA foreign_key_check');
      if (fk.length) throw new Error('Foreign key check failed.');
    });
    this.flush();
    return { ok: true, savedAt: this.now().toISOString(), migratedFrom: r.migratedFrom };
  }

  backup(label) {
    const clean = label ? String(label).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) : '';
    const name = 'purplelab-' + stamp(this.now()) + (clean ? '-' + clean : '') + '.sqlite';
    writeAtomic(path.join(this.backupDir, name), Buffer.from(this.db.export()));
    this.db.run('PRAGMA foreign_keys = ON');
    const pruned = this.prune();
    return { ok: true, name, pruned };
  }
  listBackups() {
    return fs.readdirSync(this.backupDir).filter(n => BACKUP_RE.test(n)).sort().reverse()
      .map(n => { const st = fs.statSync(path.join(this.backupDir, n)); return { name: n, bytes: st.size, modified: st.mtime.toISOString() }; });
  }
  prune() {
    const list = this.listBackups(); const gone = [];
    for (const b of list.slice(KEEP_BACKUPS)) { fs.unlinkSync(path.join(this.backupDir, b.name)); gone.push(b.name); }
    return gone;
  }
  /** Restores a named backup after validating it fully. The current state is backed up first. */
  restore(name) {
    if (typeof name !== 'string' || !BACKUP_RE.test(name)) return { ok: false, errors: ['Unknown backup name.'] };
    const file = path.join(this.backupDir, name);
    if (path.dirname(file) !== this.backupDir || !fs.existsSync(file)) return { ok: false, errors: ['Backup not found.'] };
    let text;
    try {
      const probe = new Storage.Probe(this.SQL, fs.readFileSync(file));
      text = probe.text();
    } catch (e) { return { ok: false, errors: ['Backup could not be read: ' + String(e.message).slice(0, 120)] }; }
    if (!text) return { ok: false, errors: ['Backup holds no workspace.'] };
    const v = this.PL.parseWorkspace(text);
    if (!v.ok) return { ok: false, errors: v.errors };
    const safety = this.backup('before-restore');
    const r = this.save(text);
    return r.ok ? { ok: true, text: this.load(), safetyBackup: safety.name } : r;
  }
  close() { this.db.close(); }
}
// Reads a backup file in a separate in-memory database, so a bad backup never touches the live one.
Storage.Probe = class {
  constructor(SQL, bytes) { this.s = Object.create(Storage.prototype); this.s.db = new SQL.Database(bytes); }
  text() { try { return Storage.prototype.load.call(this.s); } finally { this.s.db.close(); } }
};

module.exports = { Storage, KEEP_BACKUPS, BACKUP_RE, DB_FILE, writeAtomic };
