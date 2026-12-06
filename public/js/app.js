/* Library Management System — browser app (single page).
   Talks to the REST API under /api. All data lives in the database. */
'use strict';
(() => {
/* ---------------- helpers ---------------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dOnly = s => String(s || '').slice(0, 10);
const fmt = s => s ? new Date(dOnly(s) + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const fmtShort = s => s ? new Date(dOnly(s) + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—';
const fmtTime = s => s && String(s).length > 10 ? `${fmtShort(s)}, ${String(s).slice(11, 16)}` : fmt(s);
const monthName = m => new Date(m + '-15T12:00:00').toLocaleDateString('en-IN', { month: 'short' });
const rs = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const todayStr = () => new Date().toLocaleDateString('en-CA');
const daysFromToday = d => Math.round((new Date(dOnly(d) + 'T12:00:00') - new Date(todayStr() + 'T12:00:00')) / 864e5);
const initials = n => esc(String(n || '').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase());
const plural = (n, w, p) => `${n} ${n === 1 ? w : (p || w + 's')}`;
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const I = {
  dash: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  books: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  desk: '<path d="M4 8h14l-4-4"/><path d="M20 16H6l4 4"/>',
  loans: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.5h6V4M9 10h6M9 14h6M9 18h3"/>',
  students: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-5.5 6.5-5.5s6.5 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20c0-2.6-1.4-4.4-3.5-5.1"/>',
  fines: '<path d="M7 4h11M7 9h11M7 4c5 0 7 1.8 7 5s-2.4 5-7 5l7 6"/>',
  resv: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  home: '<path d="M3 11l9-7.5 9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/>',
  mine: '<path d="M2 5h6.5A3.5 3.5 0 0 1 12 8.5V21a2.5 2.5 0 0 0-2.5-2.5H2zM22 5h-6.5A3.5 3.5 0 0 0 12 8.5V21a2.5 2.5 0 0 1 2.5-2.5H22z"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  users: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  bag: '<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15v3M12 10v8M17 6v12"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  star: '<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
};
const ic = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n] || ''}</svg>`;
const stat = (icon, value, label, colour, alert) => `<div class="stat ${alert ? 'alert' : ''}" style="--k:${colour}"><div class="top"><span>${label}</span><span class="sic">${ic(icon)}</span></div><b>${value}</b></div>`;
const stars = r => { const n = Math.round(Number(r) || 0); return `<span class="stars" aria-label="${n} out of 5">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`; };
const cover = (b, extra = '') => `<span class="cover ${extra}" style="--c:${esc(b.color || '#2446e8')}">${b.in_wishlist && !extra ? `<span class="wl">${ic('heart')}</span>` : ''}${extra ? '' : `<span class="cv-cat">${esc(b.category || '')}</span>`}<span class="cv-t">${esc(b.title)}</span>${extra ? '' : `<span class="cv-a">${esc(b.author || '')}</span>`}</span>`;
const fan = books => `<div class="fan" aria-hidden="true">${books.slice(0, 5).map((b, i) => `<span class="cover" style="--c:${esc(b.color)};left:${i * 15}%;transform:rotate(${(i - 2) * 6}deg) translateY(${Math.abs(i - 2) * 8}px);z-index:${5 - Math.abs(i - 2)}"><span class="cv-t">${esc(b.title)}</span></span>`).join('')}</div>`;
const statusTag = l => l.status === 'returned' ? (l.days_late ? `<span class="tag warn">Returned ${l.days_late}d late</span>` : '<span class="tag ok">Returned</span>')
  : l.status === 'overdue' ? `<span class="tag bad">Overdue ${l.days_late}d</span>` : '<span class="tag pri">On loan</span>';
const dueTag = d => { const n = daysFromToday(d); return n < 0 ? `<span class="tag bad">${-n}d overdue</span>` : n <= 2 ? `<span class="tag warn">${n ? n + 'd left' : 'Due today'}</span>` : `<span class="tag">${n} days left</span>`; };
const empty = msg => `<div class="empty">${esc(msg)}</div>`;
const opt = (list, sel) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(t)}</option>`).join('');
const pager = (p, pages, action) => pages > 1 ? `<div class="pager"><button class="btn sm" data-a="${action}" data-id="${p - 1}" ${p <= 1 ? 'disabled' : ''}>Previous</button><span>Page ${p} of ${pages}</span><button class="btn sm" data-a="${action}" data-id="${p + 1}" ${p >= pages ? 'disabled' : ''}>Next</button></div>` : '';

/* ---------------- API client ---------------- */
let token = null, me = null, view = '', settings = null, categories = null, studentCache = null, dbEngine = '';
try { token = localStorage.getItem('lms-token'); me = JSON.parse(localStorage.getItem('lms-user') || 'null'); } catch (e) { /* storage unavailable */ }

async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw new Error('Cannot reach the server. Is "npm start" running?'); }
  let data = null;
  try { data = await res.json(); } catch (e) { /* no body */ }
  if (res.status === 401 && token && path !== '/auth/login') { signOut(); throw new Error('Your session expired. Please sign in again.'); }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}
function toast(msg, isErr) {
  const t = $('#toast');
  t.innerHTML = ic(isErr ? 'alert' : 'check') + '<span></span>';
  t.lastChild.textContent = msg;
  t.className = isErr ? 'err' : '';
  void t.offsetWidth; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3800);
}
const modal = html => {
  $('#modal').innerHTML = `<div class="back" data-a="close"><div class="box" role="dialog" aria-modal="true"><button class="x" data-a="close" aria-label="Close">×</button>${html}</div></div>`;
  const f = $('#modal input:not([type=hidden]):not([type=radio]),#modal select,#modal textarea'); if (f) f.focus();
};
const closeModal = () => { $('#modal').innerHTML = ''; };
const loadingModal = () => modal('<div class="spin"></div>');
const ensureMeta = async () => { if (!settings) settings = await api('/settings'); if (!categories) categories = await api('/categories'); };

/* ---------------- sign in ---------------- */
let role = 'student', authMode = 'login';
function loginView() {
  const sample = [{ title: 'Introduction to Algorithms', color: '#2f5bd3' }, { title: 'Indian Polity', color: '#a87a12' }, { title: 'Digital Design', color: '#7b4fc9' }, { title: 'Malgudi Days', color: '#c23c52' }, { title: 'Campbell Biology', color: '#2f8f46' }];
  return `<div class="login"><section class="lhero"><div class="logo"><span class="mk">${ic('books')}</span>Library Management System</div>
  <h1>Every book, every borrower, one system.</h1>
  <p>Browse 500 titles, request a book online and collect it at the desk, track due dates and fines, and pay online — with separate portals for librarians and students.</p>
  ${fan(sample)}
  <div class="hstats"><span><b>500</b>titles</span><span><b>1,300+</b>copies</span><span><b>14</b>database tables</span></div></section>
  <section class="lform">${authMode === 'register' ? registerForm() : signInForm()}</section></div>`;
}
function signInForm() {
  return `<form data-f="login" novalidate><h2>Welcome back</h2><p class="muted" style="margin:6px 0 0">Sign in to your library account.</p>
  <div class="seg" role="tablist"><button type="button" class="${role === 'student' ? 'on' : ''}" data-a="role" data-id="student">${ic('users')} Student</button><button type="button" class="${role === 'librarian' ? 'on' : ''}" data-a="role" data-id="librarian">${ic('books')} Librarian</button></div>
  <label>${role === 'student' ? 'USN' : 'Username'}<input name="id" autocomplete="username" required placeholder="${role === 'student' ? 'e.g. 1BY23CS012' : 'librarian'}"></label>
  <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
  <div id="lerr"></div><button class="btn pri" style="width:100%">Sign in ${ic('arrow')}</button>
  ${role === 'student' ? `<p style="text-align:center;margin:16px 0 0">New student? <button type="button" class="btn ghost sm" style="color:var(--pri)" data-a="authmode" data-id="register">Create an account</button></p>` : ''}
  <div class="demo"><b>Demo accounts</b><br>Librarian: <code>librarian</code> / <code>admin123</code><br>Student: <code>1BY23CS012</code> / <code>student123</code><span id="demo-extra"></span></div></form>`;
}
function registerForm() {
  return `<form data-f="register" novalidate><h2>Create your account</h2><p class="muted" style="margin:6px 0 18px">Join the library with your college details. You can borrow up to 3 books at a time.</p>
  <div class="g2"><label>USN<input name="usn" required placeholder="1BY23CS050" autocomplete="username" style="text-transform:uppercase"></label><label>Full name<input name="full_name" required autocomplete="name"></label>
  <label>Department<select name="department">${opt(['CSE', 'ISE', 'AIML', 'ECE', 'EEE', 'MECH', 'CIVIL'].map(x => [x, x]))}</select></label><label>Semester<select name="semester">${opt([1, 2, 3, 4, 5, 6, 7, 8].map(x => [x, x]), 1)}</select></label>
  <label>College email<input name="email" type="email" required autocomplete="email"></label><label>Phone<input name="phone" inputmode="numeric" required placeholder="10 digits" autocomplete="tel"></label>
  <label>Password<input name="password" type="password" minlength="6" required autocomplete="new-password" placeholder="At least 6 characters"></label><label>Confirm password<input name="confirm" type="password" required autocomplete="new-password"></label></div>
  <div id="lerr"></div><button class="btn pri" style="width:100%">Create account ${ic('arrow')}</button>
  <p style="text-align:center;margin:16px 0 0">Already registered? <button type="button" class="btn ghost sm" style="color:var(--pri)" data-a="authmode" data-id="login">Sign in</button></p></form>`;
}
function signOut() {
  token = null; me = null; settings = null; categories = null; studentCache = null;
  try { localStorage.removeItem('lms-token'); localStorage.removeItem('lms-user'); } catch (e) { /* ignore */ }
  closeModal(); render();
}

