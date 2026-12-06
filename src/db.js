// Database adapters: the API core talks to MySQL (default) or SQLite through the same small interface.
const fs = require('fs');
const path = require('path');

/* ---------------- MySQL ---------------- */
// Connection settings: DATABASE_URL (from a cloud host) or DB_HOST / DB_USER / ... in .env
function mysqlConfig(withDatabase = true) {
  const cfg = {};
  if (process.env.DATABASE_URL) {
    const u = new URL(process.env.DATABASE_URL);
    Object.assign(cfg, { host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) });
  } else {
    Object.assign(cfg, { host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '' });
  }
  if (withDatabase) cfg.database = process.env.DB_NAME || 'library_db';
  // Cloud databases (TiDB Cloud, Aiven, PlanetScale...) need an encrypted connection
  if (/^(1|true|yes)$/i.test(process.env.DB_SSL || '') || /tidbcloud\.com$/.test(cfg.host)) cfg.ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true };
  return cfg;
}
const DB_TIMEZONE = process.env.DB_TIMEZONE || '+05:30';

function mysqlAdapter() {
  const mysql = require('mysql2/promise');
  const pool = mysql.createPool({
    ...mysqlConfig(),
    waitForConnections: true,
    connectionLimit: 10,
    enableKeepAlive: true,
    dateStrings: true,     // DATE / DATETIME come back as 'YYYY-MM-DD' strings
    decimalNumbers: true,  // DECIMAL comes back as a number
  });
  // Dates such as "today" follow Indian time, whatever time zone the cloud server uses
  pool.pool.on('connection', c => c.query(`SET time_zone = '${DB_TIMEZONE}'`));
  const wrap = conn => ({
    dialect: 'mysql',
    all: async (sql, p = []) => (await conn.query(sql, p))[0],
    get: async (sql, p = []) => (await conn.query(sql, p))[0][0],
    run: async (sql, p = []) => { const [r] = await conn.query(sql, p); return { insertId: r.insertId, changes: r.affectedRows }; },
  });
  const db = wrap(pool);
  db.name = process.env.DB_NAME || 'library_db';
  db.tx = async fn => {
    const conn = await pool.getConnection();
    try { await conn.beginTransaction(); const out = await fn(wrap(conn)); await conn.commit(); return out; }
    catch (e) { await conn.rollback(); throw e; }
    finally { conn.release(); }
  };
  db.introspect = async () => {
    const schema = db.name;
    const [tables] = await pool.query(`SELECT TABLE_NAME AS name, TABLE_TYPE AS type FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?
      ORDER BY TABLE_TYPE, FIELD(TABLE_NAME,'books','book_copies','categories','students','librarians','loans','pickup_requests','payments','reservations','reviews','wishlist','notices','activity_log','settings'), TABLE_NAME`, [schema]);
    for (const t of tables) {
      t.kind = t.type === 'VIEW' ? 'view' : 'table';
      t.rows = (await pool.query(`SELECT COUNT(*) AS n FROM \`${t.name}\``))[0][0].n;
    }
    const [columns] = await pool.query(`SELECT TABLE_NAME AS tbl, COLUMN_NAME AS name, COLUMN_TYPE AS type, COLUMN_KEY AS col_key,
        IS_NULLABLE AS nullable, COLUMN_DEFAULT AS dflt, EXTRA AS extra
      FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION`, [schema]);
    const [relations] = await pool.query(`SELECT TABLE_NAME AS from_table, COLUMN_NAME AS from_column, REFERENCED_TABLE_NAME AS to_table, REFERENCED_COLUMN_NAME AS to_column
      FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME`, [schema]);
    const [triggers] = await pool.query(`SELECT TRIGGER_NAME AS name, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event, EVENT_OBJECT_TABLE AS tbl, ACTION_STATEMENT AS body
      FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?`, [schema]);
    const [[v]] = await pool.query('SELECT VERSION() AS version');
    return { server: { engine: 'MySQL', version: v.version, db: schema }, tables, columns, relations, triggers };
  };
  db.readonly = async sql => {
    const conn = await pool.getConnection();
    try {
      try { await conn.query('START TRANSACTION READ ONLY'); } catch (e) { await conn.query('START TRANSACTION'); }
      const [rows, fields] = await conn.query({ sql, timeout: 5000 });
      await conn.query('ROLLBACK');
      const list = Array.isArray(rows) ? rows : [rows];
      return { columns: fields ? fields.map(f => f.name) : Object.keys(list[0] || {}), rows: list };
    } catch (e) { await conn.query('ROLLBACK').catch(() => {}); throw e; }
    finally { conn.release(); }
  };
  db.close = () => pool.end();
  return db;
}

/* ---------------- SQLite (optional: DB_CLIENT=sqlite, needs Node 22.13+) ---------------- */
function sqliteSetup(file) {
  const { DatabaseSync } = require('node:sqlite');
  const fresh = !fs.existsSync(file);
  const conn = new DatabaseSync(file);
  if (fresh) {
    conn.exec(fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sqlite.sql'), 'utf8'));
    conn.exec(fs.readFileSync(path.join(__dirname, '..', 'database', 'seed.sqlite.sql'), 'utf8'));
  }
  conn.exec('PRAGMA foreign_keys = ON');
  return conn;
}
function sqliteAdapter(file = process.env.SQLITE_FILE || path.join(__dirname, '..', 'database', 'library.sqlite')) {
  const conn = sqliteSetup(file);
  const plain = r => (r ? { ...r } : r);
  const fix = p => p.map(v => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
  let queue = Promise.resolve();
  const db = {
    dialect: 'sqlite',
    name: path.basename(file),
    all: async (sql, p = []) => conn.prepare(sql).all(...fix(p)).map(plain),
    get: async (sql, p = []) => plain(conn.prepare(sql).get(...fix(p))),
    run: async (sql, p = []) => { const r = conn.prepare(sql).run(...fix(p)); return { insertId: Number(r.lastInsertRowid), changes: r.changes }; },
  };
  // SQLite has one connection, so transactions run one after another
  db.tx = fn => {
    const job = queue.then(async () => {
      conn.exec('BEGIN');
      try { const out = await fn(db); conn.exec('COMMIT'); return out; } catch (e) { conn.exec('ROLLBACK'); throw e; }
    });
    queue = job.catch(() => {});
    return job;
  };
  db.introspect = async () => sqliteIntrospect(db);
  db.readonly = async sql => {
    conn.exec('PRAGMA query_only = ON');
    try { const rows = conn.prepare(sql).all().map(plain); return { columns: Object.keys(rows[0] || {}), rows }; }
    finally { conn.exec('PRAGMA query_only = OFF'); }
  };
  return db;
}

const { sqliteIntrospect } = require('../core/api');

function createDb() {
  const client = process.argv.includes('--sqlite') ? 'sqlite' : (process.env.DB_CLIENT || 'mysql').toLowerCase();
  if (client !== 'sqlite') return mysqlAdapter();
  try { return sqliteAdapter(); }
  catch (e) {
    console.error('SQLite mode needs Node.js 22.13 or newer (built-in node:sqlite). ' + e.message);
    process.exit(1);
  }
}

module.exports = { createDb, mysqlAdapter, mysqlConfig, sqliteAdapter, sqliteIntrospect };
