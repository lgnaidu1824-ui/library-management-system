-- =====================================================================
--  Library Management System — SQLite version of the schema
--  Same tables, keys, triggers and views as schema.mysql.sql.
--  Used by the in-browser preview (sql.js) and by `DB_CLIENT=sqlite`.
-- =====================================================================
PRAGMA foreign_keys = ON;

CREATE TABLE settings (
  name        TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  description TEXT
);

CREATE TABLE librarians (
  librarian_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE students (
  usn           TEXT PRIMARY KEY,
  full_name     TEXT NOT NULL,
  department    TEXT NOT NULL,
  semester      INTEGER NOT NULL CHECK (semester BETWEEN 1 AND 8),
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  joined_on     TEXT NOT NULL,
  is_active     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE categories (
  category_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  color       TEXT NOT NULL
);

CREATE TABLE books (
  book_id        TEXT PRIMARY KEY,
  title          TEXT NOT NULL,
  author         TEXT NOT NULL,
  isbn           TEXT,
  category_id    INTEGER NOT NULL REFERENCES categories(category_id),
  publisher      TEXT,
  pub_year       INTEGER,
  edition        TEXT,
  shelf_location TEXT,
  description    TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1,
  added_on       TEXT NOT NULL
);
CREATE INDEX idx_books_title ON books(title);
CREATE INDEX idx_books_author ON books(author);

CREATE TABLE book_copies (
  copy_id      TEXT PRIMARY KEY,
  book_id      TEXT NOT NULL REFERENCES books(book_id),
  accession_no INTEGER NOT NULL UNIQUE,
  status       TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','on_hold','issued','lost','damaged','withdrawn')),
  added_on     TEXT NOT NULL
);
CREATE INDEX idx_copies_status ON book_copies(book_id, status);

CREATE TABLE loans (
  loan_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  copy_id     TEXT NOT NULL REFERENCES book_copies(copy_id),
  usn         TEXT NOT NULL REFERENCES students(usn),
  issued_by   INTEGER REFERENCES librarians(librarian_id),
  issue_date  TEXT NOT NULL,
  due_date    TEXT NOT NULL,
  return_date TEXT,
  renew_count INTEGER NOT NULL DEFAULT 0,
  fine_amount REAL NOT NULL DEFAULT 0
);
CREATE INDEX idx_loans_open ON loans(return_date, due_date);
CREATE INDEX idx_loans_usn ON loans(usn);

CREATE TABLE pickup_requests (
  request_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id      TEXT NOT NULL REFERENCES books(book_id),
  copy_id      TEXT NOT NULL REFERENCES book_copies(copy_id),
  usn          TEXT NOT NULL REFERENCES students(usn),
  pickup_code  TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  expires_on   TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready','collected','cancelled','expired')),
  loan_id      INTEGER REFERENCES loans(loan_id)
);

CREATE TABLE payments (
  payment_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  usn         TEXT NOT NULL REFERENCES students(usn),
  amount      REAL NOT NULL CHECK (amount > 0),
  method      TEXT NOT NULL CHECK (method IN ('UPI','Card','Net banking','Cash','Waiver')),
  reference   TEXT NOT NULL,
  paid_on     TEXT NOT NULL,
  recorded_by INTEGER REFERENCES librarians(librarian_id)
);

CREATE TABLE reservations (
  reservation_id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id        TEXT NOT NULL REFERENCES books(book_id),
  usn            TEXT NOT NULL REFERENCES students(usn),
  reserved_on    TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','fulfilled','cancelled'))
);

CREATE TABLE reviews (
  review_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id    TEXT NOT NULL REFERENCES books(book_id),
  usn        TEXT NOT NULL REFERENCES students(usn),
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (book_id, usn)
);

CREATE TABLE wishlist (
  usn      TEXT NOT NULL REFERENCES students(usn),
  book_id  TEXT NOT NULL REFERENCES books(book_id),
  added_on TEXT NOT NULL,
  PRIMARY KEY (usn, book_id)
);

CREATE TABLE notices (
  notice_id  INTEGER PRIMARY KEY AUTOINCREMENT,
  usn        TEXT NOT NULL REFERENCES students(usn),
  message    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  is_read    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE activity_log (
  log_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  actor      TEXT NOT NULL,
  action     TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TRIGGER trg_loan_issued AFTER INSERT ON loans
WHEN NEW.return_date IS NULL
BEGIN
  UPDATE book_copies SET status = 'issued' WHERE copy_id = NEW.copy_id;
END;

CREATE TRIGGER trg_loan_returned AFTER UPDATE OF return_date ON loans
WHEN OLD.return_date IS NULL AND NEW.return_date IS NOT NULL
BEGIN
  UPDATE book_copies SET status = 'available' WHERE copy_id = NEW.copy_id;
END;

CREATE VIEW v_book_availability AS
SELECT b.book_id, b.title,
       COUNT(c.copy_id)                         AS total_copies,
       COALESCE(SUM(c.status = 'available'), 0) AS available_copies,
       COALESCE(SUM(c.status = 'issued'), 0)    AS issued_copies,
       COALESCE(SUM(c.status = 'on_hold'), 0)   AS held_copies
FROM books b
LEFT JOIN book_copies c ON c.book_id = b.book_id AND c.status <> 'withdrawn'
WHERE b.is_active = 1
GROUP BY b.book_id, b.title;

CREATE VIEW v_loan_details AS
SELECT l.loan_id, l.copy_id, c.accession_no, c.book_id, b.title, b.author,
       l.usn, s.full_name AS student_name,
       l.issue_date, l.due_date, l.return_date, l.renew_count,
       MAX(CAST(julianday(COALESCE(l.return_date, date('now','localtime'))) - julianday(l.due_date) AS INTEGER), 0) AS days_late,
       CASE WHEN l.return_date IS NULL
            THEN MAX(CAST(julianday(date('now','localtime')) - julianday(l.due_date) AS INTEGER), 0)
                 * (SELECT CAST(value AS REAL) FROM settings WHERE name = 'fine_per_day')
            ELSE l.fine_amount END AS fine,
       CASE WHEN l.return_date IS NOT NULL THEN 'returned'
            WHEN date('now','localtime') > l.due_date THEN 'overdue'
            ELSE 'active' END AS status
FROM loans l
JOIN book_copies c ON c.copy_id = l.copy_id
JOIN books b       ON b.book_id = c.book_id
JOIN students s    ON s.usn     = l.usn;

CREATE VIEW v_student_dues AS
SELECT s.usn, s.full_name,
       COALESCE(f.total_fines, 0) AS total_fines,
       COALESCE(p.total_paid, 0)  AS total_paid,
       MAX(COALESCE(f.total_fines, 0) - COALESCE(p.total_paid, 0), 0) AS balance
FROM students s
LEFT JOIN (SELECT usn, SUM(fine)   AS total_fines FROM v_loan_details GROUP BY usn) f ON f.usn = s.usn
LEFT JOIN (SELECT usn, SUM(amount) AS total_paid  FROM payments       GROUP BY usn) p ON p.usn = s.usn;

CREATE VIEW v_book_ratings AS
SELECT book_id, ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count
FROM reviews GROUP BY book_id;