/* ---------------- shell ---------------- */
const LTABS = [['dash', 'Dashboard', 'dash'], ['books', 'Books', 'books'], ['desk', 'Issue & return', 'desk'], ['collect', 'Collections', 'bag'], ['loans', 'Loans', 'loans'], ['students', 'Students', 'students'], ['fines', 'Fines & payments', 'fines'], ['resv', 'Reservations', 'resv'], ['reports', 'Reports', 'chart'], ['database', 'Database', 'db']];
const STABS = [['home', 'Home', 'home'], ['books', 'Catalogue', 'books'], ['mine', 'My books', 'mine'], ['wishlist', 'Wishlist', 'heart'], ['dues', 'Dues & payment', 'fines'], ['profile', 'Profile', 'profile']];
const tabsFor = () => me.role === 'librarian' ? LTABS : STABS;
function render() {
  if (!me) { $('#app').innerHTML = loginView(); if (window.LMS_PREVIEW && $('#demo-extra')) $('#demo-extra').innerHTML = '<br><span class="muted">This preview runs a real SQLite database inside your browser. The full project runs on Node + Express + MySQL.</span>'; return; }
  const L = me.role === 'librarian', tabs = tabsFor();
  if (!tabs.some(t => t[0] === view)) { const h = location.hash.slice(1); view = tabs.some(t => t[0] === h) ? h : tabs[0][0]; }
  const nav = list => list.map(([k, t, i]) => `<button class="${k === view ? 'on' : ''}" data-a="go" data-id="${k}" ${k === view ? 'aria-current="page"' : ''}>${ic(i)}<span>${t}</span><em class="badge hidden" data-badge="${k}"></em></button>`).join('');
  const h = new Date().getHours();
  $('#app').innerHTML = `<div class="shell"><aside class="side"><div class="logo"><span class="mk">${ic('books')}</span>Library</div>
    <div class="navlabel">${L ? 'Librarian' : 'Student'}</div><nav class="nav" aria-label="Sections">${nav(L ? LTABS.slice(0, 9) : STABS)}</nav>
    ${L ? `<div class="navlabel">Backend</div><nav class="nav">${nav(LTABS.slice(9))}</nav>` : ''}
    <div class="sidefoot"><span class="dot"></span><b id="dbname">Database connected</b><br>${settings ? `${settings.loanDays}-day loans · ${settings.maxBooks} books max<br>Fine ${rs(settings.finePerDay)} per day late` : ''}</div></aside>
    <div><header class="topbar"><div><div class="crumb">${esc((tabs.find(t => t[0] === view) || [])[1] || '')}</div><div class="muted small">${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'} · ${fmt(todayStr())}</div></div><div class="sp"></div>
    <div class="bellwrap"><button class="bell" data-a="bell" aria-label="Notifications">${ic('bell')}<span class="cnt hidden" id="bellcnt"></span></button><div id="npanel"></div></div>
    <div class="user"><span class="av">${initials(me.name)}</span><span class="un"><b>${esc(me.name)}</b><small>${L ? 'Librarian' : esc(me.id)}</small></span></div>
    <button class="btn sm" data-a="logout" aria-label="Log out">${ic('logout')}<span class="hide-s">Log out</span></button></header>
    <main><div class="wrap" id="main"></div></main></div></div>`;
  if (window.LMS_PREVIEW) { $('#dbname').textContent = 'SQLite database (preview)'; $('.sidefoot').insertAdjacentHTML('beforeend', '<br><button class="btn sm" style="margin-top:8px" data-a="resetdb">Reset sample data</button>'); }
  loadView();
}
async function loadView() {
  const v = view;
  try { history.replaceState(null, '', '#' + v); } catch (e) { /* ignore */ }
  $('#main').innerHTML = '<div class="skel" style="height:60px;width:40%"></div><div class="skel"></div><div class="skel" style="height:260px"></div>';
  try {
    const html = await V[v]();
    if (v !== view) return;
    $('#main').innerHTML = html;
    if (AFTER[v]) AFTER[v]();
  } catch (e) {
    if (v === view) $('#main').innerHTML = `<div class="alertbox bad">${ic('alert')}<span>${esc(e.message)}</span></div>`;
  }
  refreshBadges();
}
let notes = { unread: 0, items: [] };
async function refreshBadges() {
  if (!me) return;
  try {
    const set = (k, n) => { const b = document.querySelector(`[data-badge="${k}"]`); if (b) { b.textContent = n; b.classList.toggle('hidden', !n); } };
    notes = await api('/notifications');
    const c = $('#bellcnt'); if (c) { c.textContent = notes.unread; c.classList.toggle('hidden', !notes.unread); }
    if (me.role === 'librarian') {
      const d = await api('/dashboard');
      set('loans', d.totals.overdue); set('resv', d.totals.reservations); set('collect', d.totals.pickups); set('fines', d.totals.outstanding ? '!' : 0);
    } else {
      const s = await api('/my/summary');
      set('mine', s.pickups.length + s.open.filter(l => l.status === 'overdue').length); set('dues', s.me.balance ? '!' : 0); set('wishlist', s.wishlist);
    }
  } catch (e) { /* badges are optional */ }
}
function bellPanel() {
  const p = $('#npanel');
  if (p.innerHTML) { p.innerHTML = ''; return; }
  p.innerHTML = `<div class="npanel" role="dialog" aria-label="Notifications"><h4>${ic('bell')} Notifications <span class="sp"></span><span class="muted small">${notes.unread} new</span></h4><div class="list">${notes.items.length ? notes.items.map(n => `<button class="nitem ${n.unread ? 'unread' : ''}" data-a="go" data-id="${esc(n.view)}"><span class="ni ${n.tone}">${ic(n.icon)}</span><span>${esc(n.text)}${n.at ? `<br><span class="muted small">${fmtTime(n.at)}</span>` : ''}</span></button>`).join('') : '<div class="nempty">You are all caught up.</div>'}</div></div>`;
  if (me.role === 'student' && notes.items.some(n => n.icon === 'bell' && n.unread)) api('/notifications/read', { method: 'POST' }).catch(() => {});
}
const V = {}, AFTER = {};

