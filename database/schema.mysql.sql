-- =====================================================================
--  Library Management System — MySQL schema
--  Run with:  npm run db:setup      (or open this file in MySQL Workbench and run it)
-- =====================================================================

DROP DATABASE IF EXISTS library_db;
CREATE DATABASE library_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE library_db;

-- Library rules, read by the views and the API
CREATE TABLE settings (
  name        VARCHAR(40)  PRIMARY KEY,
  value       VARCHAR(40)  NOT NULL,
  description VARCHAR(160)
);

CREATE TABLE librarians (
  librarian_id  INT AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(40)  NOT NULL UNIQUE,
  full_name     VARCHAR(100) NOT NULL,
  email         VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(200) NOT NULL,                 -- PBKDF2-SHA256, never plain text
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE students (
  usn           VARCHAR(12)  PRIMARY KEY,              -- university seat number, e.g. 1BY23CS012
  full_name     VARCHAR(100) NOT NULL,
  department    VARCHAR(10)  NOT NULL,
  semester      TINYINT      NOT NULL CHECK (semester BETWEEN 1 AND 8),
  email         VARCHAR(120) NOT NULL UNIQUE,
  phone         CHAR(10)     NOT NULL,
  password_hash VARCHAR(200) NOT NULL,
  joined_on     DATE         NOT NULL,
  is_active     BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE categories (
  category_id INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60) NOT NULL UNIQUE,
  color       CHAR(7)     NOT NULL                     -- cover colour used by the website
);

CREATE TABLE books (
  book_id        VARCHAR(10)  PRIMARY KEY,             -- e.g. BK-0001
  title          VARCHAR(255) NOT NULL,
  author         VARCHAR(255) NOT NULL,
  isbn           VARCHAR(20)  NULL,
  category_id    INT          NOT NULL,
  publisher      VARCHAR(120),
  pub_year       SMALLINT,
  edition        VARCHAR(30),
  shelf_location VARCHAR(20),
  description    TEXT,
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,   -- FALSE = withdrawn
  added_on       DATE         NOT NULL,
  FOREIGN KEY (category_id) REFERENCES categories(category_id),
  INDEX idx_books_title (title),
  INDEX idx_books_author (author)
);

-- Every physical copy is its own row with its own accession number
CREATE TABLE book_copies (
  copy_id      VARCHAR(16) PRIMARY KEY,                -- e.g. BK-0001-C2
  book_id      VARCHAR(10) NOT NULL,
  accession_no INT         NOT NULL UNIQUE,
  status       ENUM('available','on_hold','issued','lost','damaged','withdrawn') NOT NULL DEFAULT 'available',
  added_on     DATE        NOT NULL,
  FOREIGN KEY (book_id) REFERENCES books(book_id),
  INDEX idx_copies_status (book_id, status)
);

CREATE TABLE loans (
  loan_id     INT AUTO_INCREMENT PRIMARY KEY,
  copy_id     VARCHAR(16)  NOT NULL,
  usn         VARCHAR(12)  NOT NULL,
  issued_by   INT          NULL,
  issue_date  DATE         NOT NULL,
  due_date    DATE         NOT NULL,
  return_date DATE         NULL,                        -- NULL = still with the student
  renew_count TINYINT      NOT NULL DEFAULT 0,
  fine_amount DECIMAL(8,2) NOT NULL DEFAULT 0,          -- fixed when the book is returned
  FOREIGN KEY (copy_id)   REFERENCES book_copies(copy_id),
  FOREIGN KEY (usn)       REFERENCES students(usn),
  FOREIGN KEY (issued_by) REFERENCES librarians(librarian_id),
  INDEX idx_loans_open (return_date, due_date),
  INDEX idx_loans_usn (usn)
);

-- "Collect from library": a student books a copy online and picks it up at the desk with a code
CREATE TABLE pickup_requests (
  request_id   INT AUTO_INCREMENT PRIMARY KEY,
  book_id      VARCHAR(10) NOT NULL,
  copy_id      VARCHAR(16) NOT NULL,
  usn          VARCHAR(12) NOT NULL,
  pickup_code  CHAR(6)     NOT NULL,
  requested_at DATETIME    NOT NULL,
  expires_on   DATE        NOT NULL,
  status       ENUM('ready','collected','cancelled','expired') NOT NULL DEFAULT 'ready',
  loan_id      INT         NULL,                        -- the loan created when it was collected
  FOREIGN KEY (book_id) REFERENCES books(book_id),
  FOREIGN KEY (copy_id) REFERENCES book_copies(copy_id),
  FOREIGN KEY (usn)     REFERENCES students(usn),
  FOREIGN KEY (loan_id) REFERENCES loans(loan_id)
);

CREATE TABLE payments (
  payment_id  INT AUTO_INCREMENT PRIMARY KEY,
  usn         VARCHAR(12)  NOT NULL,
  amount      DECIMAL(8,2) NOT NULL CHECK (amount > 0),
  method      ENUM('UPI','Card','Net banking','Cash','Waiver') NOT NULL,
  reference   VARCHAR(60)  NOT NULL,
  paid_on     DATETIME     NOT NULL,
  recorded_by INT          NULL,                        -- librarian, for desk payments
  FOREIGN KEY (usn)         REFERENCES students(usn),
  FOREIGN KEY (recorded_by) REFERENCES librarians(librarian_id)
);

CREATE TABLE reservations (
  reservation_id INT AUTO_INCREMENT PRIMARY KEY,
  book_id        VARCHAR(10) NOT NULL,
  usn            VARCHAR(12) NOT NULL,
  reserved_on    DATE        NOT NULL,
  status         ENUM('waiting','fulfilled','cancelled') NOT NULL DEFAULT 'waiting',
  FOREIGN KEY (book_id) REFERENCES books(book_id),
  FOREIGN KEY (usn)     REFERENCES students(usn)
);

CREATE TABLE reviews (
  review_id  INT AUTO_INCREMENT PRIMARY KEY,
  book_id    VARCHAR(10)  NOT NULL,
  usn        VARCHAR(12)  NOT NULL,
  rating     TINYINT      NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    VARCHAR(500),
  created_at DATETIME     NOT NULL,
  UNIQUE KEY uq_review (book_id, usn),
  FOREIGN KEY (book_id) REFERENCES books(book_id),
  FOREIGN KEY (usn)     REFERENCES students(usn)
);

CREATE TABLE wishlist (
  usn      VARCHAR(12) NOT NULL,
  book_id  VARCHAR(10) NOT NULL,
  added_on DATE        NOT NULL,
  PRIMARY KEY (usn, book_id),
  FOREIGN KEY (usn)     REFERENCES students(usn),
  FOREIGN KEY (book_id) REFERENCES books(book_id)
);

-- Messages from the librarian to a student, e.g. overdue reminders
CREATE TABLE notices (
  notice_id  INT AUTO_INCREMENT PRIMARY KEY,
  usn        VARCHAR(12)  NOT NULL,
  message    VARCHAR(255) NOT NULL,
  created_at DATETIME     NOT NULL,
  is_read    BOOLEAN      NOT NULL DEFAULT FALSE,
  FOREIGN KEY (usn) REFERENCES students(usn)
);

CREATE TABLE activity_log (
  log_id     INT AUTO_INCREMENT PRIMARY KEY,
  actor      VARCHAR(100) NOT NULL,
  action     VARCHAR(255) NOT NULL,
  created_at DATETIME     NOT NULL
);

-- ---------- Triggers: keep copy status in step with loans ----------
DELIMITER $$
CREATE TRIGGER trg_loan_issued AFTER INSERT ON loans
FOR EACH ROW
BEGIN
  IF NEW.return_date IS NULL THEN
    UPDATE book_copies SET status = 'issued' WHERE copy_id = NEW.copy_id;
  END IF;
END$$

CREATE TRIGGER trg_loan_returned AFTER UPDATE ON loans
FOR EACH ROW
BEGIN
  IF OLD.return_date IS NULL AND NEW.return_date IS NOT NULL THEN
    UPDATE book_copies SET status = 'available' WHERE copy_id = NEW.copy_id;
  END IF;
END$$
DELIMITER ;

-- ---------- Views used by the API ----------
CREATE OR REPLACE VIEW v_book_availability AS
SELECT b.book_id, b.title,
       COUNT(c.copy_id)                         AS total_copies,
       COALESCE(SUM(c.status = 'available'), 0) AS available_copies,
       COALESCE(SUM(c.status = 'issued'), 0)    AS issued_copies,
       COALESCE(SUM(c.status = 'on_hold'), 0)   AS held_copies
FROM books b
LEFT JOIN book_copies c ON c.book_id = b.book_id AND c.status <> 'withdrawn'
WHERE b.is_active = TRUE
GROUP BY b.book_id, b.title;

CREATE OR REPLACE VIEW v_loan_details AS
SELECT l.loan_id, l.copy_id, c.accession_no, c.book_id, b.title, b.author,
       l.usn, s.full_name AS student_name,
       l.issue_date, l.due_date, l.return_date, l.renew_count,
       GREATEST(DATEDIFF(COALESCE(l.return_date, CURDATE()), l.due_date), 0) AS days_late,
       CASE WHEN l.return_date IS NULL
            THEN GREATEST(DATEDIFF(CURDATE(), l.due_date), 0)
                 * (SELECT CAST(value AS DECIMAL(8,2)) FROM settings WHERE name = 'fine_per_day')
            ELSE l.fine_amount END AS fine,
       CASE WHEN l.return_date IS NOT NULL THEN 'returned'
            WHEN CURDATE() > l.due_date    THEN 'overdue'
            ELSE 'active' END AS status
FROM loans l
JOIN book_copies c ON c.copy_id = l.copy_id
JOIN books b       ON b.book_id = c.book_id
JOIN students s    ON s.usn     = l.usn;

CREATE OR REPLACE VIEW v_student_dues AS
SELECT s.usn, s.full_name,
       COALESCE(f.total_fines, 0) AS total_fines,
       COALESCE(p.total_paid, 0)  AS total_paid,
       GREATEST(COALESCE(f.total_fines, 0) - COALESCE(p.total_paid, 0), 0) AS balance
FROM students s
LEFT JOIN (SELECT usn, SUM(fine)   AS total_fines FROM v_loan_details GROUP BY usn) f ON f.usn = s.usn
LEFT JOIN (SELECT usn, SUM(amount) AS total_paid  FROM payments       GROUP BY usn) p ON p.usn = s.usn;

CREATE OR REPLACE VIEW v_book_ratings AS
SELECT book_id, ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS review_count
FROM reviews GROUP BY book_id;
