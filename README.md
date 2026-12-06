# Library Management System

A full-stack library website with **separate librarian and student portals**, built with **Node.js + Express** (backend), **MySQL** (database) and plain **HTML / CSS / JavaScript** (frontend).

## Features

**Students**
- **Create an account** from the sign-in page (self-registration)
- Catalogue of **500 books** in 10 subjects: search, filter, sort by rating or popularity
- **Request to collect**: book a copy online. The system holds it for 2 days and gives a 6-character pickup code to show at the desk
- Reserve books when every copy is out, and get notified when one comes back
- My books: what you have, due dates, renewals, collection tickets and history
- Wishlist, star ratings and reviews of books you borrowed
- Notifications: overdue, due soon, ready to collect, librarian reminders
- Dues breakdown and online payment (simulated gateway) with receipts
- Digital library card and reading stats

**Librarian**
- Dashboard: overdue list with one-click **reminders**, books waiting to collect, charts, activity log
- **Collections**: check the student's pickup code and hand the book over, which starts the loan
- Issue and return at the desk; fines are calculated automatically (₹5 per day late)
- **Who has which book**: the Students page and each book's copy list show who holds every copy, and each book's history shows who borrowed it before
- Loan register, reservations queue, fines and desk payments or waivers
- Add, edit and withdraw books and copies; register students
- **Reports**: 6-month circulation, fines collected, top books and readers, ratings, CSV export
- **Database screen**: live tables and rows, schema, foreign keys, triggers, views and a read-only SQL console

---

## 1. Install the tools (once, on a Mac)

```bash
# Homebrew (skip if you have it): https://brew.sh
brew install node mysql
brew services start mysql
```

Set a password for MySQL's root user:

```bash
mysql -u root
ALTER USER 'root'@'localhost' IDENTIFIED BY 'yourpassword';
EXIT;
```

Optional: install **MySQL Workbench** (free, from mysql.com) to browse the database in a window.

## 2. Set up the project

```bash
cd ~/WEB/library-management-system
npm install
cp .env.example .env
```

Open `.env`, set `DB_PASSWORD` to your MySQL password, and change `JWT_SECRET` to any long random text.

## 3. Create the database and load the data

```bash
npm run db:setup
```

You should see: `Database ready: 500 books, 1361 copies, 25 students, 268 loans, 99 reviews.`
Running it again wipes the database and reloads the sample data.

## 4. Run it

```bash
npm start
```

Open **http://localhost:3000**

| Role | ID | Password |
|---|---|---|
| Librarian | `librarian` | `admin123` |
| Student | `1BY23CS012` (or any USN on the Students page) | `student123` |

> **No MySQL handy?** With Node.js 22.13 or newer, `npm run start:sqlite` runs the same app on a SQLite file (`database/library.sqlite`), created on the first run.

---

## How to show the backend in a review

1. **Terminal**: every API call is logged live, e.g. `200 POST /api/pickups/7/handover 18ms`
2. **Database screen** (librarian → *Database*):
   - *Tables & data*: all 14 tables and 4 views, with row counts and live rows
   - *SQL console*: run `SELECT` queries; there are samples such as "Who has which book" and "Overdue loans"
   - *Schema & relationships*: primary keys, 18 foreign keys, triggers and views
   - *API endpoints*: every REST route the website uses
3. **MySQL Workbench** or the terminal:
   ```sql
   mysql -u root -p library_db
   SHOW TABLES;
   SELECT student_name, title, due_date, status FROM v_loan_details WHERE status <> 'returned';
   ```
4. **Prove the website writes to the database**: log in as a student, request a book, and note the code. Then run
   `SELECT * FROM pickup_requests ORDER BY request_id DESC LIMIT 1;` to see the request,
   and `SELECT status FROM book_copies WHERE copy_id = '<copy>';` to see that the copy is `on_hold`.
   Hand it over as the librarian. A row appears in `loans`, and the trigger switches the copy to `issued`.

---

## Project structure

