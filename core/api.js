/* =====================================================================
   Library Management System — API core
   All library rules live here: books, copies, loans, collection requests,
   fines, payments, reservations, reviews, wishlist, notifications, reports.
   The same file runs on the Node server (MySQL) and in the browser preview
   (SQLite via sql.js). It only talks to the database through a small adapter:
     db.all(sql, params)  db.get(sql, params)  db.run(sql, params)
     db.tx(fn)            db.introspect()      db.readonly(sql)
   ===================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LibraryCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  const fail = (status, message) => { throw new ApiError(status, message); };
  const pad = n => String(n).padStart(2, '0');
  const toInt = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };
  const money = n => Math.round(Number(n || 0) * 100) / 100;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const csvCell = v => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

  function createApi({ db, auth, clock = () => new Date() }) {
    const today = () => { const d = clock(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const stamp = () => { const d = clock(); return `${today()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
    const addDays = (date, n) => { const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
    const daysBetween = (a, b) => Math.round((new Date(a + 'T12:00:00') - new Date(b + 'T12:00:00')) / 864e5);

    async function settings(t = db) {
      const rows = await t.all('SELECT name, value FROM settings');
      const s = Object.fromEntries(rows.map(r => [r.name, Number(r.value)]));
      return { loanDays: s.loan_days || 14, finePerDay: s.fine_per_day || 5, maxBooks: s.max_books || 3, blockDuesAbove: s.block_dues_above || 100, maxRenewals: s.max_renewals ?? 1, pickupDays: s.pickup_days || 2 };
    }
    const log = (t, actor, action) => t.run('INSERT INTO activity_log (actor, action, created_at) VALUES (?, ?, ?)', [actor, action, stamp()]);
    const balanceOf = async (t, usn) => { const r = await t.get('SELECT balance FROM v_student_dues WHERE usn = ?', [usn]); if (!r) fail(404, 'Student not found.'); return money(r.balance); };

    // Collection requests that were not picked up in time go back on the shelf
    async function housekeeping() {
      const expired = await db.all(`SELECT request_id, copy_id FROM pickup_requests WHERE status = 'ready' AND expires_on < ?`, [today()]);
      for (const r of expired) {
        await db.run(`UPDATE pickup_requests SET status = 'expired' WHERE request_id = ?`, [r.request_id]);
        await db.run(`UPDATE book_copies SET status = 'available' WHERE copy_id = ? AND status = 'on_hold'`, [r.copy_id]);
      }
    }

    const BOOK_FIELDS = `b.book_id, b.title, b.author, b.isbn, b.category_id, c.name AS category, c.color,
      b.publisher, b.pub_year, b.edition, b.shelf_location, b.description, b.added_on,
      a.total_copies, a.available_copies, a.issued_copies, a.held_copies,
      COALESCE(r.avg_rating, 0) AS avg_rating, COALESCE(r.review_count, 0) AS review_count`;
    const BOOK_FROM = `FROM books b JOIN categories c ON c.category_id = b.category_id
      JOIN v_book_availability a ON a.book_id = b.book_id
      LEFT JOIN v_book_ratings r ON r.book_id = b.book_id`;

    /* ---------- issuing (shared by the desk and by collection hand-over) ---------- */
    async function issueTo(t, user, usn, bookId, copyId, pickupId) {
      const s = await settings(t);
      const stu = await t.get('SELECT usn, full_name FROM students WHERE usn = ? AND is_active = 1', [usn]);
      if (!stu) fail(404, 'No active student with that USN.');
      const book = await t.get('SELECT book_id, title FROM books WHERE book_id = ? AND is_active = 1', [bookId]);
      if (!book) fail(404, 'No book with that ID.');
      const open = (await t.get('SELECT COUNT(*) AS n FROM loans WHERE usn = ? AND return_date IS NULL', [usn])).n;
      const held = (await t.get(`SELECT COUNT(*) AS n FROM pickup_requests WHERE usn = ? AND status = 'ready' AND request_id <> ?`, [usn, pickupId || 0])).n;
      if (open + held >= s.maxBooks) fail(400, `${stu.full_name} already has ${s.maxBooks} books (including collection requests).`);
      const due = await balanceOf(t, usn);
      if (due > s.blockDuesAbove) fail(400, `${stu.full_name} owes ₹${due}. Collect the fine before issuing.`);
      const has = (await t.get(`SELECT COUNT(*) AS n FROM loans l JOIN book_copies c ON c.copy_id = l.copy_id
        WHERE l.usn = ? AND c.book_id = ? AND l.return_date IS NULL`, [usn, bookId])).n;
      if (has) fail(400, `${stu.full_name} already has this book.`);
      let copy = copyId;
      if (!copy) {
        const free = await t.all(`SELECT copy_id FROM book_copies WHERE book_id = ? AND status = 'available' ORDER BY accession_no`, [bookId]);
        if (!free.length) fail(400, 'No copies of this book are on the shelf.');
        const others = (await t.get(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status = 'waiting' AND usn <> ?`, [bookId, usn])).n;
        const mine = (await t.get(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status = 'waiting' AND usn = ?`, [bookId, usn])).n;
        if (!mine && others >= free.length) fail(400, 'The free copies are being held for students who reserved this book.');
        copy = free[0].copy_id;
      }
      const r = await t.run(`INSERT INTO loans (copy_id, usn, issued_by, issue_date, due_date) VALUES (?, ?, ?, ?, ?)`,
        [copy, usn, user.id, today(), addDays(today(), s.loanDays)]);
      await t.run(`UPDATE book_copies SET status = 'issued' WHERE copy_id = ?`, [copy]); // the trigger does this too, where triggers exist
      await t.run(`UPDATE reservations SET status = 'fulfilled' WHERE book_id = ? AND usn = ? AND status = 'waiting'`, [bookId, usn]);
      await log(t, user.name, `Issued "${book.title}" to ${stu.full_name}` + (pickupId ? ' (collection request)' : ''));
      return t.get('SELECT * FROM v_loan_details WHERE loan_id = ?', [r.insertId]);
    }

    /* ---------- notifications ---------- */
    async function notifications(user) {
      const items = [];
      if (user.role === 'student') {
        const notes = await db.all('SELECT notice_id, message, created_at, is_read FROM notices WHERE usn = ? ORDER BY created_at DESC LIMIT 10', [user.id]);
        notes.forEach(n => items.push({ tone: 'info', icon: 'bell', text: n.message, at: n.created_at, unread: !n.is_read, view: 'mine' }));
        const open = await db.all(`SELECT title, due_date, status, fine FROM v_loan_details WHERE usn = ? AND status <> 'returned' ORDER BY due_date`, [user.id]);
        open.forEach(l => {
          const n = daysBetween(l.due_date, today());
          if (n < 0) items.push({ tone: 'bad', icon: 'alert', text: `"${l.title}" is ${plural(-n, 'day')} overdue — fine so far ₹${money(l.fine)}.`, unread: true, view: 'mine' });
          else if (n <= 2) items.push({ tone: 'warn', icon: 'clock', text: `"${l.title}" is due ${n ? 'in ' + plural(n, 'day') : 'today'}.`, unread: true, view: 'mine' });
        });
        const ready = await db.all(`SELECT p.pickup_code, p.expires_on, b.title FROM pickup_requests p JOIN books b ON b.book_id = p.book_id WHERE p.usn = ? AND p.status = 'ready'`, [user.id]);
        ready.forEach(p => items.push({ tone: 'ok', icon: 'bag', text: `"${p.title}" is waiting at the desk. Show code ${p.pickup_code} by ${p.expires_on}.`, unread: true, view: 'mine' }));
        const resv = await db.all(`SELECT b.title FROM reservations r JOIN books b ON b.book_id = r.book_id JOIN v_book_availability a ON a.book_id = r.book_id
          WHERE r.usn = ? AND r.status = 'waiting' AND a.available_copies > 0`, [user.id]);
        resv.forEach(r => items.push({ tone: 'ok', icon: 'check', text: `"${r.title}", which you reserved, is back. Request to collect it now.`, unread: true, view: 'mine' }));
        const wish = await db.all(`SELECT b.title FROM wishlist w JOIN books b ON b.book_id = w.book_id JOIN v_book_availability a ON a.book_id = w.book_id
          WHERE w.usn = ? AND a.available_copies > 0 ORDER BY w.added_on DESC LIMIT 3`, [user.id]);
        wish.forEach(w => items.push({ tone: 'info', icon: 'heart', text: `"${w.title}" from your wishlist is on the shelf.`, unread: false, view: 'wishlist' }));
      } else {
        const p = await db.all(`SELECT p.pickup_code, s.full_name, b.title FROM pickup_requests p JOIN students s ON s.usn = p.usn JOIN books b ON b.book_id = p.book_id
          WHERE p.status = 'ready' ORDER BY p.requested_at`);
        p.forEach(x => items.push({ tone: 'ok', icon: 'bag', text: `${x.full_name} will collect "${x.title}" (code ${x.pickup_code}).`, unread: true, view: 'collect' }));
        const od = await db.get(`SELECT COUNT(*) AS n FROM v_loan_details WHERE status = 'overdue'`);
        if (od.n) items.push({ tone: 'bad', icon: 'alert', text: `${plural(od.n, 'book')} overdue. Send reminders from the dashboard.`, unread: true, view: 'dash' });
        const rr = await db.all(`SELECT b.title, s.full_name FROM reservations r JOIN books b ON b.book_id = r.book_id JOIN students s ON s.usn = r.usn
          JOIN v_book_availability a ON a.book_id = r.book_id WHERE r.status = 'waiting' AND a.available_copies > 0`);
        rr.forEach(r => items.push({ tone: 'warn', icon: 'resv', text: `"${r.title}" is back — reserved by ${r.full_name}.`, unread: true, view: 'resv' }));
        const s = await settings();
        const blocked = await db.get('SELECT COUNT(*) AS n FROM v_student_dues WHERE balance > ?', [s.blockDuesAbove]);
        if (blocked.n) items.push({ tone: 'warn', icon: 'fines', text: `${plural(blocked.n, 'student')} owe more than ₹${s.blockDuesAbove} and cannot borrow.`, unread: false, view: 'fines' });
      }
      return { unread: items.filter(i => i.unread).length, items };
    }

    /* ---------- routes ---------- */
    const routes = [];
    const on = (method, pattern, role, fn) => {
      const keys = [];
      const rx = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
      routes.push({ method, rx, keys, role, fn });
    };

    on('GET', '/health', null, async () => {
      const r = await db.get('SELECT COUNT(*) AS books FROM books');
      return { ok: true, database: db.dialect, books: r.books };
    });

    /* auth */
    on('POST', '/auth/login', null, async ({ body }) => {
      const id = String(body.id || '').trim(), password = String(body.password || '');
      if (!id || !password) fail(400, 'Enter your ID and password.');
      const lib = await db.get('SELECT librarian_id, username, full_name, password_hash FROM librarians WHERE username = ?', [id.toLowerCase()]);
      const stu = await db.get('SELECT usn, full_name, password_hash FROM students WHERE usn = ? AND is_active = 1', [id.toUpperCase()]);
      const tries = body.role === 'librarian' ? [['librarian', lib], ['student', stu]] : [['student', stu], ['librarian', lib]];
      for (const [role, u] of tries) {
        if (u && await auth.verifyPassword(password, u.password_hash)) {
          const user = role === 'librarian' ? { role, id: String(u.librarian_id), name: u.full_name } : { role, id: u.usn, name: u.full_name };
          await log(db, user.name, 'Signed in');
          return { token: await auth.sign(user), user };
        }
      }
      fail(401, "That ID and password don't match.");
    });
    on('GET', '/auth/me', 'any', async ({ user }) => user);
    on('POST', '/auth/change-password', 'any', async ({ user, body }) => {
      if (String(body.next || '').length < 6) fail(400, 'New password must be at least 6 characters.');
      const isLib = user.role === 'librarian';
      const row = isLib ? await db.get('SELECT password_hash FROM librarians WHERE librarian_id = ?', [user.id])
        : await db.get('SELECT password_hash FROM students WHERE usn = ?', [user.id]);
      if (!row || !(await auth.verifyPassword(String(body.current || ''), row.password_hash))) fail(400, 'Current password is wrong.');
      const hash = await auth.hashPassword(String(body.next));
      if (isLib) await db.run('UPDATE librarians SET password_hash = ? WHERE librarian_id = ?', [hash, user.id]);
      else await db.run('UPDATE students SET password_hash = ? WHERE usn = ?', [hash, user.id]);
      await log(db, user.name, 'Changed password');
      return { ok: true };
    });

    on('GET', '/settings', 'any', async () => settings());
    on('GET', '/categories', 'any', async () => db.all(`SELECT c.category_id, c.name, c.color, COUNT(b.book_id) AS books
      FROM categories c LEFT JOIN books b ON b.category_id = c.category_id AND b.is_active = 1
      GROUP BY c.category_id, c.name, c.color ORDER BY c.category_id`));

    /* books */
    on('GET', '/books', 'any', async ({ user, q }) => {
      const limit = Math.min(toInt(q('limit'), 24), 100), page = toInt(q('page'), 1);
      const where = ['b.is_active = 1'], args = [];
      if (q('q')) { const like = `%${q('q')}%`; where.push('(b.title LIKE ? OR b.author LIKE ? OR b.book_id LIKE ? OR b.isbn LIKE ? OR b.publisher LIKE ?)'); args.push(like, like, like, like, like); }
      if (q('category')) { where.push('b.category_id = ?'); args.push(toInt(q('category'), 0)); }
      if (q('available') === '1') where.push('a.available_copies > 0');
      const order = { title: 'b.title', popular: 'loans_count DESC, b.title', newest: 'b.added_on DESC, b.book_id DESC', rating: 'avg_rating DESC, review_count DESC, b.title' }[q('sort')] || 'b.book_id';
      const w = where.join(' AND ');
      const total = (await db.get(`SELECT COUNT(*) AS n ${BOOK_FROM} WHERE ${w}`, args)).n;
      const wishSel = user.role === 'student' ? ', (SELECT COUNT(*) FROM wishlist x WHERE x.book_id = b.book_id AND x.usn = ?) AS in_wishlist' : ', 0 AS in_wishlist';
      const rows = await db.all(`SELECT ${BOOK_FIELDS},
          (SELECT COUNT(*) FROM loans l JOIN book_copies bc ON bc.copy_id = l.copy_id WHERE bc.book_id = b.book_id) AS loans_count ${wishSel}
        ${BOOK_FROM} WHERE ${w} ORDER BY ${order} LIMIT ? OFFSET ?`,
        [...(user.role === 'student' ? [user.id] : []), ...args, limit, (page - 1) * limit]);
      return { total, page, pages: Math.max(1, Math.ceil(total / limit)), rows };
    });

    on('GET', '/books/:id', 'any', async ({ user, params }) => {
      const book = await db.get(`SELECT ${BOOK_FIELDS} ${BOOK_FROM} WHERE b.book_id = ? AND b.is_active = 1`, [params.id]);
      if (!book) fail(404, 'Book not found.');
      book.reservations_waiting = (await db.get(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status = 'waiting'`, [book.book_id])).n;
      book.reviews = await db.all(`SELECT r.review_id, r.rating, r.comment, r.created_at, r.usn, s.full_name AS student_name FROM reviews r JOIN students s ON s.usn = r.usn
        WHERE r.book_id = ? ORDER BY r.created_at DESC LIMIT 20`, [book.book_id]);
      if (user.role === 'librarian') {
        book.copies = await db.all(`SELECT c.copy_id, c.accession_no, c.status, l.loan_id, l.usn, s.full_name AS student_name, l.due_date,
            p.request_id, p.pickup_code, ps.full_name AS pickup_name
          FROM book_copies c
          LEFT JOIN loans l ON l.copy_id = c.copy_id AND l.return_date IS NULL
          LEFT JOIN students s ON s.usn = l.usn
          LEFT JOIN pickup_requests p ON p.copy_id = c.copy_id AND p.status = 'ready'
          LEFT JOIN students ps ON ps.usn = p.usn
          WHERE c.book_id = ? AND c.status <> 'withdrawn' ORDER BY c.accession_no`, [book.book_id]);
        book.reservations = await db.all(`SELECT r.reservation_id, r.usn, s.full_name AS student_name, r.reserved_on FROM reservations r
          JOIN students s ON s.usn = r.usn WHERE r.book_id = ? AND r.status = 'waiting' ORDER BY r.reserved_on`, [book.book_id]);
        book.history = await db.all(`SELECT loan_id, usn, student_name, issue_date, return_date, status, fine FROM v_loan_details
          WHERE book_id = ? ORDER BY issue_date DESC, loan_id DESC LIMIT 12`, [book.book_id]);
      } else {
        const id = user.id;
        book.i_have_it = (await db.get(`SELECT COUNT(*) AS n FROM loans l JOIN book_copies c ON c.copy_id = l.copy_id WHERE c.book_id = ? AND l.usn = ? AND l.return_date IS NULL`, [book.book_id, id])).n > 0;
        const r = await db.get(`SELECT reservation_id FROM reservations WHERE book_id = ? AND usn = ? AND status = 'waiting'`, [book.book_id, id]);
        book.my_reservation = r ? r.reservation_id : null;
        book.my_pickup = (await db.get(`SELECT request_id, pickup_code, expires_on FROM pickup_requests WHERE book_id = ? AND usn = ? AND status = 'ready'`, [book.book_id, id])) || null;
        book.in_wishlist = (await db.get('SELECT COUNT(*) AS n FROM wishlist WHERE book_id = ? AND usn = ?', [book.book_id, id])).n > 0;
        book.can_review = (await db.get(`SELECT COUNT(*) AS n FROM loans l JOIN book_copies c ON c.copy_id = l.copy_id WHERE c.book_id = ? AND l.usn = ?`, [book.book_id, id])).n > 0;
        book.my_review = book.reviews.find(x => x.usn === id) || null;
      }
      return book;
    });

    function readBook(b) {
      const title = String(b.title || '').trim(), author = String(b.author || '').trim(), copies = parseInt(b.copies, 10);
      if (!title || !author) fail(400, 'Title and author are required.');
      if (!Number.isInteger(copies) || copies < 1 || copies > 50) fail(400, 'Copies must be between 1 and 50.');
      const year = parseInt(b.pub_year, 10);
      return { title, author, copies, isbn: String(b.isbn || '').trim() || null, category_id: toInt(b.category_id, 1),
        publisher: String(b.publisher || '').trim() || null, pub_year: Number.isInteger(year) ? year : null,
        edition: String(b.edition || '').trim() || null, shelf_location: String(b.shelf_location || '').trim() || null, description: String(b.description || '').trim() || null };
    }
    async function addCopies(t, bookId, count) {
      const next = ((await t.get('SELECT MAX(accession_no) AS m FROM book_copies')).m || 10000) + 1;
      const last = Math.max(0, ...(await t.all('SELECT copy_id FROM book_copies WHERE book_id = ?', [bookId])).map(r => parseInt(r.copy_id.split('-C')[1], 10) || 0));
      for (let i = 0; i < count; i++) {
        await t.run('INSERT INTO book_copies (copy_id, book_id, accession_no, status, added_on) VALUES (?, ?, ?, ?, ?)', [`${bookId}-C${last + i + 1}`, bookId, next + i, 'available', today()]);
      }
    }
    on('POST', '/books', 'librarian', async ({ user, body }) => {
      const b = readBook(body);
      return db.tx(async t => {
        const max = Math.max(0, ...(await t.all('SELECT book_id FROM books')).map(r => parseInt(r.book_id.slice(3), 10) || 0));
        const id = 'BK-' + String(max + 1).padStart(4, '0');
        await t.run(`INSERT INTO books (book_id, title, author, isbn, category_id, publisher, pub_year, edition, shelf_location, description, is_active, added_on)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`, [id, b.title, b.author, b.isbn, b.category_id, b.publisher, b.pub_year, b.edition, b.shelf_location, b.description, today()]);
        await addCopies(t, id, b.copies);
        await log(t, user.name, `Added "${b.title}" (${plural(b.copies, 'copy').replace('copys', 'copies')})`);
        return { book_id: id };
      });
    });
    on('PUT', '/books/:id', 'librarian', async ({ user, body, params }) => {
      const b = readBook(body);
      return db.tx(async t => {
        const book = await t.get('SELECT book_id FROM books WHERE book_id = ? AND is_active = 1', [params.id]);
        if (!book) fail(404, 'Book not found.');
        await t.run(`UPDATE books SET title = ?, author = ?, isbn = ?, category_id = ?, publisher = ?, pub_year = ?, edition = ?, shelf_location = ?, description = ? WHERE book_id = ?`,
          [b.title, b.author, b.isbn, b.category_id, b.publisher, b.pub_year, b.edition, b.shelf_location, b.description, book.book_id]);
        const copies = await t.all(`SELECT copy_id, status FROM book_copies WHERE book_id = ? AND status <> 'withdrawn' ORDER BY accession_no DESC`, [book.book_id]);
        if (b.copies > copies.length) await addCopies(t, book.book_id, b.copies - copies.length);
        if (b.copies < copies.length) {
          const free = copies.filter(c => c.status === 'available'), remove = copies.length - b.copies;
          if (remove > free.length) fail(400, `Only ${plural(free.length, 'copy').replace('copys', 'copies')} on the shelf; the rest are out or on hold.`);
          for (const c of free.slice(0, remove)) await t.run(`UPDATE book_copies SET status = 'withdrawn' WHERE copy_id = ?`, [c.copy_id]);
        }
        await log(t, user.name, `Updated "${b.title}"`);
        return { ok: true };
      });
    });
    on('DELETE', '/books/:id', 'librarian', async ({ user, params }) => {
      const a = await db.get('SELECT title, issued_copies, held_copies FROM v_book_availability WHERE book_id = ?', [params.id]);
      if (!a) fail(404, 'Book not found.');
      if (a.issued_copies > 0 || a.held_copies > 0) fail(400, 'Copies of this book are out or on hold.');
      await db.tx(async t => {
        await t.run('UPDATE books SET is_active = 0 WHERE book_id = ?', [params.id]);
        await t.run(`UPDATE book_copies SET status = 'withdrawn' WHERE book_id = ?`, [params.id]);
        await t.run(`UPDATE reservations SET status = 'cancelled' WHERE book_id = ? AND status = 'waiting'`, [params.id]);
        await t.run('DELETE FROM wishlist WHERE book_id = ?', [params.id]);
        await log(t, user.name, `Withdrew "${a.title}" from the catalogue`);
      });
      return { ok: true };
    });

    /* reviews */
    on('POST', '/books/:id/reviews', 'student', async ({ user, params, body }) => {
      const rating = parseInt(body.rating, 10);
      if (!(rating >= 1 && rating <= 5)) fail(400, 'Choose 1 to 5 stars.');
      const comment = String(body.comment || '').trim().slice(0, 500) || null;
      const book = await db.get('SELECT title FROM books WHERE book_id = ?', [params.id]);
      if (!book) fail(404, 'Book not found.');
      const borrowed = (await db.get(`SELECT COUNT(*) AS n FROM loans l JOIN book_copies c ON c.copy_id = l.copy_id WHERE c.book_id = ? AND l.usn = ?`, [params.id, user.id])).n;
      if (!borrowed) fail(400, 'You can review books you have borrowed.');
      const old = await db.get('SELECT review_id FROM reviews WHERE book_id = ? AND usn = ?', [params.id, user.id]);
      if (old) await db.run('UPDATE reviews SET rating = ?, comment = ?, created_at = ? WHERE review_id = ?', [rating, comment, stamp(), old.review_id]);
      else await db.run('INSERT INTO reviews (book_id, usn, rating, comment, created_at) VALUES (?, ?, ?, ?, ?)', [params.id, user.id, rating, comment, stamp()]);
      await log(db, user.name, `Rated "${book.title}" ${rating}/5`);
      return { ok: true };
    });

    /* wishlist */
    on('GET', '/my/wishlist', 'student', async ({ user }) => db.all(`SELECT ${BOOK_FIELDS}, w.added_on AS wished_on ${BOOK_FROM}
      JOIN wishlist w ON w.book_id = b.book_id WHERE w.usn = ? AND b.is_active = 1 ORDER BY w.added_on DESC`, [user.id]));
    on('POST', '/wishlist', 'student', async ({ user, body }) => {
      const book = await db.get('SELECT book_id FROM books WHERE book_id = ? AND is_active = 1', [String(body.book_id || '')]);
      if (!book) fail(404, 'Book not found.');
      const has = await db.get('SELECT COUNT(*) AS n FROM wishlist WHERE usn = ? AND book_id = ?', [user.id, book.book_id]);
      if (!has.n) await db.run('INSERT INTO wishlist (usn, book_id, added_on) VALUES (?, ?, ?)', [user.id, book.book_id, today()]);
      return { ok: true, in_wishlist: true };
    });
    on('DELETE', '/wishlist/:id', 'student', async ({ user, params }) => {
      await db.run('DELETE FROM wishlist WHERE usn = ? AND book_id = ?', [user.id, params.id]);
      return { ok: true, in_wishlist: false };
    });

    /* loans */
    on('GET', '/loans', 'librarian', async ({ q }) => {
      const limit = toInt(q('limit'), 50), page = toInt(q('page'), 1), where = [], args = [];
      const st = q('status');
      if (st === 'active') where.push(`status <> 'returned'`);
      else if (st === 'overdue' || st === 'returned') { where.push('status = ?'); args.push(st); }
      if (q('q')) { const like = `%${q('q')}%`; where.push('(title LIKE ? OR student_name LIKE ? OR usn LIKE ? OR copy_id LIKE ? OR loan_id = ?)'); args.push(like, like, like, like, toInt(q('q'), 0)); }
      const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
      const total = (await db.get(`SELECT COUNT(*) AS n FROM v_loan_details ${w}`, args)).n;
      const rows = await db.all(`SELECT * FROM v_loan_details ${w} ORDER BY (status = 'returned'), due_date, loan_id DESC LIMIT ? OFFSET ?`, [...args, limit, (page - 1) * limit]);
      return { total, page, pages: Math.max(1, Math.ceil(total / limit)), rows };
    });
    on('GET', '/my/loans', 'student', async ({ user }) => {
      const s = await settings();
      const rows = await db.all(`SELECT * FROM v_loan_details WHERE usn = ? ORDER BY (status = 'returned'), due_date, issue_date DESC`, [user.id]);
      const waiting = await db.all(`SELECT book_id, usn FROM reservations WHERE status = 'waiting'`);
      rows.forEach(l => { l.can_renew = l.status === 'active' && l.renew_count < s.maxRenewals && !waiting.some(r => r.book_id === l.book_id && r.usn !== l.usn); });
      return rows;
    });
    on('POST', '/loans/issue', 'librarian', async ({ user, body }) =>
      db.tx(t => issueTo(t, user, String(body.usn || '').trim().toUpperCase(), String(body.book_id || '').trim().toUpperCase())));
    on('POST', '/loans/:id/return', 'librarian', async ({ user, params }) => {
      const s = await settings();
      const loan = await db.get('SELECT * FROM v_loan_details WHERE loan_id = ?', [params.id]);
      if (!loan || loan.return_date) fail(400, 'This loan is already closed.');
      const fine = Math.max(daysBetween(today(), loan.due_date), 0) * s.finePerDay;
      await db.run('UPDATE loans SET return_date = ?, fine_amount = ? WHERE loan_id = ? AND return_date IS NULL', [today(), fine, loan.loan_id]);
      await db.run(`UPDATE book_copies SET status = 'available' WHERE copy_id = ? AND status = 'issued'`, [loan.copy_id]);
      const hold = await db.get(`SELECT s.full_name FROM reservations r JOIN students s ON s.usn = r.usn WHERE r.book_id = ? AND r.status = 'waiting' ORDER BY r.reserved_on LIMIT 1`, [loan.book_id]);
      await log(db, user.name, `${loan.student_name} returned "${loan.title}"` + (fine ? ` — fine ₹${fine}` : ''));
      return { ...(await db.get('SELECT * FROM v_loan_details WHERE loan_id = ?', [loan.loan_id])), hold_for: hold ? hold.full_name : null };
    });
    on('POST', '/loans/:id/renew', 'any', async ({ user, params }) => {
      const s = await settings();
      const loan = await db.get('SELECT * FROM v_loan_details WHERE loan_id = ?', [params.id]);
      if (!loan) fail(404, 'Loan not found.');
      if (user.role === 'student' && loan.usn !== user.id) fail(403, 'This is not your loan.');
      if (loan.status !== 'active') fail(400, loan.status === 'overdue' ? 'Overdue books must be returned first.' : 'This loan is closed.');
      if (loan.renew_count >= s.maxRenewals) fail(400, 'This book has already been renewed.');
      const w = (await db.get(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status = 'waiting' AND usn <> ?`, [loan.book_id, loan.usn])).n;
      if (w) fail(400, 'Another student has reserved this book, so it cannot be renewed.');
      const due = addDays(loan.due_date, s.loanDays);
      await db.run('UPDATE loans SET due_date = ?, renew_count = renew_count + 1 WHERE loan_id = ?', [due, loan.loan_id]);
      await log(db, user.name, `Renewed "${loan.title}" until ${due}`);
      return db.get('SELECT * FROM v_loan_details WHERE loan_id = ?', [loan.loan_id]);
    });
    on('POST', '/loans/:id/remind', 'librarian', async ({ user, params }) => {
      const loan = await db.get('SELECT * FROM v_loan_details WHERE loan_id = ?', [params.id]);
      if (!loan || loan.return_date) fail(400, 'This loan is closed.');
      const msg = loan.status === 'overdue'
        ? `Reminder: "${loan.title}" was due on ${loan.due_date} and is ${plural(loan.days_late, 'day')} overdue (fine ₹${money(loan.fine)}). Please return it.`
        : `Reminder: "${loan.title}" is due on ${loan.due_date}.`;
      await db.run('INSERT INTO notices (usn, message, created_at, is_read) VALUES (?, ?, ?, 0)', [loan.usn, msg, stamp()]);
      await log(db, user.name, `Sent a reminder to ${loan.student_name} for "${loan.title}"`);
      return { ok: true };
    });

    /* collection requests ("collect from library") */
    on('POST', '/pickups', 'student', async ({ user, body }) => {
      const bookId = String(body.book_id || '');
      return db.tx(async t => {
        const s = await settings(t);
        const book = await t.get('SELECT book_id, title FROM books WHERE book_id = ? AND is_active = 1', [bookId]);
        if (!book) fail(404, 'Book not found.');
        const dup = (await t.get(`SELECT COUNT(*) AS n FROM pickup_requests WHERE book_id = ? AND usn = ? AND status = 'ready'`, [bookId, user.id])).n;
        if (dup) fail(400, 'You already have a collection request for this book.');
        const has = (await t.get(`SELECT COUNT(*) AS n FROM loans l JOIN book_copies c ON c.copy_id = l.copy_id WHERE c.book_id = ? AND l.usn = ? AND l.return_date IS NULL`, [bookId, user.id])).n;
        if (has) fail(400, 'You already have this book.');
        const open = (await t.get('SELECT COUNT(*) AS n FROM loans WHERE usn = ? AND return_date IS NULL', [user.id])).n;
        const held = (await t.get(`SELECT COUNT(*) AS n FROM pickup_requests WHERE usn = ? AND status = 'ready'`, [user.id])).n;
        if (open + held >= s.maxBooks) fail(400, `You can hold up to ${s.maxBooks} books at a time, including collection requests.`);
        const due = await balanceOf(t, user.id);
        if (due > s.blockDuesAbove) fail(400, `Please clear your dues (₹${due}) before borrowing more books.`);
        const free = await t.all(`SELECT copy_id FROM book_copies WHERE book_id = ? AND status = 'available' ORDER BY accession_no`, [bookId]);
        if (!free.length) fail(400, 'No copies are on the shelf right now. Reserve it instead.');
        const others = (await t.get(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status = 'waiting' AND usn <> ?`, [bookId, user.id])).n;
        const mine = (await t.get(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status = 'waiting' AND usn = ?`, [bookId, user.id])).n;
        if (!mine && others >= free.length) fail(400, 'The free copies are held for students who reserved this book first.');
        const code = Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
        const expires = addDays(today(), s.pickupDays);
        await t.run(`UPDATE book_copies SET status = 'on_hold' WHERE copy_id = ?`, [free[0].copy_id]);
        const r = await t.run(`INSERT INTO pickup_requests (book_id, copy_id, usn, pickup_code, requested_at, expires_on, status) VALUES (?, ?, ?, ?, ?, ?, 'ready')`,
          [bookId, free[0].copy_id, user.id, code, stamp(), expires]);
        if (mine) await t.run(`UPDATE reservations SET status = 'fulfilled' WHERE book_id = ? AND usn = ? AND status = 'waiting'`, [bookId, user.id]);
        await log(t, user.name, `Requested to collect "${book.title}" (code ${code})`);
        return { request_id: r.insertId, pickup_code: code, expires_on: expires, copy_id: free[0].copy_id, title: book.title };
      });
    });
    on('GET', '/pickups', 'any', async ({ user }) => {
      const base = `SELECT p.request_id, p.book_id, b.title, b.author, c.color, p.copy_id, bc.accession_no, b.shelf_location, p.usn, s.full_name AS student_name,
          p.pickup_code, p.requested_at, p.expires_on, p.status, p.loan_id
        FROM pickup_requests p JOIN books b ON b.book_id = p.book_id JOIN categories c ON c.category_id = b.category_id
        JOIN students s ON s.usn = p.usn JOIN book_copies bc ON bc.copy_id = p.copy_id`;
      if (user.role === 'student') return { ready: await db.all(`${base} WHERE p.usn = ? AND p.status = 'ready' ORDER BY p.requested_at DESC`, [user.id]), recent: [] };
      return {
        ready: await db.all(`${base} WHERE p.status = 'ready' ORDER BY p.requested_at`),
        recent: await db.all(`${base} WHERE p.status <> 'ready' ORDER BY p.requested_at DESC LIMIT 15`),
      };
    });
    on('POST', '/pickups/:id/handover', 'librarian', async ({ user, params, body }) => db.tx(async t => {
      const p = await t.get(`SELECT * FROM pickup_requests WHERE request_id = ?`, [params.id]);
      if (!p || p.status !== 'ready') fail(400, 'This request is no longer waiting.');
      if (body.code && String(body.code).trim().toUpperCase() !== p.pickup_code) fail(400, 'That pickup code does not match.');
      const loan = await issueTo(t, user, p.usn, p.book_id, p.copy_id, p.request_id);
      await t.run(`UPDATE pickup_requests SET status = 'collected', loan_id = ? WHERE request_id = ?`, [loan.loan_id, p.request_id]);
      return loan;
    }));
    on('DELETE', '/pickups/:id', 'any', async ({ user, params }) => {
      const p = await db.get(`SELECT p.*, b.title FROM pickup_requests p JOIN books b ON b.book_id = p.book_id WHERE request_id = ?`, [params.id]);
      if (!p || p.status !== 'ready') fail(404, 'Request not found.');
      if (user.role === 'student' && p.usn !== user.id) fail(403, 'This is not your request.');
      await db.tx(async t => {
        await t.run(`UPDATE pickup_requests SET status = 'cancelled' WHERE request_id = ?`, [p.request_id]);
        await t.run(`UPDATE book_copies SET status = 'available' WHERE copy_id = ? AND status = 'on_hold'`, [p.copy_id]);
        await log(t, user.name, `Cancelled the collection request for "${p.title}"`);
      });
      return { ok: true };
    });

    /* students */
    on('GET', '/students', 'librarian', async ({ q }) => {
      const args = []; let where = '';
      if (q('q')) { const like = `%${q('q')}%`; where = 'WHERE s.usn LIKE ? OR s.full_name LIKE ? OR s.department LIKE ?'; args.push(like, like, like); }
      const rows = await db.all(`SELECT s.usn, s.full_name, s.department, s.semester, s.email, s.phone, s.joined_on, s.is_active, d.balance AS dues
        FROM students s JOIN v_student_dues d ON d.usn = s.usn ${where} ORDER BY s.full_name`, args);
      const open = await db.all(`SELECT usn, book_id, title, due_date, status FROM v_loan_details WHERE status <> 'returned' ORDER BY due_date`);
      const picks = await db.all(`SELECT p.usn, b.title FROM pickup_requests p JOIN books b ON b.book_id = p.book_id WHERE p.status = 'ready'`);
      rows.forEach(r => { r.current = open.filter(l => l.usn === r.usn); r.books_out = r.current.length; r.pickups = picks.filter(p => p.usn === r.usn).map(p => p.title); });
      return rows;
    });
    async function readStudent(body) {
      const usn = String(body.usn || '').trim().toUpperCase(), name = String(body.full_name || '').trim();
      if (!/^[A-Z0-9]{6,12}$/.test(usn)) fail(400, 'USN should be 6–12 letters and digits, e.g. 1BY23CS012.');
      if (!name) fail(400, 'Name is required.');
      const sem = parseInt(body.semester, 10);
      if (!(sem >= 1 && sem <= 8)) fail(400, 'Semester must be 1 to 8.');
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Enter a valid email.');
      const phone = String(body.phone || '').replace(/\D/g, '');
      if (!/^\d{10}$/.test(phone)) fail(400, 'Phone must be 10 digits.');
      const dup = await db.get('SELECT usn, email FROM students WHERE usn = ? OR email = ?', [usn, email]);
      if (dup) fail(400, dup.usn === usn ? 'This USN is already registered. Sign in instead.' : 'This email is already registered.');
      return { usn, name, sem, email, phone, department: String(body.department || 'CSE').slice(0, 10) };
    }
    on('POST', '/students', 'librarian', async ({ user, body }) => {
      const s = await readStudent(body);
      await db.run(`INSERT INTO students (usn, full_name, department, semester, email, phone, password_hash, joined_on, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [s.usn, s.name, s.department, s.sem, s.email, s.phone, await auth.hashPassword('student123'), today()]);
      await log(db, user.name, `Registered ${s.name} (${s.usn})`);
      return { usn: s.usn };
    });
    // Students can create their own account from the sign-in page
    on('POST', '/auth/register', null, async ({ body }) => {
      const password = String(body.password || '');
      if (password.length < 6) fail(400, 'Password must be at least 6 characters.');
      const s = await readStudent(body);
      await db.run(`INSERT INTO students (usn, full_name, department, semester, email, phone, password_hash, joined_on, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [s.usn, s.name, s.department, s.sem, s.email, s.phone, await auth.hashPassword(password), today()]);
      await log(db, s.name, `Joined the library (${s.usn}, ${s.department})`);
      const user = { role: 'student', id: s.usn, name: s.name };
      return { token: await auth.sign(user), user };
    });
    on('GET', '/students/:usn', 'any', async ({ user, params }) => {
      const usn = params.usn.toUpperCase();
      if (user.role === 'student' && user.id !== usn) fail(403, 'You can only view your own profile.');
      const s = await db.get(`SELECT s.usn, s.full_name, s.department, s.semester, s.email, s.phone, s.joined_on, s.is_active, d.total_fines, d.total_paid, d.balance
        FROM students s JOIN v_student_dues d ON d.usn = s.usn WHERE s.usn = ?`, [usn]);
      if (!s) fail(404, 'Student not found.');
      s.loans = await db.all('SELECT * FROM v_loan_details WHERE usn = ? ORDER BY (status = \'returned\'), issue_date DESC', [usn]);
      s.payments = await db.all('SELECT * FROM payments WHERE usn = ? ORDER BY paid_on DESC', [usn]);
      s.pickups = await db.all(`SELECT p.request_id, b.title, p.pickup_code, p.expires_on FROM pickup_requests p JOIN books b ON b.book_id = p.book_id WHERE p.usn = ? AND p.status = 'ready'`, [usn]);
      s.reviews = (await db.get('SELECT COUNT(*) AS n FROM reviews WHERE usn = ?', [usn])).n;
      return s;
    });

    /* fines & payments */
    on('GET', '/fines', 'librarian', async () => db.all('SELECT * FROM v_student_dues WHERE balance > 0 ORDER BY balance DESC'));
    on('GET', '/payments', 'any', async ({ user }) => {
      const own = user.role === 'student';
      return db.all(`SELECT p.*, s.full_name AS student_name FROM payments p JOIN students s ON s.usn = p.usn ${own ? 'WHERE p.usn = ?' : ''} ORDER BY p.paid_on DESC LIMIT 200`, own ? [user.id] : []);
    });
    on('GET', '/my/dues', 'student', async ({ user }) => {
      const d = await db.get('SELECT * FROM v_student_dues WHERE usn = ?', [user.id]);
      d.items = await db.all('SELECT loan_id, title, days_late, fine, status FROM v_loan_details WHERE usn = ? AND fine > 0 ORDER BY issue_date DESC', [user.id]);
      return d;
    });
    // Simulated gateway. For real payments, create a Razorpay order here and verify its signature before saving.
    on('POST', '/payments/pay', 'student', async ({ user, body }) => {
      if (!['UPI', 'Card', 'Net banking'].includes(body.method)) fail(400, 'Choose UPI, card or net banking.');
      const due = await balanceOf(db, user.id), amount = money(body.amount);
      if (!(amount > 0)) fail(400, 'Enter an amount.');
      if (amount > due) fail(400, `You only owe ₹${due}.`);
      const reference = 'TXN' + String(Math.floor(1e7 + Math.random() * 9e7));
      const r = await db.run('INSERT INTO payments (usn, amount, method, reference, paid_on) VALUES (?, ?, ?, ?, ?)', [user.id, amount, body.method, reference, stamp()]);
      await log(db, user.name, `Paid ₹${amount} online (${body.method})`);
      return { ...(await db.get('SELECT * FROM payments WHERE payment_id = ?', [r.insertId])), balance: await balanceOf(db, user.id) };
    });
    on('POST', '/payments/record', 'librarian', async ({ user, body }) => {
      const usn = String(body.usn || '').toUpperCase(), method = body.method;
      if (!['Cash', 'UPI', 'Waiver'].includes(method)) fail(400, 'Choose cash, UPI or waiver.');
      const due = await balanceOf(db, usn), amount = money(body.amount);
      if (!(amount > 0) || amount > due) fail(400, `Amount must be between ₹1 and ₹${due}.`);
      const reference = method === 'Waiver' ? 'Waived by librarian' : 'DESK-' + String(Date.now()).slice(-6);
      await db.run('INSERT INTO payments (usn, amount, method, reference, paid_on, recorded_by) VALUES (?, ?, ?, ?, ?, ?)', [usn, amount, method, reference, stamp(), user.id]);
      const s = await db.get('SELECT full_name FROM students WHERE usn = ?', [usn]);
      await log(db, user.name, `${method === 'Waiver' ? 'Waived' : 'Collected'} ₹${amount} ${method === 'Waiver' ? 'for' : 'from'} ${s.full_name}`);
      return { ok: true, balance: await balanceOf(db, usn) };
    });

    /* reservations */
    on('GET', '/reservations', 'any', async ({ user }) => {
      const own = user.role === 'student';
      return db.all(`SELECT r.reservation_id, r.book_id, b.title, b.author, c.color, r.usn, s.full_name AS student_name, r.reserved_on, a.available_copies
        FROM reservations r JOIN books b ON b.book_id = r.book_id JOIN categories c ON c.category_id = b.category_id JOIN students s ON s.usn = r.usn
        JOIN v_book_availability a ON a.book_id = r.book_id
        WHERE r.status = 'waiting' ${own ? 'AND r.usn = ?' : ''} ORDER BY r.reserved_on, r.reservation_id`, own ? [user.id] : []);
    });
    on('POST', '/reservations', 'student', async ({ user, body }) => {
      const bookId = String(body.book_id || '');
      const a = await db.get('SELECT title, available_copies FROM v_book_availability WHERE book_id = ?', [bookId]);
      if (!a) fail(404, 'Book not found.');
      if (a.available_copies > 0) fail(400, 'Copies are on the shelf — request to collect one instead.');
      const dup = await db.get(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND usn = ? AND status = 'waiting'`, [bookId, user.id]);
      if (dup.n) fail(400, 'You have already reserved this book.');
      await db.run(`INSERT INTO reservations (book_id, usn, reserved_on, status) VALUES (?, ?, ?, 'waiting')`, [bookId, user.id, today()]);
      const pos = (await db.get(`SELECT COUNT(*) AS n FROM reservations WHERE book_id = ? AND status = 'waiting'`, [bookId])).n;
      await log(db, user.name, `Reserved "${a.title}"`);
      return { ok: true, position: pos };
    });
    on('DELETE', '/reservations/:id', 'any', async ({ user, params }) => {
      const r = await db.get(`SELECT r.*, b.title FROM reservations r JOIN books b ON b.book_id = r.book_id WHERE reservation_id = ?`, [params.id]);
      if (!r || r.status !== 'waiting') fail(404, 'Reservation not found.');
      if (user.role === 'student' && r.usn !== user.id) fail(403, 'This is not your reservation.');
      await db.run(`UPDATE reservations SET status = 'cancelled' WHERE reservation_id = ?`, [r.reservation_id]);
      await log(db, user.name, `Cancelled reservation for "${r.title}"`);
      return { ok: true };
    });

    /* notifications */
    on('GET', '/notifications', 'any', async ({ user }) => notifications(user));
    on('POST', '/notifications/read', 'student', async ({ user }) => { await db.run('UPDATE notices SET is_read = 1 WHERE usn = ?', [user.id]); return { ok: true }; });

    /* dashboards */
    on('GET', '/dashboard', 'librarian', async () => {
      const t = today();
      const one = async (sql, p = []) => Number((await db.get(sql, p)).n || 0);
      const totals = {
        titles: await one('SELECT COUNT(*) AS n FROM books WHERE is_active = 1'),
        copies: await one(`SELECT COUNT(*) AS n FROM book_copies WHERE status <> 'withdrawn'`),
        on_loan: await one('SELECT COUNT(*) AS n FROM loans WHERE return_date IS NULL'),
        overdue: await one('SELECT COUNT(*) AS n FROM loans WHERE return_date IS NULL AND due_date < ?', [t]),
        outstanding: money(await one('SELECT COALESCE(SUM(balance), 0) AS n FROM v_student_dues')),
        collected: money(await one(`SELECT COALESCE(SUM(amount), 0) AS n FROM payments WHERE method <> 'Waiver'`)),
        reservations: await one(`SELECT COUNT(*) AS n FROM reservations WHERE status = 'waiting'`),
        pickups: await one(`SELECT COUNT(*) AS n FROM pickup_requests WHERE status = 'ready'`),
        students: await one('SELECT COUNT(*) AS n FROM students WHERE is_active = 1'),
        issued_today: await one('SELECT COUNT(*) AS n FROM loans WHERE issue_date = ?', [t]),
        returned_today: await one('SELECT COUNT(*) AS n FROM loans WHERE return_date = ?', [t]),
      };
      const overdue = await db.all(`SELECT * FROM v_loan_details WHERE status = 'overdue' ORDER BY due_date LIMIT 10`);
      const categories = await db.all(`SELECT c.name, c.color, COUNT(bc.copy_id) AS copies, COALESCE(SUM(bc.status = 'issued'), 0) AS issued
        FROM categories c JOIN books b ON b.category_id = c.category_id AND b.is_active = 1
        JOIN book_copies bc ON bc.book_id = b.book_id AND bc.status <> 'withdrawn'
        GROUP BY c.category_id, c.name, c.color ORDER BY c.category_id`);
      const popular = await db.all(`SELECT b.book_id, b.title, b.author, c.color, COUNT(l.loan_id) AS loans
        FROM loans l JOIN book_copies bc ON bc.copy_id = l.copy_id JOIN books b ON b.book_id = bc.book_id JOIN categories c ON c.category_id = b.category_id
        GROUP BY b.book_id, b.title, b.author, c.color ORDER BY loans DESC, b.title LIMIT 5`);
      const recent = await db.all('SELECT issue_date FROM loans WHERE issue_date >= ?', [addDays(t, -29)]);
      const trend = [];
      for (let i = 29; i >= 0; i--) { const d = addDays(t, -i); trend.push({ day: d, n: recent.filter(r => String(r.issue_date).slice(0, 10) === d).length }); }
      const activity = await db.all('SELECT * FROM activity_log ORDER BY created_at DESC, log_id DESC LIMIT 12');
      const pickups = await db.all(`SELECT p.request_id, b.title, s.full_name AS student_name, p.pickup_code, p.expires_on FROM pickup_requests p
        JOIN books b ON b.book_id = p.book_id JOIN students s ON s.usn = p.usn WHERE p.status = 'ready' ORDER BY p.requested_at LIMIT 5`);
      return { totals, overdue, categories, popular, trend, activity, pickups };
    });
    on('GET', '/my/summary', 'student', async ({ user }) => {
      const me = await db.get(`SELECT s.usn, s.full_name, s.department, s.semester, s.joined_on, d.balance FROM students s JOIN v_student_dues d ON d.usn = s.usn WHERE s.usn = ?`, [user.id]);
      const open = await db.all(`SELECT * FROM v_loan_details WHERE usn = ? AND return_date IS NULL ORDER BY due_date`, [user.id]);
      const pickups = await db.all(`SELECT p.request_id, p.book_id, b.title, c.color, p.pickup_code, p.expires_on FROM pickup_requests p JOIN books b ON b.book_id = p.book_id
        JOIN categories c ON c.category_id = b.category_id WHERE p.usn = ? AND p.status = 'ready'`, [user.id]);
      const total = (await db.get('SELECT COUNT(*) AS n FROM loans WHERE usn = ?', [user.id])).n;
      const returned = (await db.get('SELECT COUNT(*) AS n FROM loans WHERE usn = ? AND return_date IS NOT NULL', [user.id])).n;
      const fav = await db.get(`SELECT c.name, COUNT(*) AS n FROM loans l JOIN book_copies bc ON bc.copy_id = l.copy_id JOIN books b ON b.book_id = bc.book_id
        JOIN categories c ON c.category_id = b.category_id WHERE l.usn = ? GROUP BY c.name ORDER BY n DESC LIMIT 1`, [user.id]);
      const ready = await db.all(`SELECT r.reservation_id, r.book_id, b.title FROM reservations r JOIN books b ON b.book_id = r.book_id
        JOIN v_book_availability a ON a.book_id = r.book_id WHERE r.usn = ? AND r.status = 'waiting' AND a.available_copies > 0`, [user.id]);
      const wishlist = (await db.get('SELECT COUNT(*) AS n FROM wishlist WHERE usn = ?', [user.id])).n;
      const picks = await db.all(`SELECT ${BOOK_FIELDS} ${BOOK_FROM} WHERE b.is_active = 1 AND a.available_copies > 0 AND r.review_count > 0
        ORDER BY r.avg_rating DESC, r.review_count DESC, b.title LIMIT 6`);
      return { me, open, pickups, total, returned, favourite: fav ? fav.name : null, ready, wishlist, picks, settings: await settings() };
    });

    /* reports */
    on('GET', '/reports', 'librarian', async () => {
      const t = today(), months = [];
      const first = new Date(t + 'T12:00:00'); first.setDate(1);
      for (let i = 5; i >= 0; i--) { const d = new Date(first); d.setMonth(d.getMonth() - i); months.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); }
      const start = months[0] + '-01';
      const loans = await db.all('SELECT issue_date, return_date, due_date FROM loans WHERE issue_date >= ? OR return_date >= ?', [start, start]);
      const pays = await db.all('SELECT amount, method, paid_on FROM payments WHERE paid_on >= ?', [start]);
      const monthly = months.map(m => ({
        month: m,
        issued: loans.filter(l => String(l.issue_date).slice(0, 7) === m).length,
        returned: loans.filter(l => l.return_date && String(l.return_date).slice(0, 7) === m).length,
        collected: money(pays.filter(p => p.method !== 'Waiver' && String(p.paid_on).slice(0, 7) === m).reduce((a, p) => a + Number(p.amount), 0)),
      }));
      const all = await db.all('SELECT issue_date, due_date, return_date FROM loans WHERE return_date IS NOT NULL');
      const onTime = all.filter(l => String(l.return_date) <= String(l.due_date)).length;
      const avgDays = all.length ? Math.round(all.reduce((a, l) => a + daysBetween(String(l.return_date).slice(0, 10), String(l.issue_date).slice(0, 10)), 0) / all.length * 10) / 10 : 0;
      return {
        monthly,
        top_books: await db.all(`SELECT b.book_id, b.title, b.author, c.color, COUNT(*) AS loans FROM loans l JOIN book_copies bc ON bc.copy_id = l.copy_id
          JOIN books b ON b.book_id = bc.book_id JOIN categories c ON c.category_id = b.category_id GROUP BY b.book_id, b.title, b.author, c.color ORDER BY loans DESC, b.title LIMIT 10`),
        top_readers: await db.all(`SELECT s.usn, s.full_name, s.department, COUNT(*) AS loans FROM loans l JOIN students s ON s.usn = l.usn
          GROUP BY s.usn, s.full_name, s.department ORDER BY loans DESC, s.full_name LIMIT 10`),
        by_category: await db.all(`SELECT c.name, c.color, COUNT(l.loan_id) AS loans FROM categories c JOIN books b ON b.category_id = c.category_id
          JOIN book_copies bc ON bc.book_id = b.book_id LEFT JOIN loans l ON l.copy_id = bc.copy_id GROUP BY c.category_id, c.name, c.color ORDER BY loans DESC`),
        top_rated: await db.all(`SELECT b.book_id, b.title, r.avg_rating, r.review_count FROM v_book_ratings r JOIN books b ON b.book_id = r.book_id
          WHERE r.review_count >= 2 ORDER BY r.avg_rating DESC, r.review_count DESC LIMIT 5`),
        stats: {
          never_borrowed: Number((await db.get(`SELECT COUNT(*) AS n FROM books b WHERE b.is_active = 1 AND NOT EXISTS
            (SELECT 1 FROM loans l JOIN book_copies bc ON bc.copy_id = l.copy_id WHERE bc.book_id = b.book_id)`)).n),
          total_loans: Number((await db.get('SELECT COUNT(*) AS n FROM loans')).n),
          on_time_rate: all.length ? Math.round(onTime / all.length * 100) : 0,
          avg_days: avgDays,
          fines_total: money((await db.get('SELECT COALESCE(SUM(total_fines), 0) AS n FROM v_student_dues')).n),
          reviews: Number((await db.get('SELECT COUNT(*) AS n FROM reviews')).n),
        },
      };
    });
    on('GET', '/reports/export', 'librarian', async ({ q }) => {
      const sets = {
        loans: ['SELECT loan_id, book_id, title, copy_id, usn, student_name, issue_date, due_date, return_date, status, days_late, fine FROM v_loan_details ORDER BY loan_id', 'loans'],
        books: ['SELECT b.book_id, b.title, b.author, c.name AS category, b.publisher, b.pub_year, b.shelf_location, a.total_copies, a.available_copies FROM books b JOIN categories c ON c.category_id = b.category_id JOIN v_book_availability a ON a.book_id = b.book_id ORDER BY b.book_id', 'books'],
        students: ['SELECT s.usn, s.full_name, s.department, s.semester, s.email, s.phone, d.total_fines, d.total_paid, d.balance FROM students s JOIN v_student_dues d ON d.usn = s.usn ORDER BY s.usn', 'students'],
        payments: ['SELECT p.payment_id, p.usn, s.full_name, p.amount, p.method, p.reference, p.paid_on FROM payments p JOIN students s ON s.usn = p.usn ORDER BY p.paid_on', 'payments'],
      };
      const set = sets[q('type')] || sets.loans;
      const rows = await db.all(set[0]);
      const cols = rows.length ? Object.keys(rows[0]) : [];
      const csv = [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\n');
      return { filename: `${set[1]}-${today()}.csv`, rows: rows.length, csv };
    });

    /* database explorer */
    on('GET', '/db/overview', 'librarian', async () => db.introspect());
    on('GET', '/db/tables/:name', 'librarian', async ({ params, q }) => {
      const o = await db.introspect();
      const t = o.tables.find(x => x.name === params.name);
      if (!t) fail(404, 'No such table.');
      const limit = 25, page = toInt(q('page'), 1);
      const rows = await db.all(`SELECT * FROM ${t.name} LIMIT ? OFFSET ?`, [limit, (page - 1) * limit]);
      const columns = o.columns.filter(c => c.tbl === t.name).map(c => c.name);
      return { name: t.name, total: t.rows, page, pages: Math.max(1, Math.ceil(t.rows / limit)), columns: columns.length ? columns : Object.keys(rows[0] || {}), rows };
    });
    on('POST', '/db/query', 'librarian', async ({ body }) => {
      const sql = String(body.sql || '').trim().replace(/;\s*$/, '');
      if (!sql) fail(400, 'Type a query first.');
      if (sql.includes(';')) fail(400, 'Run one statement at a time.');
      if (!/^(select|show|describe|desc|explain|with|pragma)\b/i.test(sql)) fail(400, 'The console is read-only: use SELECT (or SHOW / DESCRIBE).');
      if (/\b(into\s+(out|dump)file|sleep\s*\(|benchmark\s*\(|attach\b)/i.test(sql)) fail(400, 'That statement is not allowed here.');
      const started = Date.now();
      try {
        const r = await db.readonly(sql);
        return { ms: Date.now() - started, columns: r.columns, rows: r.rows.slice(0, 500), total: r.rows.length };
      } catch (e) { fail(400, e.sqlMessage || e.message); }
    });

    /* ---------- dispatcher ---------- */
    return async function handle({ method, path, query, body, token }) {
      const q = k => { const v = typeof query.get === 'function' ? query.get(k) : query[k]; return v === null || v === undefined ? '' : String(v); };
      const route = routes.find(r => r.method === method && r.rx.test(path));
      if (!route) return { status: 404, data: { error: 'Unknown API route.' } };
      try {
        const m = path.match(route.rx), params = {};
        route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        let user = null;
        if (route.role) {
          user = token ? await auth.verify(token) : null;
          if (!user) fail(401, 'Please sign in again.');
          if (route.role !== 'any' && user.role !== route.role) fail(403, 'You do not have access to this.');
        }
        await housekeeping();
        const data = await route.fn({ user, params, q, body: body || {} });
        return { status: 200, data };
      } catch (e) {
        if (e instanceof ApiError) return { status: e.status, data: { error: e.message } };
        return { status: 500, data: { error: 'Something went wrong on the server.', detail: e.message }, error: e };
      }
    };
  }


  // SQLite only: reads table structure from sqlite_master and PRAGMAs (used by the SQLite adapter and the preview)
  async function sqliteIntrospect(db) {
  const order = ['books', 'book_copies', 'categories', 'students', 'librarians', 'loans', 'pickup_requests', 'payments', 'reservations', 'reviews', 'wishlist', 'notices', 'activity_log', 'settings'];
  const objs = await db.all(`SELECT name, type, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'`);
  const tables = objs.map(o => ({ name: o.name, type: o.type === 'view' ? 'VIEW' : 'BASE TABLE', kind: o.type }))
    .sort((a, b) => (a.kind > b.kind) - (a.kind < b.kind) || ((order.indexOf(a.name) + 1 || 99) - (order.indexOf(b.name) + 1 || 99)) || a.name.localeCompare(b.name));
  const columns = [], relations = [];
  for (const t of tables) {
    t.rows = (await db.get(`SELECT COUNT(*) AS n FROM ${t.name}`)).n;
    const info = await db.all(`PRAGMA table_info(${t.name})`);
    const idx = t.kind === 'table' ? await db.all(`PRAGMA index_list(${t.name})`) : [];
    const uniq = [];
    for (const i of idx.filter(i => i.unique && i.origin === 'u')) {
      const cols = await db.all(`PRAGMA index_info(${i.name})`);
      if (cols.length === 1) uniq.push(cols[0].name);
    }
    info.forEach(c => columns.push({ tbl: t.name, name: c.name, type: c.type || 'computed', col_key: c.pk ? 'PRI' : uniq.includes(c.name) ? 'UNI' : '', nullable: c.notnull ? 'NO' : 'YES', dflt: c.dflt_value, extra: c.pk && /INTEGER/i.test(c.type) ? 'auto_increment' : '' }));
    if (t.kind === 'table') (await db.all(`PRAGMA foreign_key_list(${t.name})`)).forEach(f => relations.push({ from_table: t.name, from_column: f.from, to_table: f.table, to_column: f.to }));
  }
  const triggers = (await db.all(`SELECT name, tbl_name AS tbl, sql FROM sqlite_master WHERE type = 'trigger'`)).map(t => {
    const m = t.sql.match(/\b(BEFORE|AFTER|INSTEAD OF)\s+(INSERT|UPDATE|DELETE)/i);
    return { name: t.name, timing: m ? m[1].toUpperCase() : '', event: m ? m[2].toUpperCase() : '', tbl: t.tbl, body: t.sql.slice(t.sql.search(/\bWHEN\b|\bBEGIN\b/i)) };
  });
  const v = await db.get('SELECT sqlite_version() AS v');
  return { server: { engine: 'SQLite', version: v.v, db: db.name || 'library' }, tables, columns, relations, triggers };
}


  return { createApi, ApiError, sqliteIntrospect };
});