/* ================= LIBRARIAN ================= */
V.dash = async () => {
  const d = await api('/dashboard'), t = d.totals;
  const mx = Math.max(1, ...d.categories.map(c => c.copies)), tmx = Math.max(1, ...d.trend.map(x => x.n));
  return `<section class="banner"><div><h1>${t.overdue ? `${plural(t.overdue, 'book')} ${t.overdue === 1 ? 'is' : 'are'} overdue` : 'Everything is on time'}</h1>
    <p>${t.pickups ? `${plural(t.pickups, 'student')} waiting to collect books · ` : ''}${t.issued_today} issued and ${t.returned_today} returned today · ${t.on_loan} copies out · ${rs(t.outstanding)} in fines to collect.</p>
    <div class="row" style="margin-top:20px"><button class="btn" data-a="go" data-id="desk">${ic('desk')} Issue or return</button>${t.pickups ? `<button class="btn" data-a="go" data-id="collect">${ic('bag')} Collections (${t.pickups})</button>` : ''}<button class="btn acc" data-a="editbook">${ic('plus')} Add a book</button></div></div>
    ${fan(d.popular.length >= 3 ? d.popular : [{ title: 'Library', color: '#2f5bd3' }])}</section>
  <div class="stats">${stat('books', t.titles, 'Titles', '#2446e8')}${stat('loans', t.copies.toLocaleString('en-IN'), 'Physical copies', '#0f8a74')}${stat('desk', t.on_loan, 'On loan now', '#7b4fc9')}
  ${stat('alert', t.overdue, 'Overdue', '#c42a1f', t.overdue)}${stat('bag', t.pickups, 'Waiting to collect', '#127a4a')}${stat('fines', rs(t.outstanding), 'Fines to collect', '#b8572a', t.outstanding)}${stat('check', rs(t.collected), 'Fines collected', '#127a4a')}${stat('students', t.students, 'Members', '#1d8bb0')}</div>
  <div class="cols"><div style="display:grid;gap:20px;align-content:start">
    <div class="panel"><h3>Overdue — follow up</h3>${d.overdue.length ? `<table class="stack"><thead><tr><th>Student</th><th>Book</th><th class="num">Late</th><th class="num">Fine</th><th></th></tr></thead><tbody>${d.overdue.map(l => `<tr><td>${esc(l.student_name)}<br><span class="small muted">${esc(l.usn)}</span></td><td>${esc(l.title)}</td><td class="num">${plural(l.days_late, 'day')}</td><td class="num">${rs(l.fine)}</td><td><div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn sm" data-a="remind" data-id="${l.loan_id}" title="Send a reminder to the student">${ic('send')}</button><button class="btn sm" data-a="ret" data-id="${l.loan_id}">Return</button></div></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No overdue books.</p>'}</div>
    ${d.pickups.length ? `<div class="panel"><h3>Waiting to collect</h3>${d.pickups.map(p => `<div class="row small" style="padding:9px 0;border-bottom:1px solid var(--line)"><span style="flex:1 1 200px"><b>${esc(p.title)}</b><br><span class="muted">${esc(p.student_name)} · collect by ${fmt(p.expires_on)}</span></span><span class="code" style="font-size:14px;padding:4px 8px">${esc(p.pickup_code)}</span></div>`).join('')}<div class="row end" style="margin-top:12px"><button class="btn sm" data-a="go" data-id="collect">Open collections ${ic('arrow')}</button></div></div>` : ''}
    <div class="panel"><h3>Copies by subject</h3><p class="small muted" style="margin:-6px 0 4px">Solid = on loan, light = total copies</p><div class="bars">${d.categories.map(c => `<div class="br" style="--c:${esc(c.color)}"><span>${esc(c.name)}</span><span class="tr"><i style="width:${c.copies / mx * 100}%"></i><em style="width:${c.issued / mx * 100}%"></em></span><span class="n">${c.issued}/${c.copies}</span></div>`).join('')}</div></div>
  </div><div style="display:grid;gap:20px;align-content:start">
    <div class="panel"><h3>Books issued, last 30 days</h3><div class="spark" aria-label="Daily issues">${d.trend.map(x => `<i style="height:${x.n / tmx * 100}%" title="${fmt(x.day)}: ${x.n}"></i>`).join('')}</div><div class="row small muted" style="margin-top:6px"><span>30 days ago</span><span class="sp"></span><span>Today</span></div></div>
    <div class="panel"><h3>Most borrowed</h3><div class="poplist">${d.popular.map((b, i) => `<div><span class="rk">${i + 1}</span><span class="sw" style="--c:${esc(b.color)}"></span><span><b>${esc(b.title)}</b><br><span class="small muted">${esc(b.author)}</span></span><span class="tag">${plural(b.loans, 'loan')}</span></div>`).join('') || '<p class="muted">No loans yet.</p>'}</div></div>
    <div class="panel"><h3>Recent activity</h3><div class="feed">${d.activity.map(a => `<div><span><b>${esc(a.actor)}</b> · <span class="muted small">${fmtTime(a.created_at)}</span><br>${esc(a.action)}</span></div>`).join('')}</div></div>
  </div></div>`;
};

/* ---------- catalogue (both roles) ---------- */
const cat = { q: '', category: '', available: false, sort: 'id', page: 1 };
function bookCard(b) {
  const a = b.available_copies, n = b.total_copies || 1;
  return `<button class="bk" data-a="book" data-id="${esc(b.book_id)}" aria-label="${esc(b.title)}">${cover(b)}<span class="bmeta"><span class="small muted">${esc(b.book_id)} · Shelf ${esc(b.shelf_location || '—')}</span>
    ${b.review_count ? `<span class="rate">${stars(b.avg_rating)} ${Number(b.avg_rating).toFixed(1)} <span class="muted">(${b.review_count})</span></span>` : ''}
    <span class="avail"><span class="meter"><i style="width:${a / n * 100}%"></i></span><span class="${a ? 'okt' : 'badt'}">${a ? `${a} of ${n} free` : 'All out'}</span></span></span></button>`;
}
async function catalogueResults() {
  const p = new URLSearchParams({ q: cat.q, category: cat.category, sort: cat.sort, page: cat.page, limit: 24 });
  if (cat.available) p.set('available', '1');
  const r = await api('/books?' + p);
  return `<p class="small muted">${plural(r.total, 'title')}${cat.q ? ` matching “${esc(cat.q)}”` : ''}</p>
    ${r.rows.length ? `<div class="grid">${r.rows.map(bookCard).join('')}</div>` : empty('No books match. Try another title, author or book ID.')}${pager(r.page, r.pages, 'bpage')}`;
}
async function reloadResults() {
  const box = $('#results'); if (!box) return;
  box.style.opacity = '.5';
  try { box.innerHTML = await catalogueResults(); } catch (e) { box.innerHTML = `<div class="alertbox bad">${esc(e.message)}</div>`; }
  box.style.opacity = '';
}
V.books = async () => {
  await ensureMeta();
  const L = me.role === 'librarian', total = categories.reduce((a, c) => a + c.books, 0);
  return `<div class="head"><div><h2>${L ? 'Book inventory' : 'Catalogue'}</h2><p class="muted">${total} titles across ${categories.length} subjects${L ? '' : ' · tap a book to request it and collect it at the desk'}</p></div><div class="sp"></div>${L ? `<button class="btn pri" data-a="editbook">${ic('plus')} Add book</button>` : ''}</div>
  <div class="toolbar"><div class="search">${ic('search')}<input id="q" type="search" placeholder="Search title, author, book ID, ISBN or publisher" value="${esc(cat.q)}" aria-label="Search books"></div>
    <select id="sort" aria-label="Sort">${opt([['id', 'Book ID'], ['title', 'Title A–Z'], ['popular', 'Most borrowed'], ['rating', 'Top rated'], ['newest', 'Newest added']], cat.sort)}</select>
    <label class="switch"><input type="checkbox" id="avail" ${cat.available ? 'checked' : ''}> Available only</label></div>
  <div class="chips"><button class="chip ${cat.category ? '' : 'on'}" data-a="cat" data-id="">All <small>${total}</small></button>${categories.map(c => `<button class="chip ${String(cat.category) === String(c.category_id) ? 'on' : ''}" data-a="cat" data-id="${c.category_id}" style="--c:${esc(c.color)}"><i></i>${esc(c.name)} <small>${c.books}</small></button>`).join('')}</div>
  <div id="results">${await catalogueResults()}</div>`;
};

async function bookModal(id) {
  loadingModal();
  const b = await api('/books/' + encodeURIComponent(id));
  const L = me.role === 'librarian';
  let act = '';
  const reviews = `<div class="section-title"><h3>Reviews</h3>${b.review_count ? `<span class="rate">${stars(b.avg_rating)} ${Number(b.avg_rating).toFixed(1)} · ${plural(b.review_count, 'review')}</span>` : ''}</div>
    ${!L && b.can_review ? `<form data-f="review" class="panel" style="padding:14px 16px;box-shadow:none;margin-bottom:10px"><input type="hidden" name="book_id" value="${esc(b.book_id)}"><input type="hidden" name="rating" value="${b.my_review ? b.my_review.rating : 0}">
      <b class="small">${b.my_review ? 'Update your review' : 'You borrowed this — rate it'}</b><div class="starpick">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-a="pickstar" data-id="${n}" class="${b.my_review && n <= b.my_review.rating ? 'on' : ''}" aria-label="${n} star">★</button>`).join('')}</div>
      <textarea name="comment" rows="2" placeholder="What did you think? (optional)">${esc(b.my_review ? b.my_review.comment : '')}</textarea><div class="row end" style="margin-top:10px"><button class="btn sm pri">Save review</button></div></form>` : ''}
    ${b.reviews.length ? b.reviews.map(r => `<div class="review"><div class="row" style="gap:8px"><span class="av sm">${initials(r.student_name)}</span><b class="small">${esc(r.student_name)}</b>${stars(r.rating)}<span class="sp"></span><span class="muted small">${fmt(r.created_at)}</span></div>${r.comment ? `<p>${esc(r.comment)}</p>` : ''}</div>`).join('') : '<p class="muted small">No reviews yet.</p>'}`;
  if (L) {
    act = `<div class="section-title"><h3>Copies</h3><span class="muted small">${b.available_copies} on shelf · ${b.issued_copies} issued · ${b.held_copies} on hold</span></div>
    <table class="stack"><thead><tr><th>Accession</th><th>Copy</th><th>Status</th><th>With</th><th></th></tr></thead><tbody>${b.copies.map(c => `<tr><td class="mono">${c.accession_no}</td><td class="mono">${esc(c.copy_id)}</td>
      <td>${c.status === 'available' ? '<span class="tag ok">On shelf</span>' : c.status === 'issued' ? (daysFromToday(c.due_date) < 0 ? '<span class="tag bad">Overdue</span>' : '<span class="tag pri">Issued</span>') : c.status === 'on_hold' ? '<span class="tag warn">On hold</span>' : `<span class="tag">${esc(c.status)}</span>`}</td>
      <td>${c.loan_id ? `${esc(c.student_name)}<br><span class="small muted">${esc(c.usn)} · due ${fmt(c.due_date)}</span>` : c.request_id ? `${esc(c.pickup_name)}<br><span class="small muted">to collect · code ${esc(c.pickup_code)}</span>` : ''}</td>
      <td>${c.loan_id ? `<button class="btn sm" data-a="ret" data-id="${c.loan_id}">Return</button>` : ''}</td></tr>`).join('')}</tbody></table>
    ${b.reservations.length ? `<div class="alertbox warn">${ic('resv')}<span>Reservation queue: ${b.reservations.map((r, i) => `${i + 1}. ${esc(r.student_name)}`).join(' · ')}</span></div>` : ''}
    <div class="section-title"><h3>Issue a copy</h3></div><form data-f="issue" class="row"><input type="hidden" name="book_id" value="${esc(b.book_id)}"><input name="usn" list="dl-students" placeholder="Student USN" required style="flex:1 1 220px" autocomplete="off"><button class="btn pri" ${b.available_copies ? '' : 'disabled'}>Issue</button></form>
    <div class="section-title"><h3>Who borrowed this</h3><span class="muted small">last ${b.history.length}</span></div>
    ${b.history.length ? `<div class="mini-hist"><table><thead><tr><th>Student</th><th>Issued</th><th>Returned</th><th>Status</th></tr></thead><tbody>${b.history.map(h => `<tr><td>${esc(h.student_name)}<br><span class="small muted">${esc(h.usn)}</span></td><td>${fmt(h.issue_date)}</td><td>${fmt(h.return_date)}</td><td>${statusTag(h)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">Never borrowed yet.</p>'}
    ${reviews}
    <div class="row end" style="margin-top:20px"><button class="btn danger" data-a="delbook" data-id="${esc(b.book_id)}">Withdraw</button><button class="btn" data-a="editbook" data-id="${esc(b.book_id)}">Edit details</button></div>`;
  } else {
    let main;
    if (b.i_have_it) main = `<div class="alertbox ok">${ic('check')}<span>You have this book.</span></div>`;
    else if (b.my_pickup) main = `<div class="ticket"><div><b>Ready for you at the desk</b><br><span class="muted small">Show this code by ${fmt(b.my_pickup.expires_on)} · Shelf ${esc(b.shelf_location)}</span></div><span class="code">${esc(b.my_pickup.pickup_code)}</span></div><div class="row end" style="margin-top:10px"><button class="btn sm" data-a="unpick" data-id="${b.my_pickup.request_id}">Cancel request</button></div>`;
    else if (b.available_copies) main = `<button class="btn pri" style="flex:1" data-a="pickup" data-id="${esc(b.book_id)}">${ic('bag')} Request to collect</button>`;
    else if (b.my_reservation) main = `<span class="tag warn">Reserved — you'll be notified</span><span class="sp"></span><button class="btn sm" data-a="unresv" data-id="${b.my_reservation}">Cancel reservation</button>`;
    else main = `<button class="btn pri" style="flex:1" data-a="resv" data-id="${esc(b.book_id)}">${ic('resv')} Reserve — notify me when back</button>`;
    act = `<div class="row" style="margin-top:18px;align-items:stretch">${b.my_pickup || b.i_have_it ? `<div style="flex:1">${main}</div>` : main}<button class="heart ${b.in_wishlist ? 'on' : ''}" data-a="wish" data-id="${esc(b.book_id)}" data-on="${b.in_wishlist ? 1 : 0}" title="${b.in_wishlist ? 'Remove from wishlist' : 'Save to wishlist'}" aria-label="Wishlist">${ic('heart')}</button></div>
      ${b.available_copies && !b.i_have_it && !b.my_pickup ? `<p class="small muted" style="margin:8px 0 0">We'll keep a copy aside for ${plural(settings ? settings.pickupDays : 2, 'day')}. Show your pickup code at the issue desk.</p>` : ''}${reviews}`;
  }
  modal(`<div class="row" style="align-items:flex-start;flex-wrap:nowrap;gap:18px">${cover(b, 'mini')}<div><h2>${esc(b.title)}</h2><div class="muted" style="margin-top:4px">${esc(b.author)}</div>
    <div class="row" style="gap:6px;margin-top:10px"><span class="tag ${b.available_copies ? 'ok' : 'bad'}">${b.available_copies} of ${b.total_copies} available</span>${b.reservations_waiting ? `<span class="tag warn">${b.reservations_waiting} reserved</span>` : ''}<span class="tag">${esc(b.category)}</span></div></div></div>
    ${b.description ? `<p>${esc(b.description)}</p>` : ''}
    <dl class="info"><dt>Book ID</dt><dd class="mono">${esc(b.book_id)}</dd><dt>ISBN</dt><dd>${esc(b.isbn || '—')}</dd><dt>Publisher</dt><dd>${esc(b.publisher || '—')}${b.pub_year ? ', ' + b.pub_year : ''}</dd>${b.edition ? `<dt>Edition</dt><dd>${esc(b.edition)}</dd>` : ''}<dt>Shelf</dt><dd>${esc(b.shelf_location || '—')}</dd><dt>Added</dt><dd>${fmt(b.added_on)}</dd></dl>${act}${L ? await studentDatalist() : ''}`);
}
async function studentDatalist() {
  if (!studentCache) studentCache = await api('/students');
  return `<datalist id="dl-students">${studentCache.map(s => `<option value="${esc(s.usn)}">${esc(s.full_name)}</option>`).join('')}</datalist>`;
}
async function editBook(id) {
  await ensureMeta();
  loadingModal();
  const b = id ? await api('/books/' + encodeURIComponent(id)) : { category_id: categories[0].category_id, total_copies: 1 };
  modal(`<h2>${id ? 'Edit book' : 'Add a book'}</h2><form data-f="savebook" style="margin-top:16px"><input type="hidden" name="id" value="${esc(id || '')}">
    <label>Title<input name="title" required value="${esc(b.title)}"></label><label>Author(s)<input name="author" required value="${esc(b.author)}"></label>
    <div class="g2"><label>Subject<select name="category_id">${opt(categories.map(c => [c.category_id, c.name]), b.category_id)}</select></label><label>Number of copies<input name="copies" type="number" min="1" max="50" required value="${esc(b.total_copies)}"></label>
    <label>ISBN<input name="isbn" value="${esc(b.isbn)}"></label><label>Publisher<input name="publisher" value="${esc(b.publisher)}"></label>
    <label>Year<input name="pub_year" type="number" min="1500" max="2100" value="${esc(b.pub_year)}"></label><label>Edition<input name="edition" value="${esc(b.edition)}" placeholder="e.g. 3rd"></label>
    <label>Shelf location<input name="shelf_location" value="${esc(b.shelf_location)}" placeholder="e.g. A4-12"></label></div>
    <label>Description<textarea name="description" rows="3">${esc(b.description)}</textarea></label>
    <div class="row end"><button type="button" class="btn" data-a="close">Cancel</button><button class="btn pri">${id ? 'Save changes' : 'Add book'}</button></div></form>`);
}

/* ---------- issue & return ---------- */
const desk = { q: '', page: 1 };
V.desk = async () => {
  await ensureMeta();
  const r = await api('/loans?' + new URLSearchParams({ status: 'active', q: desk.q, page: desk.page }));
  return `<div class="head"><div><h2>Issue &amp; return</h2><p class="muted">Loans run ${settings.loanDays} days · up to ${settings.maxBooks} books per student · blocked above ${rs(settings.blockDuesAbove)} in dues</p></div></div>
  <div class="panel"><h3>${ic('desk')} Issue a book</h3><form data-f="issue" class="g2" style="margin-top:12px"><label>Student USN<input name="usn" list="dl-students" required placeholder="e.g. 1BY23CS012" autocomplete="off"></label>
    <label>Book ID<input name="book_id" id="bookpick" list="dl-books" required placeholder="Type a title or BK-0001" autocomplete="off"></label>
    <span class="muted small" style="align-self:center">Due back on <b>${fmt(new Date(Date.now() + settings.loanDays * 864e5).toLocaleDateString('en-CA'))}</b></span><div class="row end"><button class="btn pri">Issue book</button></div></form>
    <datalist id="dl-books"></datalist>${await studentDatalist()}</div>
  <div class="sec"><h3>Books out now — who has what</h3><span class="muted small">${r.total} open loans</span><div class="sp"></div><div class="search" style="max-width:360px">${ic('search')}<input id="deskq" type="search" placeholder="Find by student, USN or title" value="${esc(desk.q)}" aria-label="Search open loans"></div></div>
  ${r.rows.length ? loanTable(r.rows, true) : empty('No books are out right now.')}${pager(r.page, r.pages, 'dpage')}`;
};
function loanTable(rows, withActions) {
  return `<table class="stack"><thead><tr><th>Loan</th><th>Book</th><th>Student</th><th>Issued</th><th>Due</th>${withActions ? '' : '<th>Returned</th>'}<th>Status</th><th class="num">Fine</th>${withActions ? '<th></th>' : ''}</tr></thead><tbody>${rows.map(l => `<tr>
    <td class="mono">#${l.loan_id}${l.renew_count ? ' <span class="tag">renewed</span>' : ''}</td><td>${esc(l.title)}<br><span class="small muted mono">${esc(l.copy_id)}</span></td>
    <td>${esc(l.student_name)}<br><span class="small muted">${esc(l.usn)}</span></td><td>${fmt(l.issue_date)}</td><td>${fmt(l.due_date)}</td>${withActions ? '' : `<td>${fmt(l.return_date)}</td>`}
    <td>${statusTag(l)}</td><td class="num">${rs(l.fine)}</td>${withActions ? `<td><div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn sm" data-a="remind" data-id="${l.loan_id}" title="Send a reminder">${ic('send')}</button><button class="btn sm" data-a="ret" data-id="${l.loan_id}">Return</button></div></td>` : ''}</tr>`).join('')}</tbody></table>`;
}
AFTER.desk = () => {
  const inp = $('#bookpick');
  inp.addEventListener('input', debounce(async () => {
    const v = inp.value.trim(); if (v.length < 2 || /^BK-\d{4}$/i.test(v)) return;
    try {
      const r = await api('/books?' + new URLSearchParams({ q: v, available: '1', limit: 12 }));
      $('#dl-books').innerHTML = r.rows.map(b => `<option value="${esc(b.book_id)}">${esc(b.title)} (${b.available_copies} free)</option>`).join('');
    } catch (e) { /* ignore */ }
  }, 250));
};

/* ---------- collections (pick-up requests) ---------- */
V.collect = async () => {
  await ensureMeta();
  const r = await api('/pickups');
  return `<div class="head"><div><h2>Collections</h2><p class="muted">Books students requested online. Fetch the copy from the shelf, check the code, and hand it over.</p></div></div>
  <div class="steps"><div><b class="n">1</b><span>Student taps <b>Request to collect</b>; the system puts one copy on hold for ${plural(settings.pickupDays, 'day')}.</span></div>
    <div><b class="n">2</b><span>Pull the copy from the shelf shown on the card.</span></div><div><b class="n">3</b><span>Check the 6-character code and press <b>Hand over</b>. The loan starts now.</span></div></div>
  ${r.ready.length ? `<div class="cgrid">${r.ready.map(p => `<div class="ccard">${cover({ title: p.title, color: p.color }, 'mini')}<div><b>${esc(p.title)}</b><div class="meta">${esc(p.student_name)} · ${esc(p.usn)}<br>Shelf <b>${esc(p.shelf_location)}</b> · copy <span class="mono">${esc(p.copy_id)}</span><br>Requested ${fmtTime(p.requested_at)} · ${daysFromToday(p.expires_on) <= 0 ? '<b style="color:var(--warn)">expires today</b>' : `held until ${fmt(p.expires_on)}`}</div><div style="margin-top:8px"><span class="code" style="font-size:18px;padding:5px 10px">${esc(p.pickup_code)}</span></div></div>
      <form class="acts" data-f="handover"><input type="hidden" name="id" value="${p.request_id}"><input name="code" placeholder="Enter code" aria-label="Pickup code" maxlength="6" autocomplete="off"><button class="btn sm pri">${ic('check')} Hand over</button><button type="button" class="btn sm" data-a="unpick" data-id="${p.request_id}">Cancel</button></form></div>`).join('')}</div>` : empty('No one is waiting to collect a book right now.')}
  <div class="sec"><h3>Recent collection requests</h3></div>
  ${r.recent.length ? `<table class="stack"><thead><tr><th>Book</th><th>Student</th><th>Requested</th><th>Code</th><th>Outcome</th></tr></thead><tbody>${r.recent.map(p => `<tr><td>${esc(p.title)}</td><td>${esc(p.student_name)}</td><td>${fmtTime(p.requested_at)}</td><td class="mono">${esc(p.pickup_code)}</td><td>${p.status === 'collected' ? `<span class="tag ok">Collected · loan #${p.loan_id}</span>` : p.status === 'expired' ? '<span class="tag warn">Not collected in time</span>' : '<span class="tag">Cancelled</span>'}</td></tr>`).join('')}</tbody></table>` : empty('No past requests yet.')}`;
};

/* ---------- loans register ---------- */
const lr = { status: 'all', q: '', page: 1 };
V.loans = async () => {
  const r = await api('/loans?' + new URLSearchParams(lr));
  return `<div class="head"><div><h2>Loan register</h2><p class="muted">Every issue and return, read from the <code>v_loan_details</code> view</p></div><div class="sp"></div><button class="btn" data-a="export" data-id="loans">${ic('download')} Export CSV</button></div>
  <div class="toolbar"><div class="chips" style="margin:0">${[['all', 'All'], ['active', 'On loan'], ['overdue', 'Overdue'], ['returned', 'Returned']].map(([k, t]) => `<button class="chip ${lr.status === k ? 'on' : ''}" data-a="lf" data-id="${k}">${t}</button>`).join('')}</div><div class="sp"></div>
  <div class="search" style="max-width:380px">${ic('search')}<input id="lq" type="search" placeholder="Loan ID, book, student or USN" value="${esc(lr.q)}" aria-label="Search loans"></div></div>
  <p class="small muted">${plural(r.total, 'loan')}</p>${r.rows.length ? loanTable(r.rows, false) : empty('No loans match.')}${pager(r.page, r.pages, 'lpage')}`;
};

/* ---------- students ---------- */
const sq = { q: '' };
V.students = async () => {
  const rows = await api('/students?' + new URLSearchParams(sq));
  studentCache = null;
  return `<div class="head"><div><h2>Students</h2><p class="muted">${plural(rows.length, 'member')} · who has which book right now</p></div><div class="sp"></div><button class="btn" data-a="export" data-id="students">${ic('download')} Export</button><button class="btn pri" data-a="addstu">${ic('plus')} Add student</button></div>
  <div class="toolbar"><div class="search" style="max-width:420px">${ic('search')}<input id="sq" type="search" placeholder="Search by USN, name or department" value="${esc(sq.q)}" aria-label="Search students"></div></div>
  ${rows.length ? `<table class="stack"><thead><tr><th>Student</th><th>Dept · Sem</th><th>Has now</th><th class="num">Dues</th></tr></thead><tbody>${rows.map(s => `<tr class="click" data-a="stu" data-id="${esc(s.usn)}" tabindex="0"><td><span class="who2"><span class="av sm">${initials(s.full_name)}</span><span>${esc(s.full_name)}<br><span class="small muted mono">${esc(s.usn)}</span></span></span></td><td>${esc(s.department)} · ${s.semester}</td>
    <td><div class="taglist">${s.current.map(l => `<span class="tag ${l.status === 'overdue' ? 'bad' : 'pri'}" title="Due ${fmt(l.due_date)}">${esc(l.title)}</span>`).join('')}${s.pickups.map(t => `<span class="tag warn" title="Waiting to collect">${ic('bag')} ${esc(t)}</span>`).join('')}${!s.current.length && !s.pickups.length ? '<span class="muted small">—</span>' : ''}</div></td>
    <td class="num">${s.dues ? `<span class="tag bad">${rs(s.dues)}</span>` : '—'}</td></tr>`).join('')}</tbody></table>` : empty('No students match.')}`;
};
async function studentModal(usn) {
  loadingModal();
  const s = await api('/students/' + encodeURIComponent(usn));
  modal(`<div class="row" style="gap:14px"><span class="av" style="width:52px;height:52px;font-size:17px">${initials(s.full_name)}</span><div><h2>${esc(s.full_name)}</h2><div class="muted">${esc(s.usn)} · ${esc(s.department)} · Semester ${s.semester}</div></div></div>
    <dl class="info"><dt>Email</dt><dd>${esc(s.email)}</dd><dt>Phone</dt><dd>${esc(s.phone)}</dd><dt>Member since</dt><dd>${fmt(s.joined_on)}</dd><dt>Borrowed</dt><dd>${plural(s.loans.length, 'book')} · ${plural(s.reviews, 'review')}</dd><dt>Fines</dt><dd>${rs(s.total_fines)} total · ${rs(s.total_paid)} paid · <b style="color:${s.balance ? 'var(--bad)' : 'var(--ok)'}">${rs(s.balance)} due</b></dd></dl>
    ${s.pickups.length ? `<div class="alertbox ok">${ic('bag')}<span>Waiting to collect: ${s.pickups.map(p => `${esc(p.title)} (code ${esc(p.pickup_code)})`).join(', ')}</span></div>` : ''}
    <h3>Borrowing history</h3>${s.loans.length ? s.loans.map(l => `<div class="row small" style="padding:9px 0;border-bottom:1px solid var(--line)"><span style="flex:1 1 220px"><b>${esc(l.title)}</b><br><span class="muted">${fmt(l.issue_date)} → ${l.return_date ? fmt(l.return_date) : 'due ' + fmt(l.due_date)}</span></span>${statusTag(l)}${l.fine ? `<span class="tag warn">${rs(l.fine)}</span>` : ''}${l.return_date ? '' : `<button class="btn sm" data-a="remind" data-id="${l.loan_id}">${ic('send')}</button><button class="btn sm" data-a="ret" data-id="${l.loan_id}">Return</button>`}</div>`).join('') : '<p class="muted">No loans yet.</p>'}
    <div class="row end" style="margin-top:18px">${s.balance ? `<button class="btn acc" data-a="cash" data-id="${esc(s.usn)}" data-amt="${s.balance}" data-name="${esc(s.full_name)}">Record payment</button>` : ''}</div>`);
}

/* ---------- fines ---------- */
V.fines = async () => {
  await ensureMeta();
  const [owe, pays] = await Promise.all([api('/fines'), api('/payments')]);
  return `<div class="head"><div><h2>Fines &amp; payments</h2><p class="muted">${rs(settings.finePerDay)} per day late, counted until the book comes back · from <code>v_student_dues</code></p></div><div class="sp"></div><button class="btn" data-a="export" data-id="payments">${ic('download')} Export payments</button></div>
  <div class="sec" style="margin-top:0"><h3>Outstanding</h3><span class="muted small">${rs(owe.reduce((a, s) => a + s.balance, 0))} across ${plural(owe.length, 'student')}</span></div>
  ${owe.length ? `<table class="stack"><thead><tr><th>Student</th><th class="num">Total fines</th><th class="num">Paid</th><th class="num">Due</th><th></th></tr></thead><tbody>${owe.map(s => `<tr><td><span class="who2"><span class="av sm">${initials(s.full_name)}</span><span>${esc(s.full_name)}<br><span class="small muted">${esc(s.usn)}</span></span></span></td><td class="num">${rs(s.total_fines)}</td><td class="num">${rs(s.total_paid)}</td><td class="num"><b>${rs(s.balance)}</b></td><td><button class="btn sm acc" data-a="cash" data-id="${esc(s.usn)}" data-amt="${s.balance}" data-name="${esc(s.full_name)}">Record payment</button></td></tr>`).join('')}</tbody></table>` : empty('No one owes anything.')}
  <div class="sec"><h3>Payment history</h3></div>
  ${pays.length ? `<table class="stack"><thead><tr><th>Receipt</th><th>Date</th><th>Student</th><th>Method</th><th>Reference</th><th class="num">Amount</th></tr></thead><tbody>${pays.map(p => `<tr><td class="mono">PY-${String(p.payment_id).padStart(4, '0')}</td><td>${fmtTime(p.paid_on)}</td><td>${esc(p.student_name)}</td><td>${esc(p.method)}</td><td class="mono small">${esc(p.reference)}</td><td class="num">${rs(p.amount)}</td></tr>`).join('')}</tbody></table>` : empty('No payments yet.')}`;
};

/* ---------- reservations ---------- */
V.resv = async () => {
  const rows = await api('/reservations');
  return `<div class="head"><div><h2>Reservations</h2><p class="muted">Students queue for books when every copy is out. Issue to the first in line when a copy comes back.</p></div></div>
  ${rows.length ? `<table class="stack"><thead><tr><th>Book</th><th>Student</th><th>Reserved on</th><th>On shelf</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.title)}<br><span class="small muted mono">${esc(r.book_id)}</span></td><td>${esc(r.student_name)}<br><span class="small muted">${esc(r.usn)}</span></td><td>${fmt(r.reserved_on)}</td><td>${r.available_copies ? `<span class="tag ok">${r.available_copies} free</span>` : '<span class="tag bad">None</span>'}</td><td><div class="row" style="gap:6px"><button class="btn sm pri" data-a="issuer" data-id="${esc(r.book_id)}" data-usn="${esc(r.usn)}" ${r.available_copies ? '' : 'disabled'}>Issue now</button><button class="btn sm" data-a="unresv" data-id="${r.reservation_id}">Cancel</button></div></td></tr>`).join('')}</tbody></table>` : empty('No reservations waiting.')}`;
};

/* ---------- reports ---------- */
V.reports = async () => {
  const r = await api('/reports'), s = r.stats;
  const mx = Math.max(1, ...r.monthly.flatMap(m => [m.issued, m.returned])), fmx = Math.max(1, ...r.monthly.map(m => m.collected));
  const cmx = Math.max(1, ...r.by_category.map(c => c.loans));
  return `<div class="head"><div><h2>Reports</h2><p class="muted">Circulation and fines over the last six months</p></div><div class="sp"></div>
    <div class="exports">${[['loans', 'Loans'], ['books', 'Books'], ['students', 'Students'], ['payments', 'Payments']].map(([k, t]) => `<button class="btn sm" data-a="export" data-id="${k}">${ic('download')} ${t}</button>`).join('')}</div></div>
  <div class="kpis"><div class="kpi"><b>${s.total_loans}</b><span>Loans so far</span></div><div class="kpi"><b>${s.on_time_rate}%</b><span>Returned on time</span></div><div class="kpi"><b>${s.avg_days}</b><span>Average days kept</span></div>
    <div class="kpi"><b>${rs(s.fines_total)}</b><span>Fines charged</span></div><div class="kpi"><b>${s.reviews}</b><span>Student reviews</span></div><div class="kpi"><b>${s.never_borrowed}</b><span>Titles never borrowed</span></div></div>
  <div class="cols"><div class="panel"><div class="row"><h3>Books issued and returned</h3><span class="sp"></span><div class="legend"><span><i style="background:var(--pri)"></i>Issued</span><span><i style="background:color-mix(in srgb,var(--acc) 85%,#fff)"></i>Returned</span></div></div>
      <div class="chart" style="margin-top:26px">${r.monthly.map(m => `<div class="grp"><i style="height:${m.issued / mx * 100}%"><span>${m.issued}</span></i><i class="b" style="height:${m.returned / mx * 100}%"><span>${m.returned}</span></i></div>`).join('')}</div>
      <div class="chart-x">${r.monthly.map(m => `<span>${monthName(m.month)}</span>`).join('')}</div></div>
    <div class="panel"><h3>Fines collected</h3><div class="chart" style="margin-top:26px;height:180px">${r.monthly.map(m => `<div class="grp"><i style="height:${m.collected / fmx * 100}%;background:var(--ok);width:min(34px,60%)"><span>${m.collected ? rs(m.collected) : ''}</span></i></div>`).join('')}</div>
      <div class="chart-x">${r.monthly.map(m => `<span>${monthName(m.month)}</span>`).join('')}</div></div></div>
  <div class="cols" style="margin-top:20px"><div class="panel"><h3>Most borrowed books</h3><div class="rank">${r.top_books.map((b, i) => `<div><span class="rk">${i + 1}</span><span><b>${esc(b.title)}</b><br><span class="small muted">${esc(b.author)}</span></span><span class="tag">${plural(b.loans, 'loan')}</span></div>`).join('')}</div></div>
    <div style="display:grid;gap:20px;align-content:start"><div class="panel"><h3>Top readers</h3><div class="rank">${r.top_readers.slice(0, 6).map((u, i) => `<div><span class="rk">${i + 1}</span><span><b>${esc(u.full_name)}</b><br><span class="small muted">${esc(u.usn)} · ${esc(u.department)}</span></span><span class="tag pri">${plural(u.loans, 'book')}</span></div>`).join('')}</div></div>
    <div class="panel"><h3>Highest rated</h3><div class="rank">${r.top_rated.map((b, i) => `<div><span class="rk">${i + 1}</span><span><b>${esc(b.title)}</b></span><span class="rate">${stars(b.avg_rating)} ${Number(b.avg_rating).toFixed(1)}</span></div>`).join('') || '<p class="muted small">Not enough reviews yet.</p>'}</div></div></div></div>
  <div class="panel" style="margin-top:20px"><h3>Loans by subject</h3><div class="bars">${r.by_category.map(c => `<div class="br" style="--c:${esc(c.color)}"><span>${esc(c.name)}</span><span class="tr"><em style="width:${c.loans / cmx * 100}%"></em></span><span class="n">${c.loans}</span></div>`).join('')}</div></div>`;
};
async function exportCsv(type) {
  const r = await api('/reports/export?type=' + encodeURIComponent(type));
  let downloaded = false;
  try {
    const url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = r.filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000); downloaded = !window.LMS_PREVIEW;
  } catch (e) { /* downloads blocked */ }
  if (downloaded) { toast(`Downloaded ${r.filename} (${plural(r.rows, 'row')})`); return; }
  modal(`<h2>Export ${esc(type)}</h2><p class="muted">${plural(r.rows, 'row')} as CSV. If the download didn't start, copy the data below and paste it into Excel or Google Sheets.</p><textarea id="csvtext" rows="10" class="mono" style="font-size:12px" readonly>${esc(r.csv)}</textarea><div class="row end" style="margin-top:12px"><button class="btn pri" data-a="copycsv">${ic('copy')} Copy CSV</button></div>`);
}

/* ---------- database explorer ---------- */
const dbs = { tab: 'tables', table: 'books', page: 1, sql: "SELECT title, author, available_copies\nFROM v_book_availability JOIN books USING (book_id, title)\nWHERE available_copies = 0;", result: null };
const SAMPLES = () => [
  ['Overdue loans', "SELECT loan_id, student_name, title, due_date, days_late, fine\nFROM v_loan_details\nWHERE status = 'overdue'\nORDER BY days_late DESC;"],
  ['Who has which book', "SELECT student_name, usn, title, copy_id, due_date, status\nFROM v_loan_details\nWHERE status <> 'returned'\nORDER BY student_name;"],
  ['Student dues', 'SELECT usn, full_name, total_fines, total_paid, balance\nFROM v_student_dues\nORDER BY balance DESC;'],
  ['Books per subject', 'SELECT c.name AS subject, COUNT(*) AS titles\nFROM books b JOIN categories c ON c.category_id = b.category_id\nGROUP BY c.name\nORDER BY titles DESC;'],
  ['Most borrowed', 'SELECT b.title, COUNT(*) AS times_borrowed\nFROM loans l\nJOIN book_copies c ON c.copy_id = l.copy_id\nJOIN books b ON b.book_id = c.book_id\nGROUP BY b.title\nORDER BY times_borrowed DESC\nLIMIT 10;'],
  ['Collection requests', "SELECT p.request_id, s.full_name, b.title, p.pickup_code, p.status, p.expires_on\nFROM pickup_requests p\nJOIN students s ON s.usn = p.usn\nJOIN books b ON b.book_id = p.book_id\nORDER BY p.request_id DESC;"],
  ['Top rated', 'SELECT b.title, r.avg_rating, r.review_count\nFROM v_book_ratings r JOIN books b ON b.book_id = r.book_id\nORDER BY r.avg_rating DESC, r.review_count DESC\nLIMIT 10;'],
  dbEngine === 'SQLite' ? ['Table structure', 'PRAGMA table_info(loans);'] : ['Table structure', 'DESCRIBE loans;'],
  dbEngine === 'SQLite' ? ['Triggers', "SELECT name, sql FROM sqlite_master WHERE type = 'trigger';"] : ['Triggers', 'SHOW TRIGGERS;'],
];
const ENDPOINTS = [
  ['POST', '/api/auth/login', 'Sign in; returns a JWT token', 'Anyone'], ['GET', '/api/auth/me', 'Current user from the token', 'Signed in'], ['POST', '/api/auth/change-password', 'Change own password', 'Signed in'],
  ['GET', '/api/books', 'Search and page the catalogue (?q, category, available, sort, page)', 'Signed in'], ['GET', '/api/books/:id', 'One book: copies, borrowing history, reviews', 'Signed in'],
  ['POST', '/api/books', 'Add a book and its copies', 'Librarian'], ['PUT', '/api/books/:id', 'Edit a book; add or withdraw copies', 'Librarian'], ['DELETE', '/api/books/:id', 'Withdraw a book (history kept)', 'Librarian'],
  ['POST', '/api/books/:id/reviews', 'Rate and review a borrowed book', 'Student'], ['GET', '/api/categories', 'Subjects with book counts', 'Signed in'],
  ['POST', '/api/pickups', 'Request a book online; puts a copy on hold with a code', 'Student'], ['GET', '/api/pickups', 'Collection requests waiting at the desk', 'Signed in'],
  ['POST', '/api/pickups/:id/handover', 'Check the code and start the loan (transaction)', 'Librarian'], ['DELETE', '/api/pickups/:id', 'Cancel a collection request', 'Owner / Librarian'],
  ['POST', '/api/loans/issue', 'Issue a copy at the desk (transaction)', 'Librarian'], ['POST', '/api/loans/:id/return', 'Return a copy and fix the fine', 'Librarian'], ['POST', '/api/loans/:id/renew', 'Extend the due date once', 'Student / Librarian'],
  ['POST', '/api/loans/:id/remind', 'Send the student a reminder notice', 'Librarian'], ['GET', '/api/loans', 'Loan register (?status, q, page)', 'Librarian'], ['GET', '/api/my/loans', 'My loans', 'Student'],
  ['GET', '/api/students', 'Members, dues and the books each one has', 'Librarian'], ['POST', '/api/students', 'Register a student', 'Librarian'], ['GET', '/api/students/:usn', 'Profile, loans and payments', 'Librarian / self'],
  ['GET', '/api/fines', 'Students who owe money', 'Librarian'], ['GET', '/api/my/dues', 'My fines breakdown', 'Student'], ['GET', '/api/payments', 'Payment history', 'Signed in'],
  ['POST', '/api/payments/pay', 'Pay dues online (simulated gateway)', 'Student'], ['POST', '/api/payments/record', 'Record cash, UPI or a waiver at the desk', 'Librarian'],
  ['GET', '/api/reservations', 'Reservation queue', 'Signed in'], ['POST', '/api/reservations', 'Reserve a book that is fully issued', 'Student'], ['DELETE', '/api/reservations/:id', 'Cancel a reservation', 'Owner / Librarian'],
  ['GET', '/api/my/wishlist', 'My saved books', 'Student'], ['POST', '/api/wishlist', 'Save a book', 'Student'], ['DELETE', '/api/wishlist/:id', 'Remove a saved book', 'Student'],
  ['GET', '/api/notifications', 'Due dates, overdue books, pickups, reminders', 'Signed in'], ['GET', '/api/dashboard', 'Totals, overdue list, charts, activity', 'Librarian'], ['GET', '/api/my/summary', 'Student home screen', 'Student'],
  ['GET', '/api/reports', 'Monthly circulation, top books and readers', 'Librarian'], ['GET', '/api/reports/export', 'CSV export of loans, books, students or payments', 'Librarian'],
  ['GET', '/api/db/overview', 'Tables, columns, keys and triggers', 'Librarian'], ['GET', '/api/db/tables/:name', 'Rows of any table or view', 'Librarian'], ['POST', '/api/db/query', 'Read-only SQL console', 'Librarian'], ['GET', '/api/health', 'Server and database status', 'Anyone'],
];
function dataGrid(columns, rows) {
  if (!rows.length) return empty('No rows.');
  return `<div class="grid-data"><table><thead><tr>${columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${columns.map(c => r[c] === null || r[c] === undefined ? '<td class="null">NULL</td>' : `<td title="${esc(r[c])}">${esc(typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
V.database = async () => {
  const o = await api('/db/overview');
  dbEngine = o.server.engine;
  const nT = o.tables.filter(t => t.kind === 'table').length, nV = o.tables.length - nT, rowsTotal = o.tables.filter(t => t.kind === 'table').reduce((a, t) => a + t.rows, 0);
  let body = '';
  if (dbs.tab === 'tables') {
    if (!o.tables.some(t => t.name === dbs.table)) dbs.table = o.tables[0].name;
    const t = await api(`/db/tables/${encodeURIComponent(dbs.table)}?page=${dbs.page}`);
    const cols = o.columns.filter(c => c.tbl === dbs.table), fks = o.relations.filter(r => r.from_table === dbs.table).map(r => r.from_column);
    const kind = o.tables.find(x => x.name === dbs.table).kind;
    body = `<div class="dbgrid"><div class="tlist">${o.tables.map(x => `<button class="${x.name === dbs.table ? 'on' : ''}" data-a="dbt" data-id="${esc(x.name)}">${ic(x.kind === 'view' ? 'eye' : 'table')}${esc(x.name)}<small>${x.rows}</small></button>`).join('')}</div>
      <div><div class="row" style="margin-bottom:12px"><h3 style="font-family:var(--mono);font-size:18px">${esc(dbs.table)}</h3><span class="tag ${kind === 'view' ? 'warn' : 'pri'}">${kind}</span><span class="muted small">${plural(t.total, 'row')} · ${plural(cols.length, 'column')}</span></div>
      <details style="margin-bottom:14px"><summary class="small" style="cursor:pointer;font-weight:700">Structure</summary><table style="margin-top:10px"><thead><tr><th>Column</th><th>Type</th><th>Key</th><th>Null</th><th>Default / extra</th></tr></thead><tbody>${cols.map(c => `<tr><td class="mono">${esc(c.name)}</td><td class="mono small">${esc(c.type)}</td><td>${c.col_key === 'PRI' ? '<span class="kbadge">PK</span>' : ''}${fks.includes(c.name) ? ' <span class="kbadge fk">FK</span>' : ''}${c.col_key === 'UNI' ? '<span class="kbadge">UNIQUE</span>' : ''}</td><td>${c.nullable === 'YES' ? 'yes' : ''}</td><td class="mono small">${esc([c.dflt, c.extra].filter(Boolean).join(' '))}</td></tr>`).join('')}</tbody></table></details>
      ${dataGrid(t.columns, t.rows)}${pager(t.page, t.pages, 'dbpage')}</div></div>`;
  } else if (dbs.tab === 'console') {
    body = `<div class="console"><textarea id="sql" spellcheck="false" aria-label="SQL query">${esc(dbs.sql)}</textarea><div class="row"><span class="hint">Read-only: SELECT${dbEngine === 'SQLite' ? ' and PRAGMA' : ', SHOW, DESCRIBE'} · Ctrl/⌘ + Enter to run</span><span class="sp"></span><button class="btn pri sm" data-a="runsql">${ic('play')} Run query</button></div></div>
      <div class="samples">${SAMPLES().map(([t], i) => `<button class="chip" data-a="sample" data-id="${i}">${esc(t)}</button>`).join('')}</div><div id="sqlout">${sqlResult()}</div>`;
  } else if (dbs.tab === 'schema') {
    const tables = o.tables.filter(t => t.kind === 'table');
    body = `<p class="muted" style="margin-top:0">Read live from the database's own catalogue. <span class="kbadge">PK</span> primary key, <span class="kbadge fk">FK</span> foreign key.</p>
      <div class="er">${tables.map(t => { const fk = o.relations.filter(r => r.from_table === t.name); return `<div class="ent"><h4><span>${esc(t.name)}</span><span>${t.rows}</span></h4>${o.columns.filter(c => c.tbl === t.name).map(c => { const f = fk.find(r => r.from_column === c.name); return `<div><span>${c.col_key === 'PRI' ? '<span class="kbadge">PK</span> ' : ''}${f ? '<span class="kbadge fk">FK</span> ' : ''}${esc(c.name)}</span><span>${f ? '→ ' + esc(f.to_table) : esc(String(c.type).replace(/\(.*\)/, ''))}</span></div>`; }).join('')}</div>`; }).join('')}</div>
      <div class="cols" style="margin-top:24px"><div class="panel"><h3>Relationships</h3>${o.relations.map(r => `<div class="rel"><span>${esc(r.from_table)}.${esc(r.from_column)}</span>${ic('arrow')}<span>${esc(r.to_table)}.${esc(r.to_column)}</span></div>`).join('')}</div>
      <div class="panel"><h3>Triggers</h3>${o.triggers.map(t => `<p style="margin:8px 0 4px"><b class="mono">${esc(t.name)}</b> <span class="tag">${esc(t.timing)} ${esc(t.event)} on ${esc(t.tbl)}</span></p><pre class="sql">${esc(t.body)}</pre>`).join('')}
      <h3 style="margin-top:18px">Views</h3>${o.tables.filter(t => t.kind === 'view').map(t => `<div class="rel">${ic('eye')}<span>${esc(t.name)}</span><span class="muted">${plural(t.rows, 'row')}</span></div>`).join('')}</div></div>`;
  } else {
    body = `<p class="muted" style="margin-top:0">The website talks to these REST routes. Every call shows up in the terminal running <code>npm start</code>.</p>
      <div class="panel" style="padding:0;overflow:hidden">${ENDPOINTS.map(([m, p, d, w]) => `<div class="ep"><span class="m ${m}">${m}</span><code>${esc(p)}</code><span class="small">${esc(d)}</span><span class="small muted">${esc(w)}</span></div>`).join('')}</div>`;
  }
  return `<div class="head"><div><h2>Database</h2><p class="muted">Live view of the ${esc(o.server.engine)} database behind this website — every book, copy, loan and payment is stored here</p></div></div>
    <div class="dbhead"><span><span class="dot"></span>${esc(o.server.engine)} ${esc(o.server.version)}</span><span>${ic('db')} ${esc(o.server.db)}</span><span>${ic('table')} ${nT} tables · ${rowsTotal.toLocaleString('en-IN')} rows</span><span>${ic('eye')} ${nV} views</span><span>${ic('bolt')} ${plural(o.triggers.length, 'trigger')}</span><span>${ic('arrow')} ${o.relations.length} foreign keys</span></div>
    <div class="subtabs scroll">${[['tables', 'Tables & data'], ['console', 'SQL console'], ['schema', 'Schema & relationships'], ['api', 'API endpoints']].map(([k, t]) => `<button class="${dbs.tab === k ? 'on' : ''}" data-a="dbtab" data-id="${k}">${t}</button>`).join('')}</div>${body}`;
};
function sqlResult() {
  const r = dbs.result;
  if (!r) return '<p class="muted small">Pick a sample above or write your own query, then run it.</p>';
  if (r.error) return `<div class="alertbox bad">${ic('alert')}<span class="mono">${esc(r.error)}</span></div>`;
  return `<p class="small muted">${plural(r.total, 'row')} in ${r.ms} ms${r.total > 500 ? ' (showing first 500)' : ''}</p>${dataGrid(r.columns, r.rows)}`;
}
async function runSql() {
  const ta = $('#sql'); if (ta) dbs.sql = ta.value;
  $('#sqlout').innerHTML = '<div class="spin"></div>';
  try { dbs.result = await api('/db/query', { method: 'POST', body: { sql: dbs.sql } }); } catch (e) { dbs.result = { error: e.message }; }
  $('#sqlout').innerHTML = sqlResult();
}
AFTER.database = () => {
  const ta = $('#sql');
  if (ta) ta.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); runSql(); } });
};

