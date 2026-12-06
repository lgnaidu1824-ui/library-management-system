// Library Management System — Express server
require('dotenv').config();
const path = require('path');
const express = require('express');
const { createApi } = require('./core/api');
const { createDb } = require('./src/db');
const auth = require('./src/auth');

const db = createDb();
const api = createApi({ db, auth });
const app = express();
app.use(express.json({ limit: '200kb' }));

// REST API: every /api/... request goes to the API core, and is logged in the terminal
app.all('/api/*', async (req, res) => {
  const started = Date.now();
  const result = await api({
    method: req.method,
    path: req.path.replace(/^\/api/, ''),
    query: req.query,
    body: req.body,
    token: (req.headers.authorization || '').replace(/^Bearer\s+/i, ''),
  });
  if (result.error) console.error(result.error);
  if (result.status === 500 && result.data.detail) {
    const d = result.data.detail;
    if (/ECONNREFUSED/.test(d)) result.data.error = 'Cannot reach MySQL. Is the database server running?';
    if (/Unknown database|ER_BAD_DB/.test(d)) result.data.error = 'Database not found. Run "npm run db:setup" first.';
    delete result.data.detail;
  }
  const colour = result.status >= 400 ? '\x1b[31m' : '\x1b[32m';
  console.log(`${colour}${result.status}\x1b[0m ${req.method.padEnd(6)} ${req.path}  ${Date.now() - started}ms`);
  res.status(result.status).json(result.data);
});

// Website
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

const PORT = Number(process.env.PORT || 3000);
(async () => {
  // On a brand-new (cloud) database, create the tables and load the sample data automatically
  if (db.dialect === 'mysql') {
    try { await require('./database/setup').ensureDatabase(); }
    catch (e) { console.log(`  \x1b[33mCould not prepare the database: ${e.code || e.message}\x1b[0m`); }
  }
  app.listen(PORT, async () => {
    console.log(`\n  Library Management System running at  http://localhost:${PORT}\n`);
    try {
      const r = await db.get('SELECT COUNT(*) AS books FROM books');
      console.log(`  ${db.dialect === 'mysql' ? 'MySQL' : 'SQLite'} connected — ${r.books} books in ${db.name}\n`);
    } catch (e) {
      console.log(`  \x1b[33mDatabase problem: ${e.code || e.message}\x1b[0m`);
      console.log('  Check your .env file (or DATABASE_URL), make sure the database is running, and run "npm run db:setup".\n');
    }
  });
})();