```
library-management-system/
├── server.js               Express server: REST API under /api, website, request log
├── core/
│   └── api.js              All library rules and REST routes (database-independent)
├── src/
│   ├── db.js               MySQL adapter (and optional SQLite adapter)
│   └── auth.js             PBKDF2 password hashing and JWT login tokens
├── database/
│   ├── schema.mysql.sql    Tables, keys, triggers, views (MySQL)
│   ├── seed.mysql.sql      500 books, 1,361 copies, 25 students, loans, payments, reviews
│   ├── schema.sqlite.sql   Same schema for SQLite
│   ├── seed.sqlite.sql     Same data for SQLite
│   └── setup.js            npm run db:setup
└── public/                 Website
    ├── index.html
    ├── css/style.css
    └── js/app.js           Single-page app that calls the REST API
```

## Database design

```mermaid
erDiagram
    categories      ||--o{ books           : groups
    books           ||--o{ book_copies     : "has copies"
    book_copies     ||--o{ loans           : "is lent in"
    students        ||--o{ loans           : borrows
    librarians      ||--o{ loans           : issues
    books           ||--o{ pickup_requests : "requested online"
    book_copies     ||--o{ pickup_requests : "held for"
    students        ||--o{ pickup_requests : requests
    students        ||--o{ payments        : pays
    students        ||--o{ reservations    : queues
    books           ||--o{ reservations    : "is reserved"
    students        ||--o{ reviews         : writes
    books           ||--o{ reviews         : "is rated"
    students        ||--o{ wishlist        : saves
    students        ||--o{ notices         : receives
```

| Table | Purpose |
|---|---|
| `books` | One row per title: ID, author, publisher, year, shelf |
| `book_copies` | One row per physical copy: accession number and status (available, on_hold, issued, withdrawn) |
| `categories` | 10 subjects and their cover colours |
| `students`, `librarians` | Accounts; passwords stored as PBKDF2 hashes |
| `loans` | Issue, due and return dates, renewals, and the fine fixed at return |
| `pickup_requests` | Online "collect from library" requests with code, expiry and the resulting loan |
| `reservations` | Queue for fully issued books |
| `payments` | Online, desk and waiver payments |
| `reviews`, `wishlist` | Ratings, comments and saved books |
| `notices` | Reminders sent by the librarian |
| `activity_log` | Who did what, shown on the dashboard |
| `settings` | Rules: loan days, fine per day, max books, pickup hold days |

**Views:** `v_book_availability`, `v_loan_details` (loan + book + student + live fine), `v_student_dues` (fines minus payments), `v_book_ratings`.
**Triggers:** `trg_loan_issued` marks a copy *issued* when a loan is created; `trg_loan_returned` marks it *available* on return.

Change a rule in the database, e.g. `UPDATE settings SET value = '10' WHERE name = 'fine_per_day';`

## Security

- Passwords are hashed with PBKDF2-SHA256 (60,000 rounds); plain text is never stored.
- Every API route checks a signed JWT and the user's role.
- All SQL uses parameterised queries (`?`) to prevent SQL injection.
- Issuing, hand-over and returns run inside database transactions.
- The SQL console only accepts read-only statements, inside a `READ ONLY` transaction.

## Putting it online (free)

The website runs on **Render** (free web service). The database runs on **TiDB Cloud Starter** (free, MySQL-compatible). Everyone who opens the link shares the same database.

1. **Database**: sign up at tidbcloud.com → create a *Starter* cluster → **Connect** → choose *Node.js*, generate a password → copy the connection string (`mysql://…@…tidbcloud.com:4000/…`).
2. **Code on GitHub**: create a new repository and upload this folder's files (not `.env`, not `node_modules`).
3. **Website**: on render.com → **New → Web Service** → pick the repository →
   Build command `npm install`, Start command `npm start`, Instance type **Free** →
   add environment variables:
   `DATABASE_URL` (from step 1, with the database name removed after the last `/`), `DB_SSL=true`, `DB_NAME=library_db`, `JWT_SECRET` (any long text), `DB_TIMEZONE=+05:30`.
4. Deploy. On first start the server creates all tables and loads the 500 books by itself (watch the Render **Logs**).
5. Open the `https://….onrender.com` link. Students can tap **Create an account**.

Free Render services sleep after 15 minutes without visitors; the first visit after that takes about a minute.
TiDB does not support triggers, so setup skips them; the app updates copy status itself, so behaviour is the same.

## Sample data

Book titles and authors are real. Shelf numbers, copies, students, loans, payments and reviews are made-up sample data. ISBNs and descriptions are left blank for the librarian to fill in.