/* ================= STUDENT ================= */
V.home = async () => {
  const s = await api('/my/summary'), m = s.me;
  const alerts = [];
  s.open.forEach(l => {
    const n = daysFromToday(l.due_date);
    if (n < 0) alerts.push(['bad', 'alert', `<b>${esc(l.title)}</b> is ${plural(-n, 'day')} overdue — fine so far ${rs(l.fine)}. Please return it.`]);
    else if (n <= 2) alerts.push(['warn', 'clock', `<b>${esc(l.title)}</b> is due ${n ? 'in ' + plural(n, 'day') : 'today'}.`]);
  });
  s.ready.forEach(r => alerts.push(['ok', 'check', `<b>${esc(r.title)}</b>, which you reserved, is back. Open it in the catalogue to request it.`]));
  if (m.balance > s.settings.blockDuesAbove) alerts.push(['bad', 'fines', `Your dues are over ${rs(s.settings.blockDuesAbove)}, so you can't borrow until you pay.`]);
  const bars = Array.from({ length: 46 }, (_, i) => `<i style="width:${1 + ((m.usn.charCodeAt(i % m.usn.length) * (i + 3)) % 3)}px"></i>`).join('');
  return `<div class="homegrid"><div><h1>Hello, ${esc(m.full_name.split(' ')[0])}</h1><p class="muted" style="margin:8px 0 14px">${s.open.length ? `You have ${plural(s.open.length, 'book')} with you${s.pickups.length ? ` and ${plural(s.pickups.length, 'book')} waiting at the desk` : ''}.` : s.pickups.length ? `${plural(s.pickups.length, 'book')} waiting for you at the desk.` : 'No books with you right now — find something to read.'}</p>
    ${alerts.map(a => `<div class="alertbox ${a[0]}">${ic(a[1])}<span>${a[2]}</span></div>`).join('')}
    <div class="row" style="margin-top:16px"><button class="btn pri" data-a="go" data-id="books">${ic('search')} Browse the catalogue</button>${m.balance ? '<button class="btn acc" data-a="go" data-id="dues">Pay dues</button>' : ''}</div></div>
    <div class="lcard" aria-label="Digital library card"><div class="row" style="gap:10px"><span class="mk">${ic('books')}</span><b>Library Management System</b><span class="sp"></span><span class="chip-gold"></span></div>
    <div class="lname">${esc(m.full_name)}</div><div class="lrow"><span><small>USN</small>${esc(m.usn)}</span><span><small>Dept · Sem</small>${esc(m.department)} · ${m.semester}</span><span><small>Member since</small>${fmt(m.joined_on)}</span></div><div class="barcode" aria-hidden="true">${bars}</div></div></div>
    ${s.pickups.length ? `<div class="section-title"><h3>Ready to collect</h3><span class="muted small">show the code at the issue desk</span></div><div class="tickets">${s.pickups.map(p => `<div class="ticket"><div><b>${esc(p.title)}</b><br><span class="muted small">Collect by ${fmt(p.expires_on)}</span></div><span class="code">${esc(p.pickup_code)}</span></div>`).join('')}</div>` : ''}
    <div class="stats">${stat('mine', `${s.open.length + s.pickups.length}/${s.settings.maxBooks}`, 'Books with you', '#2446e8')}${stat('clock', s.open[0] ? fmtShort(s.open[0].due_date) : '—', 'Next due date', '#b8572a')}${stat('fines', rs(m.balance), 'Dues to pay', m.balance ? '#c42a1f' : '#127a4a', m.balance)}${stat('check', s.returned, 'Books read', '#0f8a74')}${stat('heart', s.wishlist, 'In wishlist', '#c23c52')}</div>
    ${s.open.length ? `<div class="panel"><h3>With you now</h3>${s.open.map(l => { const n = daysFromToday(l.due_date), span = Math.max(1, Math.round((new Date(dOnly(l.due_date)) - new Date(dOnly(l.issue_date))) / 864e5)), pct = Math.min(100, Math.max(0, (span - n) / span * 100)); return `<div class="duel"><span><b>${esc(l.title)}</b><br><span class="small muted">Due ${fmt(l.due_date)}</span></span>${dueTag(l.due_date)}<span class="meter"><i style="width:${pct}%;background:${n < 0 ? 'var(--bad)' : n <= 2 ? 'var(--acc)' : 'var(--ok)'}"></i></span></div>`; }).join('')}</div>` : ''}
    ${s.picks.length ? `<div class="section-title"><h3>Top rated and on the shelf</h3>${s.favourite ? `<span class="muted small">you read mostly ${esc(s.favourite)}</span>` : ''}</div><div class="shelfrow">${s.picks.map(bookCard).join('')}</div>` : ''}`;
};
V.mine = async () => {
  const [loans, resv, pk] = await Promise.all([api('/my/loans'), api('/reservations'), api('/pickups')]);
  const open = loans.filter(l => !l.return_date), past = loans.filter(l => l.return_date);
  return `<div class="head"><div><h2>My books</h2><p class="muted">${plural(open.length, 'book')} with you · ${plural(pk.ready.length, 'waiting to collect', 'waiting to collect')} · ${plural(past.length, 'book')} returned</p></div></div>
  ${pk.ready.length ? `<div class="section-title" style="margin-top:0"><h3>Ready to collect</h3></div><div class="tickets">${pk.ready.map(p => `<div class="ticket"><div><b>${esc(p.title)}</b><br><span class="muted small">Shelf ${esc(p.shelf_location)} · collect by ${fmt(p.expires_on)} · show this code at the desk</span><div style="margin-top:10px"><button class="btn sm" data-a="unpick" data-id="${p.request_id}">Cancel request</button></div></div><span class="code">${esc(p.pickup_code)}</span></div>`).join('')}</div>` : ''}
  <div class="section-title"><h3>Borrowed now</h3></div>
  ${open.length ? `<table class="stack"><thead><tr><th>Book</th><th>Issued</th><th>Due</th><th>Status</th><th class="num">Fine</th><th></th></tr></thead><tbody>${open.map(l => `<tr><td>${esc(l.title)}<br><span class="small muted mono">${esc(l.copy_id)}</span></td><td>${fmt(l.issue_date)}</td><td>${fmt(l.due_date)}</td><td>${statusTag(l)}</td><td class="num">${rs(l.fine)}</td><td><button class="btn sm" data-a="renew" data-id="${l.loan_id}" ${l.can_renew ? '' : 'disabled'} title="${l.can_renew ? 'Extend the due date' : 'Not renewable: already renewed, overdue, or reserved by someone else'}">Renew</button></td></tr>`).join('')}</tbody></table>` : empty('You have no books right now.')}
  ${resv.length ? `<div class="section-title"><h3>My reservations</h3></div>${resv.map(r => `<div class="panel row" style="margin-bottom:10px;padding:14px 18px"><span style="flex:1"><b>${esc(r.title)}</b><br><span class="small muted">Reserved ${fmt(r.reserved_on)}</span></span>${r.available_copies ? `<button class="btn sm pri" data-a="pickup" data-id="${esc(r.book_id)}">${ic('bag')} Request to collect</button>` : '<span class="tag">Waiting</span>'}<button class="btn sm" data-a="unresv" data-id="${r.reservation_id}">Cancel</button></div>`).join('')}` : ''}
  <div class="section-title"><h3>History</h3></div>${past.length ? `<table class="stack"><thead><tr><th>Book</th><th>Issued</th><th>Returned</th><th>Status</th><th class="num">Fine</th><th></th></tr></thead><tbody>${past.map(l => `<tr><td>${esc(l.title)}</td><td>${fmt(l.issue_date)}</td><td>${fmt(l.return_date)}</td><td>${statusTag(l)}</td><td class="num">${rs(l.fine)}</td><td><button class="btn sm" data-a="book" data-id="${esc(l.book_id)}">${ic('star')} Rate</button></td></tr>`).join('')}</tbody></table>` : empty('No returned books yet.')}`;
};
V.wishlist = async () => {
  const rows = await api('/my/wishlist');
  return `<div class="head"><div><h2>Wishlist</h2><p class="muted">${plural(rows.length, 'saved book')} · ${rows.filter(b => b.available_copies).length} on the shelf now</p></div></div>
  ${rows.length ? `<div class="grid">${rows.map(b => bookCard({ ...b, in_wishlist: 1 })).join('')}</div>` : empty('Tap the heart on any book to save it here.')}`;
};
V.dues = async () => {
  await ensureMeta();
  const [d, pays] = await Promise.all([api('/my/dues'), api('/payments')]);
  return `<div class="head"><div><h2>Dues &amp; payment</h2></div></div><div class="cols"><div class="panel"><span class="muted small">Amount due</span><div class="big" style="color:${d.balance ? 'var(--bad)' : 'var(--ok)'};margin:6px 0">${rs(d.balance)}</div>
    <p class="small muted">${d.balance ? `Fines on books still with you grow by ${rs(settings.finePerDay)} a day until returned.` : 'You are all clear.'}</p>${d.balance ? `<button class="btn acc" data-a="pay" data-id="${d.balance}">${ic('fines')} Pay now</button>` : ''}</div>
    <div class="panel"><h3>How it adds up</h3>${d.items.length ? d.items.map(i => `<div class="row small" style="padding:8px 0;border-bottom:1px solid var(--line)"><span style="flex:1">${esc(i.title)}<br><span class="muted">${plural(i.days_late, 'day')} late${i.status !== 'returned' ? ' (still out)' : ''}</span></span><b>${rs(i.fine)}</b></div>`).join('') + `<div class="row small" style="padding:8px 0"><span style="flex:1">Paid so far</span><b>−${rs(d.total_paid)}</b></div>` : '<p class="muted">No fines.</p>'}</div></div>
  <div class="sec"><h3>Receipts</h3></div>${pays.length ? `<table class="stack"><thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Reference</th><th class="num">Amount</th></tr></thead><tbody>${pays.map(p => `<tr><td class="mono">PY-${String(p.payment_id).padStart(4, '0')}</td><td>${fmtTime(p.paid_on)}</td><td>${esc(p.method)}</td><td class="mono small">${esc(p.reference)}</td><td class="num">${rs(p.amount)}</td></tr>`).join('')}</tbody></table>` : empty('No payments yet.')}`;
};
V.profile = async () => {
  const s = await api('/students/' + encodeURIComponent(me.id));
  const returned = s.loans.filter(l => l.return_date), onTime = returned.filter(l => !l.days_late).length;
  return `<div class="head"><div><h2>Profile</h2></div></div><div class="cols"><div class="panel"><div class="row" style="gap:14px"><span class="av" style="width:52px;height:52px;font-size:17px">${initials(s.full_name)}</span><h3>${esc(s.full_name)}</h3></div>
    <dl class="info"><dt>USN</dt><dd class="mono">${esc(s.usn)}</dd><dt>Department</dt><dd>${esc(s.department)}</dd><dt>Semester</dt><dd>${s.semester}</dd><dt>Email</dt><dd>${esc(s.email)}</dd><dt>Phone</dt><dd>${esc(s.phone)}</dd><dt>Member since</dt><dd>${fmt(s.joined_on)}</dd></dl>
    <div class="kpis" style="margin:0"><div class="kpi"><b>${s.loans.length}</b><span>Books borrowed</span></div><div class="kpi"><b>${returned.length ? Math.round(onTime / returned.length * 100) : 100}%</b><span>Returned on time</span></div><div class="kpi"><b>${s.reviews}</b><span>Reviews written</span></div></div></div>
    <div class="panel"><h3>Change password</h3><form data-f="pw" style="margin-top:12px"><label>Current password<input type="password" name="current" required autocomplete="current-password"></label><label>New password<input type="password" name="next" minlength="6" required autocomplete="new-password"></label><button class="btn pri">Update password</button></form></div></div>`;
};

