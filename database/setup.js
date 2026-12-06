// Creates the database, its tables, triggers and views, then loads the sample data.
//   npm run db:setup          -> (re)create everything from scratch
// The server also calls ensureDatabase() at start-up, so a new cloud database is filled automatically.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { mysqlConfig } = require('../src/db');

// Split a .sql file into statements, honouring DELIMITER lines (used for triggers)
function splitSql(text) {
  const statements = [];
  let delimiter = ';', buffer = '';
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!buffer && (line === '' || line.startsWith('--'))) continue;
    const d = line.match(/^DELIMITER\s+(\S+)/i);
    if (d) { delimiter = d[1]; continue; }
    buffer += rawLine + '\n';
    if (line.endsWith(delimiter)) { statements.push(buffer.trim().slice(0, -delimiter.length).trim()); buffer = ''; }
  }
  if (buffer.trim()) statements.push(buffer.trim());
  return statements.filter(Boolean);
}

async function runSetup(log = console.log) {
  const mysql = require('mysql2/promise');
  const name = process.env.DB_NAME || 'library_db';
  const conn = await mysql.createConnection({ ...mysqlConfig(false), multipleStatements: false });
  await conn.query(`SET time_zone = '${process.env.DB_TIMEZONE || '+05:30'}'`);
  let skippedTriggers = 0;
  for (const file of ['schema.mysql.sql', 'seed.mysql.sql']) {
    const statements = splitSql(fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/library_db/g, name));
    log(`Running ${file} (${statements.length} statements)...`);
    for (const sql of statements) {
      try { await conn.query(sql); }
      catch (e) {
        // Some cloud MySQL services (e.g. TiDB) don't support triggers; the app updates copy status itself
        if (/^CREATE TRIGGER/i.test(sql)) { skippedTriggers++; continue; }
        throw e;
      }
    }
  }
  if (skippedTriggers) log(`Note: this database does not support triggers (${skippedTriggers} skipped). The app keeps copy status up to date itself.`);
  const [[c]] = await conn.query(`SELECT (SELECT COUNT(*) FROM \`${name}\`.books) AS books, (SELECT COUNT(*) FROM \`${name}\`.book_copies) AS copies,
    (SELECT COUNT(*) FROM \`${name}\`.students) AS students, (SELECT COUNT(*) FROM \`${name}\`.loans) AS loans`);
  log(`Database ready: ${c.books} books, ${c.copies} copies, ${c.students} students, ${c.loans} loans.`);
  await conn.end();
}

// Fill the database only if it is empty (used when the server starts)
async function ensureDatabase(log = console.log) {
  const mysql = require('mysql2/promise');
  const name = process.env.DB_NAME || 'library_db';
  const conn = await mysql.createConnection(mysqlConfig(false));
  const [[r]] = await conn.query(`SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'books'`, [name]);
  await conn.end();
  if (r.n) return false;
  log(`Database "${name}" is empty — creating tables and loading the 500 sample books...`);
  await runSetup(log);
  return true;
}

module.exports = { runSetup, ensureDatabase, splitSql };

if (require.main === module) {
  runSetup().then(() => console.log('Start the app with:  npm start   then open http://localhost:' + (process.env.PORT || 3000)))
    .catch(err => {
      console.error('\nSetup failed:', err.message);
      if (err.code === 'ER_ACCESS_DENIED_ERROR') console.error('Check DB_USER and DB_PASSWORD (or DATABASE_URL) in your .env file.');
      if (err.code === 'ECONNREFUSED') console.error('MySQL is not running. Start it (e.g. "brew services start mysql") and try again.');
      process.exit(1);
    });
}