/* ================= actions ================= */
const A = {
  role: id => { role = id; render(); },
  authmode: id => { authMode = id; if (id === 'register') role = 'student'; render(); },
  logout: () => signOut(),
  go: id => { view = id; closeModal(); render(); scrollTo(0, 0); },
  bell: () => bellPanel(),
  close: (id, t, e) => { if (t.classList.contains('back') && e.target !== t) return; closeModal(); },
  cat: id => { cat.category = id; cat.page = 1; document.querySelectorAll('.chips .chip').forEach(c => c.classList.toggle('on', c.dataset.id === id)); reloadResults(); },
  bpage: id => { cat.page = Number(id); reloadResults().then(() => $('#results').scrollIntoView({ behavior: 'smooth' })); },
  dpage: id => { desk.page = Number(id); loadView(); },
  lpage: id => { lr.page = Number(id); loadView(); },
  lf: id => { lr.status = id; lr.page = 1; loadView(); },
  book: id => bookModal(id),
  editbook: id => editBook(id),
  stu: id => studentModal(id),
  delbook: id => modal(`<h2>Withdraw this book?</h2><p>It will disappear from the catalogue and its copies will be marked withdrawn. Past loan records stay in the database.</p><div class="row end"><button class="btn" data-a="close">Keep it</button><button class="btn pri" data-a="delok" data-id="${esc(id)}">Withdraw</button></div>`),
  delok: async id => { await api('/books/' + encodeURIComponent(id), { method: 'DELETE' }); closeModal(); categories = null; toast('Book withdrawn'); loadView(); },
  ret: async id => {
    const r = await api(`/loans/${id}/return`, { method: 'POST' });
    closeModal(); toast(`Returned${r.fine ? ` · fine ${rs(r.fine)}` : ''}${r.hold_for ? ` · keep it for ${r.hold_for} (reserved)` : ''}`); loadView();
  },
  remind: async id => { await api(`/loans/${id}/remind`, { method: 'POST' }); toast('Reminder sent — the student will see it in their notifications'); },
  renew: async id => { const r = await api(`/loans/${id}/renew`, { method: 'POST' }); toast('Renewed — now due ' + fmt(r.due_date)); loadView(); },
  pickup: async id => {
    const r = await api('/pickups', { method: 'POST', body: { book_id: id } });
    modal(`<div style="text-align:center"><div class="tick">${ic('bag')}</div><h2>Your book is on hold</h2><p class="muted" style="margin:8px 0 0">${esc(r.title)}</p>
      <div class="code big">${esc(r.pickup_code)}</div><p>Show this code at the issue desk by <b>${fmt(r.expires_on)}</b>.<br><span class="muted small">Copy ${esc(r.copy_id)} has been set aside for you. Your 14-day loan starts when you collect it.</span></p>
      <div class="row" style="justify-content:center;margin-top:16px"><button class="btn" data-a="go" data-id="mine">See my books</button><button class="btn pri" data-a="close">Done</button></div></div>`);
    loadView();
  },
  unpick: async id => { await api('/pickups/' + id, { method: 'DELETE' }); closeModal(); toast('Collection request cancelled — the copy is back on the shelf'); loadView(); },
  wish: async (id, t) => {
    const on = t.dataset.on === '1';
    await api(on ? '/wishlist/' + encodeURIComponent(id) : '/wishlist', { method: on ? 'DELETE' : 'POST', body: on ? undefined : { book_id: id } });
    t.dataset.on = on ? '0' : '1'; t.classList.toggle('on', !on); t.title = on ? 'Save to wishlist' : 'Remove from wishlist';
    toast(on ? 'Removed from your wishlist' : 'Saved to your wishlist'); refreshBadges();
    if (view === 'wishlist' || view === 'books') { if (view === 'books') reloadResults(); else loadView(); }
  },
  pickstar: (id, t) => { const f = t.closest('form'); f.rating.value = id; f.querySelectorAll('.starpick button').forEach(b => b.classList.toggle('on', Number(b.dataset.id) <= Number(id))); },
  resv: async id => { const r = await api('/reservations', { method: 'POST', body: { book_id: id } }); closeModal(); toast(`Reserved — you are number ${r.position} in the queue`); loadView(); },
  unresv: async id => { await api('/reservations/' + id, { method: 'DELETE' }); closeModal(); toast('Reservation cancelled'); loadView(); },
  issuer: async (id, t) => { await api('/loans/issue', { method: 'POST', body: { usn: t.dataset.usn, book_id: id } }); toast('Issued'); loadView(); },
  export: id => exportCsv(id),
  copycsv: async () => { const ta = $('#csvtext'); try { await navigator.clipboard.writeText(ta.value); toast('Copied — paste it into Excel or Google Sheets'); } catch (e) { ta.select(); toast('Select all and copy (Ctrl/⌘ + C)', true); } },
  addstu: () => modal(`<h2>Add a student</h2><form data-f="addstu" style="margin-top:16px"><div class="g2"><label>USN<input name="usn" required placeholder="1BY23CS050"></label><label>Full name<input name="full_name" required></label>
    <label>Department<select name="department">${opt(['CSE', 'ISE', 'AIML', 'ECE', 'EEE', 'MECH', 'CIVIL'].map(x => [x, x]))}</select></label><label>Semester<select name="semester">${opt([1, 2, 3, 4, 5, 6, 7, 8].map(x => [x, x]), 1)}</select></label>
    <label>Email<input name="email" type="email" required></label><label>Phone<input name="phone" inputmode="numeric" required placeholder="10 digits"></label></div>
    <p class="small muted">The starting password is <code>student123</code>; the student can change it under Profile.</p><div class="row end"><button class="btn pri">Add student</button></div></form>`),
  cash: (id, t) => modal(`<h2>Record a payment</h2><p class="muted">${esc(t.dataset.name)} owes <b>${rs(t.dataset.amt)}</b>.</p><form data-f="cash"><input type="hidden" name="usn" value="${esc(id)}"><label>Amount (₹)<input name="amount" type="number" min="1" max="${esc(t.dataset.amt)}" step="0.01" value="${esc(t.dataset.amt)}" required></label>
    <label>Method<select name="method">${opt([['Cash', 'Cash at desk'], ['UPI', 'UPI (scanned at desk)'], ['Waiver', 'Waive the fine']])}</select></label><div class="row end"><button class="btn acc">Save payment</button></div></form>`),
  pay: id => modal(`<h2>Pay library dues</h2><form data-f="pay" style="margin-top:14px"><label>Amount (₹)<input name="amount" type="number" min="1" max="${esc(id)}" step="0.01" value="${esc(id)}" required></label>
    <div class="radio">${[['UPI', 'UPI — Google Pay, PhonePe, Paytm'], ['Card', 'Debit or credit card'], ['Net banking', 'Net banking']].map((m, i) => `<label><input type="radio" name="method" value="${m[0]}" ${i ? '' : 'checked'}> ${m[1]}</label>`).join('')}</div>
    <p class="small muted">Demo gateway: no real money moves. The payment is recorded in the database; plug in Razorpay test mode for real payments.</p><button class="btn acc" style="width:100%">Pay now</button></form>`),
  dbtab: id => { dbs.tab = id; dbs.page = 1; loadView(); },
  dbt: id => { dbs.table = id; dbs.page = 1; loadView(); },
  dbpage: id => { dbs.page = Number(id); loadView(); },
  sample: id => { dbs.sql = SAMPLES()[id][1]; $('#sql').value = dbs.sql; runSql(); },
  runsql: () => runSql(),
  resetdb: () => modal(`<h2>Reset the sample data?</h2><p>The preview database goes back to the original 500 books, students and loans. Changes you made here will be lost.</p><div class="row end"><button class="btn" data-a="close">Cancel</button><button class="btn pri" data-a="resetok">Reset</button></div>`),
  resetok: async () => { await window.LMS_RESET(); closeModal(); toast('Sample data restored'); loadView(); },
};
const F = {
  register: async f => {
    const err = $('#lerr');
    const show = m => { err.innerHTML = `<div class="alertbox bad">${ic('alert')}<span>${esc(m)}</span></div>`; };
    if (!f.usn || !f.full_name || !f.email || !f.phone || !f.password) return show('Please fill in every field.');
    if (f.password !== f.confirm) return show("The two passwords don't match.");
    try {
      const r = await api('/auth/register', { method: 'POST', body: f });
      token = r.token; me = r.user; view = 'home'; authMode = 'login'; settings = null; categories = null;
      try { localStorage.setItem('lms-token', token); localStorage.setItem('lms-user', JSON.stringify(me)); } catch (e) { /* ignore */ }
      await ensureMeta().catch(() => {});
      render(); toast(`Welcome, ${me.name.split(' ')[0]}! Your library account is ready.`);
    } catch (e) { show(e.message); }
  },
  login: async f => {
    const err = $('#lerr');
    if (!f.id || !f.password) { err.innerHTML = `<div class="alertbox bad">${ic('alert')}<span>Enter your ID and password.</span></div>`; return; }
    try {
      const r = await api('/auth/login', { method: 'POST', body: { role, id: f.id, password: f.password } });
      token = r.token; me = r.user; view = ''; settings = null; categories = null; studentCache = null;
      try { localStorage.setItem('lms-token', token); localStorage.setItem('lms-user', JSON.stringify(me)); } catch (e) { /* ignore */ }
      await ensureMeta().catch(() => {});
      render();
    } catch (e) { err.innerHTML = `<div class="alertbox bad">${ic('alert')}<span>${esc(e.message)}</span></div>`; }
  },
  issue: async f => {
    const r = await api('/loans/issue', { method: 'POST', body: { usn: f.usn.trim(), book_id: f.book_id.trim() } });
    closeModal(); toast(`Issued “${r.title}” to ${r.student_name} — due ${fmt(r.due_date)}`); loadView();
  },
  handover: async f => {
    const r = await api(`/pickups/${f.id}/handover`, { method: 'POST', body: { code: f.code } });
    toast(`Handed over “${r.title}” to ${r.student_name} — due ${fmt(r.due_date)}`); loadView();
  },
  review: async f => {
    if (!Number(f.rating)) throw new Error('Tap the stars to choose a rating.');
    await api(`/books/${encodeURIComponent(f.book_id)}/reviews`, { method: 'POST', body: { rating: f.rating, comment: f.comment } });
    toast('Thanks — your review is saved'); bookModal(f.book_id);
  },
  savebook: async f => {
    const id = f.id; delete f.id;
    if (id) await api('/books/' + encodeURIComponent(id), { method: 'PUT', body: f });
    else { const r = await api('/books', { method: 'POST', body: f }); toast('Added as ' + r.book_id); }
    closeModal(); categories = null; if (id) toast('Saved'); loadView();
  },
  addstu: async f => { await api('/students', { method: 'POST', body: f }); closeModal(); studentCache = null; toast('Student added'); loadView(); },
  cash: async f => { await api('/payments/record', { method: 'POST', body: f }); closeModal(); toast('Payment recorded'); loadView(); },
  pay: async f => {
    $('.box').innerHTML = '<h2 style="text-align:center">Processing payment…</h2><div class="spin"></div><p class="muted" style="text-align:center">Contacting the payment gateway (demo)</p>';
    try {
      const [p] = await Promise.all([api('/payments/pay', { method: 'POST', body: f }), new Promise(r => setTimeout(r, 1200))]);
      modal(`<div style="text-align:center"><div class="tick">${ic('check')}</div><h2>Payment successful</h2><dl class="info" style="text-align:left"><dt>Receipt</dt><dd class="mono">PY-${String(p.payment_id).padStart(4, '0')}</dd><dt>Amount</dt><dd>${rs(p.amount)}</dd><dt>Method</dt><dd>${esc(p.method)}</dd><dt>Reference</dt><dd class="mono">${esc(p.reference)}</dd><dt>Still due</dt><dd>${rs(p.balance)}</dd></dl><button class="btn pri" data-a="close">Done</button></div>`);
      loadView();
    } catch (e) { closeModal(); throw e; }
  },
  pw: async (f, form) => { await api('/auth/change-password', { method: 'POST', body: f }); form.reset(); toast('Password updated'); },
};

/* ---------------- events ---------------- */
const run = p => Promise.resolve(p).catch(e => toast(e.message, true));
document.addEventListener('click', e => {
  const t = e.target.closest('[data-a]');
  if (!t || t.disabled) { if (!e.target.closest('.bellwrap') && $('#npanel')) $('#npanel').innerHTML = ''; return; }
  if (t.dataset.a !== 'bell' && $('#npanel')) $('#npanel').innerHTML = '';
  const fn = A[t.dataset.a];
  if (fn) run(fn(t.dataset.id, t, e));
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); if ($('#npanel')) $('#npanel').innerHTML = ''; }
  if (e.key === 'Enter' && e.target.matches('tr.click')) e.target.click();
});
document.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target, fn = F[f.dataset.f];
  if (!fn) return;
  const btn = f.querySelector('button:not([type=button])');
  if (btn) btn.disabled = true;
  run(fn(Object.fromEntries(new FormData(f)), f)).finally(() => { if (btn && btn.isConnected) btn.disabled = false; });
});
const keepFocus = id => () => { const i = $('#' + id); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } };
const searchCatalogue = debounce(() => { cat.page = 1; reloadResults(); }, 250);
const searchLoans = debounce(() => { lr.page = 1; loadView().then(keepFocus('lq')); }, 350);
const searchDesk = debounce(() => { desk.page = 1; loadView().then(keepFocus('deskq')); }, 350);
const searchStudents = debounce(() => loadView().then(keepFocus('sq')), 300);
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'q') { cat.q = e.target.value; searchCatalogue(); }
  if (id === 'lq') { lr.q = e.target.value; searchLoans(); }
  if (id === 'deskq') { desk.q = e.target.value; searchDesk(); }
  if (id === 'sq') { sq.q = e.target.value; searchStudents(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'sort') { cat.sort = e.target.value; cat.page = 1; reloadResults(); }
  if (e.target.id === 'avail') { cat.available = e.target.checked; cat.page = 1; reloadResults(); }
});

/* ---------------- start ---------------- */
window.LMS_START = async () => {
  if (token && me) { try { await api('/auth/me'); await ensureMeta(); } catch (e) { token = null; me = null; } }
  render();
};
if (!window.LMS_PREVIEW) window.LMS_START();
})();
