/* The Jesus Barn — community app
   Vanilla JS, talks to Supabase over plain REST (no SDK, no build step). */
(() => {
'use strict';

const CFG = window.BARN_CONFIG || {};
const BASE = String(CFG.SUPABASE_URL || '').replace(/\/$/, '');
const KEY = CFG.SUPABASE_PUBLISHABLE_KEY || CFG.SUPABASE_ANON_KEY || ''; // sb_publishable_… (or a legacy anon key)
const TZ = CFG.TIMEZONE || 'America/Chicago';
const root = document.getElementById('root');

const TEAMS = ['Construction & Maintenance', 'Worship', 'Hospitality & Coffee', 'Garden & Outdoor',
  'Kids Department', 'Safety & Traffic', 'Prayer & Ministry', 'Cleaning & Facilities',
  'Events & Connection', 'Media & Creative', 'Donations & Supply', 'Administration & Scheduling'];
const CATEGORIES = ['Coffee & Connection', 'Faith & Encouragement', 'Play & Belonging', 'Service & Community'];
const KIND_LABEL = { encouragement: 'Encouragement', prayer: 'Prayer request', praise: 'Praise', story: 'Story' };

/* ---------- small helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s, el = document) => el.querySelector(s);
const enc = encodeURIComponent;
const NATIVE = window.BarnNative?.isNative ? window.BarnNative : null; // iOS/Android app (www/native.js)
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};
const fmt = (d, o) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...o }).format(new Date(d));
const mon = d => fmt(d, { month: 'short' }).toUpperCase();
const dayNum = d => fmt(d, { day: 'numeric' });
const timeOf = d => fmt(d, { hour: 'numeric', minute: '2-digit' });
const when = d => `${fmt(d, { weekday: 'short', month: 'short', day: 'numeric' })} · ${timeOf(d)}`;
const nightLabel = n => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(n + 'T12:00:00Z'));
function ago(d) {
  const s = Math.max(1, (Date.now() - new Date(d)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 172800) return 'yesterday';
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return fmt(d, { month: 'short', day: 'numeric' });
}
const isoNow = () => new Date().toISOString();
const isoAgo = h => new Date(Date.now() - h * 3600e3).toISOString();
// datetime-local <-> ISO (device time; the Barn's admins are in Oklahoma)
const toLocalInput = iso => { const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16); };
const fromLocalInput = v => new Date(v).toISOString();
const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;

const I = {
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  events: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  care: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  wall: '<path d="M4 5h16v11H9l-5 4z"/>',
  serve: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5a3 3 0 0 1 0 6M18 14c2 .6 3 2.8 3 6"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};
const icon = (n, s = 20, w = 1.8) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;

/* ---------- toast + sheet ---------- */
let toastTimer;
function toast(msg, err = false) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), err ? 5000 : 3200);
}
function openSheet(html, label = 'Details') {
  closeSheet();
  const s = document.createElement('div');
  s.className = 'scrim';
  s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="grab"></div>${html}</div>`;
  s.addEventListener('click', e => { if (e.target === s) closeSheet(); });
  document.body.appendChild(s);
  document.body.style.overflow = 'hidden';
  return s;
}
function closeSheet() {
  document.querySelector('.scrim')?.remove();
  document.body.style.overflow = '';
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

/* ---------- auth (Supabase email code) ---------- */
let session = store.get('barn.session');
let me = null;
let blocked = new Set();

async function authReq(path, body) {
  const r = await fetch(`${BASE}/auth/v1/${path}`, {
    method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(friendly(j.msg || j.error_description || j.message || `Sign-in failed (${r.status})`));
  return j;
}
function saveSession(j) {
  session = {
    access_token: j.access_token, refresh_token: j.refresh_token, user: j.user,
    expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600)
  };
  store.set('barn.session', session);
}
function signOutLocal() {
  session = null; me = null; blocked = new Set();
  store.del('barn.session');
  if (NATIVE) NATIVE.push.sync({ review: false }).catch(() => {}); // admin alerts stay with the admin
}
let refreshing = null;
function refreshSession() {
  if (!refreshing) {
    refreshing = authReq('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
      .then(saveSession)
      .catch(() => { signOutLocal(); render(); throw new Error('Please sign in again.'); })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}
async function fresh() {
  if (session && session.expires_at - 60 < Date.now() / 1000) await refreshSession();
}

/* ---------- Google / Apple sign-in (OAuth + PKCE) ----------
   The button sends people to Supabase → Google/Apple → back here with ?code=…, which we trade
   (with the secret "verifier" kept on this device) for a normal session. Only providers that are
   switched on in Supabase show a button, so enabling one there is all it takes. */
const PROVIDERS = { google: 'Google', apple: 'Apple' };
let enabledProviders = null; // null = not checked yet
async function loadProviders() {
  if (enabledProviders) return enabledProviders;
  try {
    const r = await fetch(`${BASE}/auth/v1/settings`, { headers: { apikey: KEY } });
    const j = await r.json();
    enabledProviders = Object.keys(PROVIDERS).filter(p => j?.external?.[p]);
  } catch { enabledProviders = []; }
  return enabledProviders;
}
// Calls to Supabase Auth as the signed-in member (used for linked sign-in methods)
async function authMe(path, { method = 'GET' } = {}) {
  await fresh();
  const r = await fetch(`${BASE}/auth/v1/${path}`, { method, headers: { apikey: KEY, Authorization: `Bearer ${session.access_token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(friendly(j.msg || j.error_description || j.message || `Something went wrong (${r.status})`));
  return j;
}
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function startOAuth(provider, { link = false } = {}) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const back = NATIVE ? NATIVE.authRedirect : location.origin + location.pathname;
  const q = `provider=${provider}&redirect_to=${encodeURIComponent(back)}&code_challenge=${challenge}&code_challenge_method=s256`;
  if (link) {
    // Linking: Supabase hands back the provider's address for the signed-in member
    const j = await authMe(`user/identities/authorize?${q}&skip_http_redirect=true`);
    if (!j.url) throw new Error('Could not start linking. Please try again.');
    store.set('barn.pkce', { verifier, provider, link: true, at: Date.now() });
    go(j.url);
    return;
  }
  store.set('barn.pkce', { verifier, provider, at: Date.now() });
  go(`${BASE}/auth/v1/authorize?${q}`);
}
// The apps open Google/Apple in the phone's own browser sheet (Google blocks sign-in inside apps' web views)
function go(url) { if (NATIVE) NATIVE.openUrl(url); else location.href = url; }
// Runs once at startup: finishes a Google/Apple sign-in, or reports why it failed.
async function finishOAuth(from = location.href) {
  const u = new URL(from);
  const q = u.searchParams;
  const h = new URLSearchParams(u.hash.replace(/^#\/?/, '').includes('error') ? u.hash.slice(1) : '');
  const code = q.get('code');
  const err = q.get('error_description') || q.get('error') || h.get('error_description') || h.get('error');
  if (!code && !err) return;
  if (!NATIVE || from === location.href) history.replaceState(null, '', location.pathname + '#/home'); // tidy the address bar
  const pk = store.get('barn.pkce'); store.del('barn.pkce');
  if (err) { setTimeout(() => toast(friendly(err.replace(/\+/g, ' ')), true), 50); return; }
  if (!pk?.verifier) { setTimeout(() => toast('That sign-in link expired. Please try again.', true), 50); return; }
  try {
    const j = await authReq('token?grant_type=pkce', { auth_code: code, code_verifier: pk.verifier });
    saveSession(j); me = null;
    if (pk.link) setTimeout(() => toast(`${PROVIDERS[pk.provider] || 'That account'} is now linked. You can sign in with it anytime.`), 50);
  } catch (e) { setTimeout(() => toast(e.message, true), 50); }
}
const PROVIDER_ICON = {
  google: '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>',
  apple: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M16.37 12.73c-.03-2.6 2.12-3.85 2.22-3.91-1.21-1.77-3.09-2.01-3.76-2.04-1.6-.16-3.12.94-3.93.94-.81 0-2.06-.92-3.39-.89-1.74.03-3.35 1.01-4.25 2.57-1.81 3.14-.46 7.79 1.3 10.34.86 1.25 1.89 2.65 3.24 2.6 1.3-.05 1.79-.84 3.36-.84 1.57 0 2.01.84 3.38.81 1.4-.02 2.29-1.27 3.14-2.53.99-1.45 1.4-2.86 1.42-2.93-.03-.01-2.72-1.04-2.75-4.12zM13.8 5.09c.72-.87 1.2-2.07 1.07-3.27-1.03.04-2.28.69-3.02 1.55-.66.77-1.24 2-1.09 3.17 1.15.09 2.32-.58 3.04-1.45z"/></svg>'
};

/* ---------- REST ---------- */
function friendly(m) {
  m = String(m || '');
  if (/duplicate key|already exists/i.test(m)) return "You're already on the list.";
  if (/row-level security|permission denied|Not allowed/i.test(m)) return "Sorry, you can't do that.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'No connection. Check your internet and try again.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Please wait a minute and try again.';
  if (/token.*(expired|invalid)|otp/i.test(m)) return 'That code didn’t work. Check it or send a new one.';
  if (/already (linked|exists)|identity_already_exists/i.test(m)) return 'That account is already used by a different Barn account. Sign in with it, delete that account from Profile, then link it here.';
  if (/manual linking/i.test(m)) return 'Linking isn’t switched on yet. Ask an admin to enable it.';
  if (/single identity|last identity|at least one/i.test(m)) return 'You need at least one way to sign in, so this one can’t be removed.';
  return m.replace(/^.*?ERROR:\s*/, '');
}
async function api(path, { method = 'GET', body, prefer, retry = true } = {}) {
  await fresh();
  // The project key goes on apikey only. Publishable keys aren't JWTs, so Supabase rejects them in
  // Authorization; that header carries the signed-in member's own token, or is left off for visitors.
  const headers = { apikey: KEY };
  if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  let r;
  try {
    r = await fetch(`${BASE}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) { throw new Error(friendly(e.message)); }
  if (r.status === 401 && session && retry) { await refreshSession(); return api(path, { method, body, prefer, retry: false }); }
  const text = await r.text();
  let j = null; try { j = text ? JSON.parse(text) : null; } catch {}
  if (!r.ok) throw new Error(friendly(j?.message || `Something went wrong (${r.status})`));
  return j;
}
const rpc = (fn, args = {}) => api(`rpc/${fn}`, { method: 'POST', body: args });
const insert = (table, row) => api(table, { method: 'POST', body: row, prefer: 'return=minimal' });
const upsert = (table, row) => api(table, { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=minimal' });
const patch = (path, row) => api(path, { method: 'PATCH', body: row, prefer: 'return=minimal' });
const del = path => api(path, { method: 'DELETE', prefer: 'return=minimal' });

const displayName = p => `${p.first_name}${p.last_initial ? ' ' + p.last_initial.replace(/\.$/, '') + '.' : ''}`;

/* ---------- routing + frame ---------- */
const TABS = [['home', 'Home'], ['events', 'Events'], ['care', 'Care'], ['wall', 'Wall'], ['serve', 'Serve']];
const ui = { events: 'upcoming', care: 'current', wall: 'all', admin: 'wall', kind: 'encouragement' };
const cache = {};
let renderSeq = 0;

function currentRoute() {
  const r = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'home';
  if (r === 'admin' && !me?.is_admin) return 'home';
  return VIEWS[r] ? r : 'home';
}
function navHTML(route) {
  return `<nav class="tabbar" aria-label="Main"><div class="in">${TABS.map(([k, label]) =>
    `<a href="#/${k}" class="${route === k ? 'on' : ''}" ${route === k ? 'aria-current="page"' : ''}>${icon(k, 24)}${label}<span class="dot"></span></a>`).join('')}</div></nav>`;
}
function frame(route, inner, banner = '') {
  root.innerHTML = `${banner}<main class="view${banner ? ' with-banner' : ''}" id="view">${inner}</main>${navHTML(route)}`;
}
const spinner = '<div class="loading"><div class="spin" role="img" aria-label="Loading"></div></div>';

async function render({ keepScroll = false } = {}) {
  const seq = ++renderSeq;
  const y = window.scrollY;
  if (!BASE || BASE.includes('YOUR-PROJECT') || !KEY || KEY.startsWith('YOUR')) return renderSetup();
  if (!session) return renderAuth();
  try {
    if (!me) await loadMe();
  } catch (e) {
    if (!session) return renderAuth();
    root.innerHTML = `<div class="auth"><h1>Can't connect</h1><p class="muted">${esc(e.message)}</p><button class="btn" data-act="reload">Try again</button></div>`;
    return;
  }
  if (!me.first_name) return renderOnboard();
  const route = currentRoute();
  if (!keepScroll) frame(route, spinner);
  try {
    const out = await VIEWS[route]();
    if (seq !== renderSeq) return;
    const [inner, banner] = Array.isArray(out) ? out : [out, ''];
    frame(route, inner, banner);
    window.scrollTo(0, keepScroll ? y : 0);
  } catch (e) {
    if (seq !== renderSeq) return;
    frame(route, `<div class="empty">${esc(e.message)}<br><br><button class="btn ghost sm" data-act="reload">Try again</button></div>`);
  }
}
const refresh = () => render({ keepScroll: true });

async function loadMe() {
  const rows = await api(`profiles?id=eq.${session.user.id}&select=*`);
  me = rows[0];
  if (!me) throw new Error('Your profile is still being set up. Pull to refresh in a moment.');
  const b = await api(`blocks?blocker_id=eq.${me.id}&select=blocked_id`);
  blocked = new Set(b.map(x => x.blocked_id));
  pushSync();
}

/* ---------- setup / sign in / onboarding ---------- */
function renderSetup() {
  root.innerHTML = `<div class="auth"><img class="logo" src="img/logo.png" alt="The Jesus Barn Community">
  <div class="card"><h2>Almost ready</h2><p class="muted">Add your Supabase project URL and anon key to <b>config.js</b>, then reload.</p></div></div>`;
}
let authStep = { email: '', sent: false };
function renderAuth() {
  const s = authStep;
  if (enabledProviders === null) loadProviders().then(list => { if (list.length && !session && !authStep.sent) renderAuth(); });
  root.innerHTML = `<div class="auth">
    <img class="logo" src="img/logo.png" alt="The Jesus Barn Community">
    <div class="page-head" style="text-align:center">
      <div class="eyebrow">Piedmont, Oklahoma</div>
      <h1>One Body. One Table. <span class="underline">All Welcome.</span></h1>
    </div>
    ${s.password ? `
    <form class="stack" data-form="password" novalidate>
      <p class="muted" style="text-align:center">Reviewer sign-in for <b style="color:#fff">${esc(s.email)}</b>.</p>
      <label class="f">Password<input class="input" type="password" name="password" autocomplete="current-password" required></label>
      <button class="btn block" type="submit">Sign in</button>
      <button type="button" class="link" data-act="auth-back">Different email</button>
    </form>` : s.sent ? `
    <form class="stack" data-form="verify" novalidate>
      <p class="muted" style="text-align:center">We emailed a code to <b style="color:#fff">${esc(s.email)}</b>. Enter it below.</p>
      <label class="f"><span class="sr">Code</span>
        <input class="input code-input" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="10" required placeholder="••••••"></label>
      <button class="btn block" type="submit">Sign in</button>
      <div class="between"><button type="button" class="link" data-act="auth-back">Different email</button><button type="button" class="link" data-act="auth-resend">Send a new code</button></div>
    </form>` : `
    ${(enabledProviders || []).length ? `<div class="stack oauth">${enabledProviders.map(p =>
      `<button type="button" class="btn block oauth-btn oauth-${p}" data-act="oauth" data-provider="${p}">${PROVIDER_ICON[p]}Continue with ${PROVIDERS[p]}</button>`).join('')}
      <div class="or"><span>or use your email</span></div></div>` : ''}
    <form class="stack" data-form="send-code" novalidate>
      <label class="f">Your email
        <input class="input" type="email" name="email" autocomplete="email" inputmode="email" required value="${esc(s.email)}" placeholder="you@example.com"></label>
      <button class="btn block" type="submit">Email me a code</button>
      <p class="hint" style="text-align:center">No password needed. We'll send a code each time you sign in on a new device.</p>
    </form>`}
    <footer class="auth-foot">
      <p>The Jesus Barn app: gatherings, prayer, needs and serving for our community in Piedmont, Oklahoma.</p>
      <p><a href="${esc(CFG.PRIVACY_URL || 'https://thejesusbarn.org/privacy-policy.html')}" target="_blank" rel="noopener">Privacy Policy</a> · <a href="${esc(CFG.WEBSITE || 'https://thejesusbarn.org')}" target="_blank" rel="noopener">thejesusbarn.org</a></p>
    </footer>
  </div>`;
}
function renderOnboard() {
  root.innerHTML = `<div class="auth">
    <img class="logo" src="img/logo.png" alt="The Jesus Barn Community">
    <div class="page-head"><div class="eyebrow">Welcome</div><h1>We're glad you're here.</h1>
    <p class="muted">Tell us what to call you. Only your first name and last initial show on posts.</p></div>
    <form class="stack" data-form="onboard" novalidate>
      <label class="f">First name<input class="input" name="first_name" autocomplete="given-name" maxlength="40" required value="${esc(me.first_name)}"></label>
      <label class="f">Last initial<input class="input" name="last_initial" maxlength="1" autocomplete="off" value="${esc(me.last_initial)}"></label>
      <label class="f">Town (optional)<input class="input" name="town" maxlength="40" autocomplete="address-level2" placeholder="Piedmont" value="${esc(me.town)}"></label>
      <button class="btn block" type="submit">Continue</button>
    </form></div>`;
}

/* ---------- shared pieces ---------- */
function topbar() {
  const initial = esc((me.first_name || '?')[0].toUpperCase());
  return `<div class="topbar"><img src="img/logo.png" alt="The Jesus Barn Community">
    <div class="row">${me.is_admin ? `<a class="admin-pill" href="#/admin" style="display:inline-flex;align-items:center;text-decoration:none">ADMIN</a>` : ''}
    <button class="avatar" data-act="profile" aria-label="Your profile">${initial}</button></div></div>`;
}
function bannerHTML(a) {
  if (!a) return '';
  const inner = `<span><b>${esc(a.text)}</b>${a.link_label ? ` ${esc(a.link_label)}` : ''}</span>${a.link_target ? icon('chev', 18, 2) : ''}`;
  if (!a.link_target) return `<div class="banner" role="note">${inner}</div>`;
  const ext = /^https?:/i.test(a.link_target);
  const href = ext || a.link_target.startsWith('#/') ? a.link_target : '#/' + a.link_target.replace(/^#?\/?/, '');
  return `<a class="banner" href="${esc(href)}" ${ext ? 'target="_blank" rel="noopener"' : ''}>${inner}</a>`;
}
function tile(d, on) { return `<div class="tile${on ? ' on' : ''}" aria-hidden="true"><div class="m">${mon(d)}</div><div class="d">${dayNum(d)}</div></div>`; }
function heads(ev) { return (ev.rsvps || []).reduce((n, r) => n + 1 + (r.guests || 0), 0); }

function eventCard(ev, { full = false } = {}) {
  cache.events = cache.events || {}; cache.events[ev.id] = ev;
  const mine = (ev.rsvps || []).find(r => r.user_id === me.id);
  const n = heads(ev);
  return `<article class="card">
    <div class="row">${tile(ev.starts_at, !!mine)}
      <div class="grow">${ev.category ? `<div class="eyebrow" style="font-size:10px;letter-spacing:2.5px">${esc(ev.category)}</div>` : ''}
        <h2>${esc(ev.title)}</h2><div class="muted">${when(ev.starts_at)} · ${esc(ev.location)}</div></div></div>
    ${full && ev.description ? `<p class="msg">${esc(ev.description)}</p>` : ''}
    ${mine ? `<div class="between"><span class="ok">${icon('check', 18, 2)}You're going${mine.bringing ? ' · bringing ' + esc(mine.bringing) : ''}${mine.guests ? ` · +${mine.guests}` : ''}</span>
        <button class="link" data-act="rsvp" data-id="${ev.id}">Change</button></div>`
      : `<div class="btn-row"><button class="btn" data-act="rsvp-quick" data-id="${ev.id}">I'm coming</button>
        ${ev.allow_dish ? `<button class="btn ghost" data-act="rsvp" data-id="${ev.id}">Bringing a dish</button>` : `<button class="btn ghost" data-act="rsvp" data-id="${ev.id}">Bringing guests</button>`}</div>`}
    ${n ? `<div class="muted">${plural(n, 'person', 'people')} going</div>` : ''}
    ${me.is_admin && full ? `<div class="row" style="gap:4px"><button class="link" data-act="admin-event" data-id="${ev.id}">Edit</button><button class="link" data-act="admin-shift" data-event="${ev.id}">Add shift</button></div>` : ''}
  </article>`;
}

function shiftRow(sh) {
  cache.shifts = cache.shifts || {}; cache.shifts[sh.id] = sh;
  const taken = (sh.shift_signups || []).length;
  const left = sh.spots - taken;
  const mine = (sh.shift_signups || []).some(s => s.user_id === me.id);
  const title = `${esc(sh.team)}${sh.events?.title ? ' · ' + esc(sh.events.title) : ''}`;
  return `<div class="card" style="flex-direction:row;align-items:center;justify-content:space-between;padding:14px 16px">
    <div class="grow"><div style="font-weight:700">${title}</div>
      <div class="muted">${when(sh.starts_at)} · ${mine ? "You're on" : left > 0 ? plural(left, 'spot') + ' left' : 'Full'}</div>
      ${sh.notes ? `<div class="hint">${esc(sh.notes)}</div>` : ''}</div>
    ${mine ? `<div class="stack" style="gap:0;align-items:flex-end"><span class="ok">${icon('check', 18, 2)}SERVING</span><button class="link" style="min-height:32px" data-act="shift-cancel" data-id="${sh.id}">Cancel</button></div>`
      : left > 0 ? `<button class="btn sm" data-act="shift-join" data-id="${sh.id}">Sign up</button>`
      : `<button class="btn sm ghost" disabled>Full</button>`}
  </div>`;
}

function wallCard(p, tapped) {
  const answered = !!p.answered_at;
  const isPrayer = p.kind === 'prayer';
  const mine = p.author_id === me.id;
  const label = answered ? 'Answered prayer' : isPrayer ? 'Prayer request' : KIND_LABEL[p.kind];
  const who = `${esc(p.display_name)}${p.location ? ' · ' + esc(p.location) : ''} · ${ago(p.created_at)}`;
  const iPrayed = tapped.has(p.id);
  return `<article class="card${answered ? ' gold' : ''}">
    <div class="between"><div class="eyebrow${isPrayer && !answered ? ' red' : ''}" style="font-size:10px;letter-spacing:2.5px;${answered ? 'color:#1A1410;font-weight:600' : ''}">${label}</div>
      ${!mine ? `<button class="more" data-act="report-post" data-id="${p.id}" data-author="${p.author_id || ''}" aria-label="More options for this post" style="${answered ? 'color:#4a3d20' : ''}">${icon('more', 20)}</button>` : ''}</div>
    <p class="msg">${esc(p.message)}</p>
    <div class="between"><div class="muted">${who}</div>
      ${isPrayer && !answered ? `<button class="btn sm ${iPrayed ? '' : 'ghost'}" data-act="pray" data-id="${p.id}" aria-pressed="${iPrayed}">${iPrayed ? icon('check', 16, 2) + 'Prayed' : 'I prayed'} · ${p.prayed_count}</button>` : ''}</div>
    ${mine && isPrayer && !answered ? `<button class="link" style="align-self:flex-start;padding:0" data-act="answered" data-id="${p.id}">God answered this — mark as answered</button>` : ''}
  </article>`;
}

/* ---------- views ---------- */
const VIEWS = {
  async home() {
    const [ann, evs, shifts, prayers] = await Promise.all([
      api('announcements?active=is.true&order=created_at.desc&limit=1'),
      api(`events?starts_at=gte.${enc(isoAgo(3))}&order=starts_at&limit=1&select=*,rsvps(user_id,bringing,guests)`),
      api(`shifts?starts_at=gte.${enc(isoNow())}&order=starts_at&limit=12&select=*,events(title),shift_signups(user_id)`),
      api('wall_feed?kind=eq.prayer&answered_at=is.null&order=created_at.desc&limit=6')
    ]);
    const tapped = await myTaps(prayers.map(p => p.id));
    const open = shifts.filter(s => (s.shift_signups || []).some(x => x.user_id === me.id) || s.spots > (s.shift_signups || []).length).slice(0, 2);
    const pr = prayers.filter(p => !blocked.has(p.author_id)).slice(0, 2);
    const inner = `${topbar()}
      <img class="hero" src="img/barn.jpg" alt="The Jesus Barn at dusk with string lights and open barn doors">
      <div class="page-head"><div class="eyebrow">Piedmont, Oklahoma · Est. 2026</div>
        <h1>One Body. One Table. <span class="underline">All Welcome.</span></h1></div>
      ${pushCard()}
      <div class="section-label">NEXT GATHERING</div>
      ${evs.length ? eventCard(evs[0]) : `<div class="card dashed"><p class="muted">No gatherings on the calendar yet. Check back soon.</p></div>`}
      ${open.length ? `<div class="between"><div class="section-label">HANDS NEEDED</div><a class="link" href="#/serve">All shifts</a></div>${open.map(shiftRow).join('')}` : ''}
      ${pr.length ? `<div class="between"><div class="section-label">PRAY WITH US</div><a class="link" href="#/wall">The wall</a></div>${pr.map(p => wallCard(p, tapped)).join('')}` : ''}
      <div class="quote"><div class="q">“For where two or three gather in my name, there am I with them.”</div><div class="eyebrow" style="font-size:10px">Matthew 18:20</div></div>`;
    return [inner, bannerHTML(ann[0])];
  },

  async events() {
    const evs = await api(`events?starts_at=gte.${enc(isoAgo(3))}&order=starts_at&limit=60&select=*,rsvps(user_id,bringing,guests)`);
    const list = ui.events === 'mine' ? evs.filter(e => e.rsvps.some(r => r.user_id === me.id)) : evs;
    return `<div class="page-head"><div class="eyebrow">Come as you are</div><div class="between"><h1>Gatherings</h1>
        ${me.is_admin ? `<button class="icon-btn" data-act="admin-event" aria-label="Add a gathering">${icon('plus', 20, 2)}</button>` : ''}</div></div>
      <div class="tabs" role="tablist">${[['upcoming', 'Upcoming'], ['mine', 'My RSVPs']].map(([k, l]) =>
        `<button role="tab" aria-selected="${ui.events === k}" class="${ui.events === k ? 'on' : ''}" data-act="tab" data-view="events" data-val="${k}">${l}</button>`).join('')}</div>
      ${list.length ? list.map(e => eventCard(e, { full: true })).join('') : `<div class="empty">${ui.events === 'mine' ? "You haven't RSVP'd to anything yet." : 'Nothing on the calendar yet.'}</div>`}`;
  },

  async care() {
    const status = ui.care === 'met' ? 'met' : 'approved';
    const needs = await api(`needs?status=eq.${status}&order=${status === 'met' ? 'met_at.desc.nullslast' : 'created_at.desc'}&limit=40&select=*,meal_slots(id,night,taken_by)`);
    cache.needs = Object.fromEntries(needs.map(n => [n.id, n]));
    const cards = needs.map(n => {
      const slots = (n.meal_slots || []).sort((a, b) => a.night.localeCompare(b.night));
      const covered = slots.filter(s => s.taken_by).length;
      return `<article class="card">
        <div class="between"><h2>${esc(n.first_name)}</h2><div class="row" style="gap:4px"><span class="muted">${n.status === 'met' ? 'Need met' : ago(n.created_at)}</span>
          <button class="more" data-act="report-need" data-id="${n.id}" aria-label="More options for this need">${icon('more', 20)}</button></div></div>
        <p class="msg">${esc(n.description)}</p>
        ${n.status === 'met' ? `<span class="ok">${icon('check', 18, 2)}Met — thank you, Barn family</span>`
        : n.is_meal_train && slots.length ? `
          <div class="stack" style="gap:6px"><div class="bar"><div style="width:${Math.round(covered / slots.length * 100)}%"></div></div>
          <div class="muted">${covered} of ${plural(slots.length, 'night')} covered</div></div>
          <div class="stack" style="gap:6px">${slots.map(s => `<div class="between" style="border-top:1px solid var(--line);padding-top:6px">
            <span class="small">${nightLabel(s.night)}</span>
            ${s.taken_by === me.id ? `<span class="row" style="gap:4px"><span class="ok">${icon('check', 16, 2)}You</span><button class="link" style="min-height:36px" data-act="meal-release" data-id="${s.id}">Undo</button></span>`
              : s.taken_by ? `<span class="muted">Covered</span>`
              : `<button class="btn sm ghost" data-act="meal-claim" data-id="${s.id}">Take this night</button>`}</div>`).join('')}</div>`
        : `<button class="btn" data-act="offer" data-id="${n.id}">I can help with this</button>`}
      </article>`;
    }).join('');
    return `<div class="page-head"><div class="eyebrow">Community care</div><h1>The BLESSing Fund</h1><div class="sub">Giving freely, reaping generously.</div></div>
      <div class="tabs" role="tablist">${[['current', 'Current needs'], ['met', 'Needs met']].map(([k, l]) =>
        `<button role="tab" aria-selected="${ui.care === k}" class="${ui.care === k ? 'on' : ''}" data-act="tab" data-view="care" data-val="${k}">${l}</button>`).join('')}</div>
      ${cards || `<div class="empty">${status === 'met' ? 'Met needs will show here.' : 'No open needs right now. Praise God!'}</div>`}
      <div class="card dashed"><h3>Know someone who needs help?</h3>
        <p class="muted">Nominate them and let the community rally around them. Their last name is never shown publicly.</p>
        <button class="btn redline" data-act="nominate">Nominate someone</button></div>
      <div class="quote"><div class="q">“Whoever sows generously will also reap generously.”</div><div class="eyebrow" style="font-size:10px">2 Corinthians 9:6</div></div>`;
  },

  async wall() {
    const f = ui.wall;
    const q = f === 'prayer' ? '&kind=eq.prayer&answered_at=is.null'
      : f === 'praise' ? '&or=(kind.eq.praise,answered_at.not.is.null)'
      : f === 'story' ? '&kind=eq.story' : '';
    const posts = (await api(`wall_feed?order=created_at.desc&limit=60${q}`)).filter(p => !blocked.has(p.author_id));
    const tapped = await myTaps(posts.filter(p => p.kind === 'prayer').map(p => p.id));
    const kinds = Object.entries(KIND_LABEL);
    return `<div class="page-head"><div class="eyebrow">The Jesus Barn community</div><h1>What People Are Saying</h1></div>
      <div class="chips" role="tablist">${[['all', 'All'], ['prayer', 'Prayer'], ['praise', 'Praise'], ['story', 'Stories']].map(([k, l]) =>
        `<button class="chip${f === k ? ' on' : ''}" role="tab" aria-selected="${f === k}" data-act="tab" data-view="wall" data-val="${k}">${l}</button>`).join('')}</div>
      <form class="card" data-form="post" novalidate>
        <label class="f" for="postmsg">Share something with the community</label>
        <div class="chips" role="radiogroup" aria-label="Type of post">${kinds.map(([k, l]) =>
          `<label class="chip${ui.kind === k ? ' on' : ''}" style="display:inline-flex;align-items:center"><input class="sr" type="radio" name="kind" value="${k}" ${ui.kind === k ? 'checked' : ''} data-kind>${l}</label>`).join('')}</div>
        <textarea id="postmsg" class="input" name="message" maxlength="400" data-max="400" placeholder="Encouragement, gratitude, a prayer request…" required></textarea>
        <div class="count" aria-live="polite">400 left</div>
        <div class="between"><label class="check"><input type="checkbox" name="anonymous">Post anonymously</label>
          <button class="btn sm" type="submit">Post</button></div>
        <p class="hint">Posts are reviewed before they appear. Shared here and on thejesusbarn.org.</p>
      </form>
      ${posts.length ? posts.map(p => wallCard(p, tapped)).join('') : '<div class="empty">Nothing here yet. Be the first to share!</div>'}`;
  },

  async serve() {
    const shifts = await api(`shifts?starts_at=gte.${enc(isoNow())}&order=starts_at&limit=60&select=*,events(title),shift_signups(user_id)`);
    return `<div class="page-head"><div class="eyebrow">Get involved</div><div class="between"><h1>The Hands &amp; Feet</h1>
        ${me.is_admin ? `<button class="icon-btn" data-act="admin-shift" aria-label="Add a shift">${icon('plus', 20, 2)}</button>` : ''}</div>
        <p class="muted" style="font-size:14px">Grab a shift. Thank you for serving!</p></div>
      <div class="section-label">OPEN SHIFTS</div>
      ${shifts.length ? shifts.map(shiftRow).join('') : '<div class="empty">No shifts posted right now.</div>'}
      <div class="card dashed"><h3>New to serving?</h3>
        <p class="muted">Fill out the heart form once and we'll reach out personally to find the right team for you.</p>
        <button class="btn redline" data-act="heart">I want to serve</button></div>
      <div class="quote"><div class="q">“Do not despise these small beginnings.”</div><div class="eyebrow" style="font-size:10px">Zechariah 4:10</div></div>`;
  },

  async admin() {
    const t = ui.admin;
    const tabs = [['wall', 'Wall'], ['needs', 'Needs'], ['events', 'Gatherings'], ['announce', 'Banner'], ['people', 'People'], ['reports', 'Reports']];
    const head = `<div class="page-head"><div class="eyebrow">The Jesus Barn · Admin</div><h1>Admin</h1></div>
      <div class="tabs" role="tablist">${tabs.map(([k, l]) =>
        `<button role="tab" aria-selected="${t === k}" class="${t === k ? 'on' : ''}" data-act="tab" data-view="admin" data-val="${k}">${l}</button>`).join('')}</div>`;
    return head + await ADMIN[t]();
  }
};

async function myTaps(ids) {
  if (!ids.length) return new Set();
  const rows = await api(`prayer_taps?user_id=eq.${me.id}&post_id=in.(${ids.join(',')})&select=post_id`);
  return new Set(rows.map(r => r.post_id));
}

/* ---------- admin panels ---------- */
const one = x => (Array.isArray(x) ? x[0] : x) || {};
const tel = p => p ? `<a href="tel:${esc(p.replace(/[^\d+]/g, ''))}">${esc(p)}</a>` : '—';
const mail = e => e ? `<a href="mailto:${esc(e)}">${esc(e)}</a>` : '—';
const ADMIN = {
  async wall() {
    const posts = await rpc('admin_wall', { p_status: 'pending' });
    if (!posts.length) return '<div class="empty">No posts waiting for review.</div>';
    return `<div class="section-label">WAITING FOR REVIEW · ${posts.length}</div>` + posts.map(p => `<article class="card">
      <div class="between"><span class="badge${p.kind === 'prayer' ? ' red' : ''}">${esc(KIND_LABEL[p.kind]).toUpperCase()}</span><span class="muted">${ago(p.created_at)} · ${p.author_id ? 'App' : 'Website'}</span></div>
      <p class="msg">${esc(p.message)}</p>
      <div class="muted">${esc(p.name)}${p.location ? ' · ' + esc(p.location) : ''}${p.anonymous ? ' · <span class="badge gold">SHOWS AS ANONYMOUS</span>' : ''}</div>
      <div class="btn-row"><button class="btn sm" data-act="wall-status" data-id="${p.id}" data-val="approved">Approve</button>
        <button class="btn sm ghost" data-act="wall-status" data-id="${p.id}" data-val="featured">Feature</button>
        <button class="btn sm danger" data-act="wall-status" data-id="${p.id}" data-val="rejected">Reject</button></div></article>`).join('');
  },
  async needs() {
    const [pending, open, offers] = await Promise.all([
      api('needs?status=eq.pending&order=created_at.asc&select=*,need_private(*)'),
      api('needs?status=eq.approved&order=created_at.desc&select=*,need_private(*),meal_slots(id,night,taken_by,profiles(first_name,last_initial,phone))'),
      api('need_offers?handled=eq.false&order=created_at.desc&select=*,needs(first_name)')
    ]);
    const priv = n => { const p = one(n.need_private); return `<dl class="kv">
      <dt>Full name</dt><dd>${esc(n.first_name)} ${esc(p.their_last_name)}</dd>
      <dt>Their phone</dt><dd>${tel(p.their_phone)}</dd><dt>Their email</dt><dd>${mail(p.their_email)}</dd>
      <dt>Situation</dt><dd>${esc(p.situation)}</dd>${p.prayer ? `<dt>Prayer</dt><dd>${esc(p.prayer)}</dd>` : ''}
      <dt>Nominated by</dt><dd>${esc(p.submitter_name)}</dd><dt>Phone</dt><dd>${tel(p.submitter_phone)}</dd><dt>Email</dt><dd>${mail(p.submitter_email)}</dd></dl>`; };
    return `<div class="section-label">NEW NOMINATIONS · ${pending.length}</div>
      ${pending.length ? pending.map(n => `<article class="card"><h3>${esc(n.first_name)}</h3><p class="msg">${esc(n.description)}</p>
        <p class="hint">Only the first name and the text above show publicly.</p>${priv(n)}
        <div class="btn-row"><button class="btn sm" data-act="need-status" data-id="${n.id}" data-val="approved">Approve</button>
          <button class="btn sm ghost" data-act="need-meal" data-id="${n.id}">Meal train</button>
          <button class="btn sm danger" data-act="need-status" data-id="${n.id}" data-val="rejected">Decline</button></div></article>`).join('')
        : '<div class="empty">No new nominations.</div>'}
      <div class="section-label">HELP OFFERS · ${offers.length}</div>
      ${offers.length ? offers.map(o => `<article class="card"><div class="between"><h3>${esc(o.name)}</h3><span class="muted">${ago(o.created_at)}</span></div>
        <div class="muted">Wants to help <b style="color:#fff">${esc(o.needs?.first_name || '')}</b> · ${tel(o.phone)}</div>
        ${o.how ? `<p class="msg">${esc(o.how)}</p>` : ''}
        <button class="btn sm ghost" data-act="offer-done" data-id="${o.id}">Mark handled</button></article>`).join('') : '<div class="empty">No new offers.</div>'}
      <div class="section-label">OPEN NEEDS · ${open.length}</div>
      ${open.map(n => `<article class="card"><div class="between"><h3>${esc(n.first_name)} ${esc(one(n.need_private).their_last_name || '')}</h3><span class="muted">${ago(n.created_at)}</span></div>
        <p class="msg">${esc(n.description)}</p>
        ${(n.meal_slots || []).length ? `<dl class="kv">${n.meal_slots.sort((a, b) => a.night.localeCompare(b.night)).map(s =>
          `<dt>${nightLabel(s.night)}</dt><dd>${s.profiles ? `${esc(displayName(s.profiles))} · ${tel(s.profiles.phone)}` : '<span class="muted">Open</span>'}</dd>`).join('')}</dl>` : ''}
        <button class="btn sm ghost" data-act="need-status" data-id="${n.id}" data-val="met">Mark as met</button></article>`).join('') || '<div class="empty">No open needs.</div>'}`;
  },
  async events() {
    const evs = await api(`events?starts_at=gte.${enc(isoAgo(3))}&order=starts_at&limit=40&select=*,rsvps(guests,bringing,profiles(first_name,last_initial)),shifts(id,team,starts_at,spots,shift_signups(profiles(first_name,last_initial,phone)))`);
    evs.forEach(e => { cache.events = cache.events || {}; cache.events[e.id] = e; });
    return `<button class="btn block" data-act="admin-event">${icon('plus', 18, 2)} New gathering</button>
      ${evs.length ? evs.map(e => `<article class="card">
        <div class="row">${tile(e.starts_at)}<div class="grow"><h3>${esc(e.title)}</h3><div class="muted">${when(e.starts_at)} · ${esc(e.location)}</div></div></div>
        <div class="muted"><b style="color:#fff">${plural(heads(e), 'person', 'people')} going</b>${e.rsvps.length ? ': ' + e.rsvps.map(r =>
          `${esc(displayName(r.profiles || { first_name: '?' }))}${r.guests ? ' +' + r.guests : ''}${r.bringing ? ' (' + esc(r.bringing) + ')' : ''}`).join(', ') : ''}</div>
        ${(e.shifts || []).map(s => `<div class="small" style="border-top:1px solid var(--line);padding-top:8px"><b>${esc(s.team)}</b> · ${timeOf(s.starts_at)} · ${s.shift_signups.length}/${s.spots}
          ${s.shift_signups.length ? '<br><span class="muted">' + s.shift_signups.map(x => `${esc(displayName(x.profiles))} ${x.profiles.phone ? '· ' + tel(x.profiles.phone) : ''}`).join(', ') + '</span>' : ''}
          <button class="link" style="min-height:32px" data-act="shift-delete" data-id="${s.id}">Remove</button></div>`).join('')}
        <div class="row" style="gap:4px;flex-wrap:wrap"><button class="link" data-act="admin-event" data-id="${e.id}">Edit</button>
          <button class="link" data-act="admin-shift" data-event="${e.id}">Add shift</button>
          <button class="link" style="color:var(--redtext)" data-act="event-delete" data-id="${e.id}">Delete</button></div></article>`).join('') : '<div class="empty">No upcoming gatherings.</div>'}`;
  },
  async announce() {
    const rows = await api('announcements?order=created_at.desc&limit=5');
    const live = rows.find(r => r.active);
    return `${live ? `<div class="card gold"><div class="eyebrow" style="color:#1A1410;font-size:10px">SHOWING NOW</div><p class="msg">${esc(live.text)}</p>
        <button class="btn sm" style="background:#1A1410;color:#fff;border-color:#1A1410" data-act="announce-off" data-id="${live.id}">Turn off</button></div>` : '<div class="empty" style="padding:12px">No banner is showing.</div>'}
      <form class="card" data-form="announce" novalidate><h3>Post a new banner</h3>
        <label class="f">Message<input class="input" name="text" maxlength="200" required placeholder="Fall Potluck this Sunday at 5."></label>
        <label class="f">Extra text (optional)<input class="input" name="link_label" maxlength="60" placeholder="Bring a side and a friend."></label>
        <label class="f">Opens when tapped (optional)<select class="input" name="link_target">
          <option value="">Nothing</option><option value="#/events">Events</option><option value="#/care">BLESSing Fund</option><option value="#/wall">Wall</option><option value="#/serve">Serve</option></select></label>
        <button class="btn" type="submit">Post banner</button><p class="hint">This replaces the current banner.</p></form>`;
  },
  async people() {
    const [vols, msgs] = await Promise.all([
      api('volunteers?order=created_at.desc&limit=100'),
      api('contact_messages?handled=eq.false&order=created_at.desc&limit=50')
    ]);
    return `<div class="section-label">VOLUNTEERS · ${vols.length}</div>
      ${vols.map(v => `<article class="card"><div class="between"><h3>${esc(v.name)}</h3><span class="badge${v.status === 'new' ? ' red' : ''}">${esc(v.status).toUpperCase()}</span></div>
        <dl class="kv"><dt>Phone</dt><dd>${tel(v.phone)}</dd><dt>Email</dt><dd>${mail(v.email)}</dd>
        ${v.contact_pref?.length ? `<dt>Prefers</dt><dd>${esc(v.contact_pref.join(', '))}</dd>` : ''}${v.best_time ? `<dt>Best time</dt><dd>${esc(v.best_time)}</dd>` : ''}
        ${v.serve_areas?.length ? `<dt>Teams</dt><dd>${esc(v.serve_areas.join(', '))}</dd>` : ''}${v.why ? `<dt>Why</dt><dd>${esc(v.why)}</dd>` : ''}${v.other ? `<dt>Notes</dt><dd>${esc(v.other)}</dd>` : ''}</dl>
        ${v.status === 'new' ? `<button class="btn sm ghost" data-act="vol-status" data-id="${v.id}" data-val="contacted">Mark contacted</button>`
          : v.status === 'contacted' ? `<button class="btn sm ghost" data-act="vol-status" data-id="${v.id}" data-val="active">Mark active</button>` : ''}</article>`).join('') || '<div class="empty">No volunteers yet.</div>'}
      ${msgs.length ? `<div class="section-label">MESSAGES · ${msgs.length}</div>` + msgs.map(m => `<article class="card"><div class="between"><h3>${esc(m.name)}</h3><span class="muted">${ago(m.created_at)}</span></div>
        <div class="muted">${mail(m.email)}</div><p class="msg">${esc(m.message)}</p><button class="btn sm ghost" data-act="msg-done" data-id="${m.id}">Mark handled</button></article>`).join('') : ''}`;
  },
  async reports() {
    const reps = await api('reports?handled=eq.false&order=created_at.desc&select=*,needs(first_name,description),profiles(first_name,last_initial)');
    const ids = reps.map(r => r.post_id).filter(Boolean);
    const posts = ids.length ? await rpc('admin_wall_posts', { p_ids: ids }) : [];
    const byId = Object.fromEntries(posts.map(p => [p.id, p]));
    return reps.length ? reps.map(r => { const p = byId[r.post_id]; return `<article class="card">
      <div class="between"><span class="badge red">${r.post_id ? 'WALL POST' : 'NEED'}</span><span class="muted">${ago(r.created_at)}${r.profiles ? ' · by ' + esc(displayName(r.profiles)) : ''}</span></div>
      <div class="small"><b>Reason:</b> ${esc(r.reason || '—')}</div>
      <p class="msg">${esc(p ? p.message : r.needs ? r.needs.first_name + ': ' + r.needs.description : '(already removed)')}</p>
      ${p ? `<div class="muted">Posted by ${esc(p.name)}</div>` : ''}
      <div class="btn-row"><button class="btn sm danger" data-act="report-hide" data-id="${r.id}">Hide it</button>
        <button class="btn sm ghost" data-act="report-keep" data-id="${r.id}">Keep it</button></div></article>`; }).join('')
      : '<div class="empty">No reports.</div>';
  }
};

/* ---------- sheets ---------- */
function field(label, name, { type = 'text', value = '', max, required, ph = '', ac = 'off', mode } = {}) {
  return `<label class="f">${label}${required ? ' *' : ''}<input class="input" type="${type}" name="${name}" value="${esc(value)}" ${max ? `maxlength="${max}"` : ''} ${required ? 'required' : ''} placeholder="${esc(ph)}" autocomplete="${ac}" ${mode ? `inputmode="${mode}"` : ''}></label>`;
}
function area(label, name, max, { required, ph = '', value = '' } = {}) {
  return `<label class="f">${label}${required ? ' *' : ''}<textarea class="input" name="${name}" maxlength="${max}" data-max="${max}" ${required ? 'required' : ''} placeholder="${esc(ph)}">${esc(value)}</textarea></label><div class="count">${max - value.length} left</div>`;
}
const sheetHead = (eyebrow, title, sub = '') => `<div class="page-head"><div class="eyebrow">${eyebrow}</div><h2 style="font-size:24px">${title}</h2>${sub ? `<p class="muted">${sub}</p>` : ''}</div>`;

function rsvpSheet(id) {
  const ev = cache.events[id];
  const mine = ev.rsvps.find(r => r.user_id === me.id) || {};
  openSheet(`${sheetHead(esc(when(ev.starts_at)), esc(ev.title))}
    <form class="stack" data-form="rsvp" data-id="${id}" novalidate>
      <label class="f">Bringing anyone with you?<select class="input" name="guests">${Array.from({ length: 11 }, (_, i) =>
        `<option value="${i}" ${(mine.guests || 0) === i ? 'selected' : ''}>${i === 0 ? 'Just me' : 'Me + ' + i}</option>`).join('')}</select></label>
      ${ev.allow_dish ? field('Bringing a dish? What is it?', 'bringing', { value: mine.bringing || '', max: 80, ph: 'Mac and cheese' }) : ''}
      <button class="btn block" type="submit">${mine.user_id ? 'Save' : "I'm coming"}</button>
      ${mine.user_id ? `<button class="btn ghost block" type="button" data-act="rsvp-cancel" data-id="${id}">I can't make it</button>` : ''}
    </form>`, 'RSVP');
}

function offerSheet(id) {
  const n = cache.needs[id];
  openSheet(`${sheetHead('BLESSing Fund', `Help ${esc(n.first_name)}`, 'Our team will reach out to coordinate privately.')}
    <form class="stack" data-form="offer" data-id="${id}" novalidate>
      ${field('Your name', 'name', { value: displayName(me), max: 80, required: true, ac: 'name' })}
      ${field('Phone', 'phone', { type: 'tel', value: me.phone, max: 30, required: true, ac: 'tel', mode: 'tel' })}
      ${area('How would you like to help?', 'how', 500, { ph: 'I can drive Thursday morning.' })}
      <button class="btn block" type="submit">Send to the team</button></form>`, 'Offer help');
}

function nominateSheet() {
  openSheet(`${sheetHead('The BLESSing Fund', 'Know someone who needs help?', 'Our team reviews every nomination. Only their first name and the short description are ever shown publicly.')}
    <form class="stack" data-form="nominate" novalidate>
      <div class="section-label">ABOUT YOU</div>
      <div class="grid2">${field('First name', 'your_first', { value: me.first_name, max: 40, required: true, ac: 'given-name' })}${field('Last name', 'your_last', { max: 40, required: true, ac: 'family-name' })}</div>
      ${field('Phone', 'your_phone', { type: 'tel', value: me.phone, required: true, max: 30, ac: 'tel', mode: 'tel' })}
      ${field('Email', 'your_email', { type: 'email', value: session.user?.email || '', required: true, max: 120, ac: 'email', mode: 'email' })}
      <div class="section-label">ABOUT THE PERSON IN NEED</div>
      <div class="grid2">${field('Their first name', 'their_first', { max: 40, required: true })}${field('Their last name', 'their_last', { max: 40, required: true })}</div>
      <div class="grid2">${field('Their phone', 'their_phone', { type: 'tel', max: 30, mode: 'tel' })}${field('Their email', 'their_email', { type: 'email', max: 120, mode: 'email' })}</div>
      <div class="section-label">THE NEED</div>
      ${area('Description (shown publicly — no last name)', 'description', 240, { required: true, ph: 'Needs a ride to a doctor’s appointment Thursday.' })}
      ${area('Their situation (team only)', 'situation', 1000, { required: true })}
      ${area('A prayer for them', 'prayer', 600)}
      <button class="btn block" type="submit">Submit nomination</button></form>`, 'Nominate someone');
}

function heartSheet() {
  openSheet(`${sheetHead('Get involved', 'Volunteer heart form', "We'll reach out personally to connect.")}
    <form class="stack" data-form="heart" novalidate>
      ${field('Full name', 'name', { value: displayName(me).replace(/ .\.$/, ''), max: 80, required: true, ac: 'name' })}
      ${field('Phone', 'phone', { type: 'tel', value: me.phone, max: 30, required: true, ac: 'tel', mode: 'tel' })}
      ${field('Email', 'email', { type: 'email', value: session.user?.email || '', max: 120, required: true, ac: 'email', mode: 'email' })}
      <fieldset class="stack" style="border:none;gap:4px"><legend class="f" style="font-size:13px;font-weight:700;color:var(--soft);margin-bottom:4px">Best way to reach you</legend>
        <div class="chips">${['Text', 'Phone call', 'Email'].map(p => `<label class="check" style="min-height:36px"><input type="checkbox" name="contact_pref" value="${p}">${p}</label>`).join('')}</div></fieldset>
      ${field('Best days / times to reach you', 'best_time', { max: 120 })}
      <fieldset class="stack" style="border:none;gap:0"><legend class="f" style="font-size:13px;font-weight:700;color:var(--soft);margin-bottom:4px">Where would you love to serve?</legend>
        ${TEAMS.map(t => `<label class="check"><input type="checkbox" name="serve_areas" value="${esc(t)}">${esc(t)}</label>`).join('')}</fieldset>
      ${area('Why do you want to volunteer at The Jesus Barn?', 'why', 1000)}
      ${area('Anything else you’d like us to know?', 'other', 1000)}
      <p class="hint">For the full form with your story and favorite Scripture, visit <a href="${esc(CFG.WEBSITE)}/volunteer" target="_blank" rel="noopener">thejesusbarn.org/volunteer</a>.</p>
      <button class="btn block" type="submit">Submit — I want to serve</button></form>`, 'Volunteer');
}

function reportSheet({ postId, needId, authorId }) {
  const reasons = ['Inappropriate or hurtful', 'Spam', 'Shares private information', 'Something else'];
  openSheet(`${sheetHead('Keep the Barn safe', 'Report this', 'Our team will take a look. Thank you for letting us know.')}
    <form class="stack" data-form="report" data-post="${postId || ''}" data-need="${needId || ''}" novalidate>
      ${reasons.map((r, i) => `<label class="check"><input type="radio" name="reason" value="${r}" ${i === 0 ? 'checked' : ''}>${r}</label>`).join('')}
      ${field('Details (optional)', 'details', { max: 200 })}
      <button class="btn block" type="submit">Send report</button>
      ${authorId && authorId !== me.id ? `<button class="btn ghost block" type="button" data-act="block" data-id="${authorId}">Block this person</button><p class="hint">You won't see their posts anymore. You can undo this from your profile.</p>` : ''}
    </form>`, 'Report');
}

function profileSheet() {
  openSheet(`${sheetHead('Your profile', esc(displayName(me)), esc(session.user?.email || ''))}
    <form class="stack" data-form="profile" novalidate>
      <div class="grid2">${field('First name', 'first_name', { value: me.first_name, max: 40, required: true, ac: 'given-name' })}${field('Last initial', 'last_initial', { value: me.last_initial, max: 1 })}</div>
      ${field('Town', 'town', { value: me.town, max: 40, ac: 'address-level2' })}
      ${field('Phone (only our team sees this)', 'phone', { type: 'tel', value: me.phone, max: 30, ac: 'tel', mode: 'tel' })}
      <button class="btn block" type="submit">Save</button></form>
    ${pushSection()}
    <section class="stack linked" aria-label="Ways to sign in"><div class="eyebrow">Ways to sign in</div><div id="linkedList" class="muted">Loading…</div></section>
    ${blocked.size ? `<button class="btn ghost block" data-act="unblock-all">Unblock ${plural(blocked.size, 'person', 'people')}</button>` : ''}
    <div class="stack" style="gap:2px">
      <a class="link" style="text-align:left;display:flex;align-items:center" href="mailto:${esc(CFG.CONTACT_EMAIL)}">Contact the Barn</a>
      <a class="link" style="text-align:left;display:flex;align-items:center" href="${esc(CFG.PRIVACY_URL)}" target="_blank" rel="noopener">Privacy policy</a>
      <button class="link" style="text-align:left" data-act="signout">Sign out</button>
      <button class="link" style="text-align:left;color:var(--redtext)" data-act="delete-account">Delete my account</button>
    </div>`, 'Profile');
  renderLinked();
}
async function renderLinked() {
  const el = document.getElementById('linkedList');
  if (!el) return;
  try {
    const [u, providers] = await Promise.all([authMe('user'), loadProviders()]);
    const ids = u.identities || [];
    const rows = [];
    const emailId = ids.find(i => i.provider === 'email');
    rows.push(`<div class="link-row"><span class="link-ic">${icon('mail', 18)}</span><div class="grow"><b>Email code</b><div class="muted sm">${esc(u.email || '')}</div></div><span class="pill">Always on</span></div>`);
    for (const p of Object.keys(PROVIDERS)) {
      const idn = ids.find(i => i.provider === p);
      if (!idn && !providers.includes(p)) continue;
      const who = idn?.identity_data?.email || idn?.email || '';
      rows.push(`<div class="link-row"><span class="link-ic">${PROVIDER_ICON[p]}</span><div class="grow"><b>${PROVIDERS[p]}</b><div class="muted sm">${idn ? 'Linked' + (who && who !== u.email ? ' · ' + esc(who) : '') : 'Not linked'}</div></div>${
        idn ? (ids.length > 1 ? `<button class="btn ghost sm" data-act="unlink" data-id="${esc(idn.identity_id)}" data-provider="${p}">Unlink</button>` : '')
            : `<button class="btn sm" data-act="link" data-provider="${p}">Link</button>`}</div>`);
    }
    el.classList.remove('muted');
    el.innerHTML = rows.join('') + `<p class="hint">Linked accounts all open this same profile.${emailId ? '' : ' A code sent to your email always works too.'}</p>`;
  } catch (e) { el.textContent = e.message; }
}

function eventSheet(id) {
  const ev = id ? cache.events[id] : null;
  const start = ev ? toLocalInput(ev.starts_at) : '';
  openSheet(`${sheetHead('Admin', ev ? 'Edit gathering' : 'New gathering')}
    <form class="stack" data-form="event" data-id="${id || ''}" novalidate>
      ${field('Title', 'title', { value: ev?.title || '', max: 80, required: true, ph: 'Fall Potluck' })}
      <label class="f">Category<select class="input" name="category"><option value="">None</option>${CATEGORIES.map(c =>
        `<option ${ev?.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      ${field('Starts', 'starts_at', { type: 'datetime-local', value: start, required: true })}
      ${field('Location', 'location', { value: ev?.location || 'The Barn', max: 80 })}
      ${area('Description', 'description', 1000, { value: ev?.description || '' })}
      <label class="check"><input type="checkbox" name="allow_dish" ${ev?.allow_dish ? 'checked' : ''}>Ask people what dish they're bringing</label>
      <button class="btn block" type="submit">${ev ? 'Save' : 'Add gathering'}</button></form>`, 'Gathering');
}

async function shiftSheet(eventId) {
  const evs = await api(`events?starts_at=gte.${enc(isoAgo(3))}&order=starts_at&limit=40&select=id,title,starts_at`);
  const ev = evs.find(e => e.id === eventId);
  openSheet(`${sheetHead('Admin', 'Add a serve shift')}
    <form class="stack" data-form="shift" novalidate>
      <label class="f">For which gathering?<select class="input" name="event_id"><option value="">Not tied to a gathering</option>${evs.map(e =>
        `<option value="${e.id}" ${e.id === eventId ? 'selected' : ''}>${esc(e.title)} · ${esc(when(e.starts_at))}</option>`).join('')}</select></label>
      <label class="f">Team *<input class="input" name="team" list="teamlist" maxlength="60" required placeholder="Setup crew"></label>
      <datalist id="teamlist">${['Setup crew', 'Cleanup crew', 'Coffee bar', 'Greeters', 'Kids area', 'Parking', ...TEAMS].map(t => `<option value="${esc(t)}">`).join('')}</datalist>
      ${field('Starts', 'starts_at', { type: 'datetime-local', value: ev ? toLocalInput(ev.starts_at) : '', required: true })}
      ${field('How many people?', 'spots', { type: 'number', value: '2', required: true, mode: 'numeric' })}
      ${field('Notes (optional)', 'notes', { max: 120, ph: 'Bring gloves' })}
      <button class="btn block" type="submit">Add shift</button></form>`, 'Shift');
}

function mealSheet(id) {
  const tomorrow = new Date(Date.now() + 864e5);
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(tomorrow);
  openSheet(`${sheetHead('Admin', 'Approve as a meal train', 'People can sign up for each night in the app.')}
    <form class="stack" data-form="meal" data-id="${id}" novalidate>
      ${field('First night', 'start', { type: 'date', value: d, required: true })}
      ${field('How many nights?', 'nights', { type: 'number', value: '5', required: true, mode: 'numeric' })}
      <button class="btn block" type="submit">Approve meal train</button></form>`, 'Meal train');
}

/* ---------- actions (clicks) ---------- */
function confirmTap(el, label) {
  if (el.dataset.armed) return true;
  el.dataset.armed = '1';
  const old = el.textContent;
  el.textContent = label;
  setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = old; } }, 4000);
  return false;
}

/* ---------- push notifications (apps only) ---------- */
const PUSH_TOPICS = [
  ['gatherings', 'New gatherings', 'When something new is added to the calendar'],
  ['needs', 'Neighbors in need', 'When a need is shared that people can help with'],
  ['news', 'Barn news', 'Announcements from the Barn team'],
];
const ADMIN_TOPIC = ['review', 'Waiting for review (admins)', 'New wall posts and needs to approve'];
function pushPrefs() {
  const p = store.get('barn.push') || {};
  const out = { on: !!p.on };
  for (const [k] of PUSH_TOPICS) out[k] = p[k] !== false;
  out.review = !!me?.is_admin && p.review !== false;
  return out;
}
async function pushSync() {
  if (!NATIVE) return;
  const p = pushPrefs();
  if (!p.on) return;
  const topics = {};
  for (const [k] of [...PUSH_TOPICS, ADMIN_TOPIC]) topics[k] = !!p[k];
  if (!me) delete topics.review; // don't drop admin alerts before we know who's signed in
  try { await NATIVE.push.sync(topics); } catch { /* try again next start */ }
}
async function pushEnable() {
  const ok = await NATIVE.push.enable();
  if (!ok) throw new Error('Notifications are turned off for this app. You can turn them on in your phone’s Settings.');
  store.set('barn.push', { ...(store.get('barn.push') || {}), on: true, asked: true });
  await pushSync();
}
function pushSection() {
  if (!NATIVE) return '';
  const p = pushPrefs();
  const rows = [...PUSH_TOPICS, ...(me?.is_admin ? [ADMIN_TOPIC] : [])];
  return `<section class="stack" aria-label="Notifications"><div class="eyebrow">Notifications</div>
    ${p.on ? rows.map(([k, label, hint]) => `<label class="check push-row"><input type="checkbox" data-push="${k}" ${p[k] ? 'checked' : ''}>
      <span><b>${esc(label)}</b><br><span class="muted" style="font-size:13px">${esc(hint)}</span></span></label>`).join('')
      : `<p class="muted">Get a heads-up about new gatherings and neighbors in need.</p><button class="btn ghost block" data-act="push-on">Turn on notifications</button>`}
  </section>`;
}
function pushCard() {
  if (!NATIVE) return '';
  const p = store.get('barn.push') || {};
  if (p.on || p.asked) return '';
  return `<div class="card push-card"><div class="between" style="align-items:flex-start;gap:12px"><div>
      <b>Stay in the loop?</b><p class="muted" style="margin:4px 0 0">We'll let you know about new gatherings and neighbors who need a hand. No spam, ever.</p></div></div>
    <div class="row" style="gap:8px;margin-top:12px"><button class="btn" data-act="push-on">Turn on</button><button class="btn ghost" data-act="push-later">Not now</button></div></div>`;
}

const ACT = {
  reload: () => location.reload(),
  async 'push-on'(el) {
    el.disabled = true;
    try { await pushEnable(); toast('Notifications are on.'); } finally { el.disabled = false; }
    if (document.querySelector('.scrim')) profileSheet(); else refresh();
  },
  'push-later'() { store.set('barn.push', { ...(store.get('barn.push') || {}), asked: true }); refresh(); },
  'auth-back': () => { authStep.sent = false; authStep.password = false; renderAuth(); },
  async oauth(el) { el.disabled = true; el.textContent = 'Opening ' + PROVIDERS[el.dataset.provider] + '…'; await startOAuth(el.dataset.provider); },
  async 'auth-resend'() { await authReq('otp', { email: authStep.email, create_user: true }); toast('New code sent.'); },
  tab: el => { ui[el.dataset.view] = el.dataset.val; refresh(); },
  profile: () => profileSheet(),
  async link(el) { el.disabled = true; el.textContent = 'Opening…'; try { await startOAuth(el.dataset.provider, { link: true }); } catch (e) { el.disabled = false; el.textContent = 'Link'; throw e; } },
  async unlink(el) {
    if (!confirmTap(el, 'Tap to unlink')) return;
    await authMe(`user/identities/${encodeURIComponent(el.dataset.id)}`, { method: 'DELETE' });
    toast(`${PROVIDERS[el.dataset.provider]} unlinked.`); renderLinked();
  },
  async signout() {
    signOutLocal(); closeSheet(); location.hash = '#/home'; render();
  },
  async 'delete-account'(el) {
    if (!confirmTap(el, 'Tap again to permanently delete')) return;
    await rpc('delete_my_account');
    signOutLocal(); closeSheet(); toast('Your account was deleted.'); render();
  },
  async 'unblock-all'() { await del(`blocks?blocker_id=eq.${me.id}`); blocked = new Set(); closeSheet(); toast('Unblocked.'); refresh(); },

  async 'rsvp-quick'(el) { await upsert('rsvps', { event_id: el.dataset.id, user_id: me.id }); toast("You're in! See you there."); refresh(); },
  rsvp: el => rsvpSheet(el.dataset.id),
  async 'rsvp-cancel'(el) { await del(`rsvps?event_id=eq.${el.dataset.id}&user_id=eq.${me.id}`); closeSheet(); toast("Got it. We'll miss you!"); refresh(); },

  async 'shift-join'(el) { await insert('shift_signups', { shift_id: el.dataset.id, user_id: me.id }); toast('Thank you for serving!'); refresh(); },
  async 'shift-cancel'(el) {
    if (!confirmTap(el, 'Tap to confirm')) return;
    await del(`shift_signups?shift_id=eq.${el.dataset.id}&user_id=eq.${me.id}`); toast('You’re off this shift.'); refresh();
  },
  heart: () => heartSheet(),

  offer: el => offerSheet(el.dataset.id),
  nominate: () => nominateSheet(),
  async 'meal-claim'(el) {
    const ok = await rpc('claim_meal_slot', { p_slot: el.dataset.id });
    toast(ok ? 'Thank you! That night is yours.' : 'Someone just took that night.', !ok); refresh();
  },
  async 'meal-release'(el) { await rpc('release_meal_slot', { p_slot: el.dataset.id }); toast('Night released.'); refresh(); },

  async pray(el) {
    const id = el.dataset.id;
    if (el.getAttribute('aria-pressed') === 'true') await del(`prayer_taps?post_id=eq.${id}&user_id=eq.${me.id}`);
    else await insert('prayer_taps', { post_id: id, user_id: me.id });
    refresh();
  },
  async answered(el) {
    if (!confirmTap(el, 'Tap again to mark answered')) return;
    await rpc('mark_prayer_answered', { p_post: el.dataset.id }); toast('Praise God!'); refresh();
  },
  'report-post': el => reportSheet({ postId: el.dataset.id, authorId: el.dataset.author }),
  'report-need': el => reportSheet({ needId: el.dataset.id }),
  async block(el) {
    await insert('blocks', { blocker_id: me.id, blocked_id: el.dataset.id });
    blocked.add(el.dataset.id); closeSheet(); toast('Blocked. You won’t see their posts.'); refresh();
  },

  // admin
  'admin-event': el => eventSheet(el.dataset.id),
  'admin-shift': el => shiftSheet(el.dataset.event),
  async 'event-delete'(el) {
    if (!confirmTap(el, 'Tap again to delete')) return;
    await del(`events?id=eq.${el.dataset.id}`); toast('Gathering deleted.'); refresh();
  },
  async 'shift-delete'(el) {
    if (!confirmTap(el, 'Tap again to remove')) return;
    await del(`shifts?id=eq.${el.dataset.id}`); toast('Shift removed.'); refresh();
  },
  async 'wall-status'(el) { await patch(`wall_posts?id=eq.${el.dataset.id}`, { status: el.dataset.val }); toast(el.dataset.val === 'rejected' ? 'Post rejected.' : 'Post is live.'); refresh(); },
  async 'need-status'(el) {
    const v = el.dataset.val;
    await patch(`needs?id=eq.${el.dataset.id}`, v === 'met' ? { status: 'met', met_at: isoNow() } : { status: v });
    toast(v === 'approved' ? 'Need is live.' : v === 'met' ? 'Marked as met. Praise God!' : 'Nomination declined.'); refresh();
  },
  'need-meal': el => mealSheet(el.dataset.id),
  async 'offer-done'(el) { await patch(`need_offers?id=eq.${el.dataset.id}`, { handled: true }); refresh(); },
  async 'vol-status'(el) { await patch(`volunteers?id=eq.${el.dataset.id}`, { status: el.dataset.val }); refresh(); },
  async 'msg-done'(el) { await patch(`contact_messages?id=eq.${el.dataset.id}`, { handled: true }); refresh(); },
  async 'announce-off'(el) { await patch(`announcements?id=eq.${el.dataset.id}`, { active: false }); toast('Banner turned off.'); refresh(); },
  async 'report-hide'(el) {
    const [r] = await api(`reports?id=eq.${el.dataset.id}&select=post_id,need_id`);
    if (r?.post_id) await patch(`wall_posts?id=eq.${r.post_id}`, { status: 'rejected' });
    if (r?.need_id) await patch(`needs?id=eq.${r.need_id}`, { status: 'rejected' });
    await patch(`reports?id=eq.${el.dataset.id}`, { handled: true }); toast('Hidden.'); refresh();
  },
  async 'report-keep'(el) { await patch(`reports?id=eq.${el.dataset.id}`, { handled: true }); toast('Kept.'); refresh(); }
};

/* ---------- forms ---------- */
const val = (f, n) => (f.elements[n]?.value || '').trim();
const vals = (f, n) => [...f.querySelectorAll(`[name="${n}"]:checked`)].map(i => i.value);
function need(f, names) {
  for (const n of names) {
    const el = f.elements[n];
    if (!el || !String(el.value).trim()) { el?.focus(); throw new Error('Please fill in the required fields.'); }
    if (el.type === 'email' && !/^\S+@\S+\.\S+$/.test(el.value.trim())) { el.focus(); throw new Error('Please check the email address.'); }
  }
}

const FORM = {
  async 'send-code'(f) {
    need(f, ['email']);
    authStep.email = val(f, 'email').toLowerCase();
    if (CFG.REVIEW_EMAIL && authStep.email === CFG.REVIEW_EMAIL.toLowerCase()) { authStep.password = true; renderAuth(); return; }
    await authReq('otp', { email: authStep.email, create_user: true });
    authStep.sent = true; renderAuth();
    setTimeout(() => $('.code-input')?.focus(), 50);
  },
  async password(f) {
    const j = await authReq('token?grant_type=password', { email: authStep.email, password: f.password.value });
    saveSession(j); authStep = { email: '', sent: false }; me = null;
    if (!location.hash) location.hash = '#/home';
    render();
  },
  async verify(f) {
    const token = val(f, 'code').replace(/\D/g, '');
    if (token.length < 6) throw new Error('Enter the code from your email.');
    const j = await authReq('verify', { type: 'email', email: authStep.email, token });
    saveSession(j); authStep = { email: '', sent: false }; me = null;
    if (!location.hash) location.hash = '#/home';
    render();
  },
  async onboard(f) {
    need(f, ['first_name']);
    const rows = await api(`profiles?id=eq.${me.id}`, { method: 'PATCH', prefer: 'return=representation', body: {
      first_name: val(f, 'first_name'), last_initial: val(f, 'last_initial').toUpperCase().slice(0, 1), town: val(f, 'town') } });
    me = rows[0]; render();
  },
  async profile(f) {
    need(f, ['first_name']);
    const rows = await api(`profiles?id=eq.${me.id}`, { method: 'PATCH', prefer: 'return=representation', body: {
      first_name: val(f, 'first_name'), last_initial: val(f, 'last_initial').toUpperCase().slice(0, 1), town: val(f, 'town'), phone: val(f, 'phone') } });
    me = rows[0]; closeSheet(); toast('Saved.'); refresh();
  },
  async rsvp(f) {
    await upsert('rsvps', { event_id: f.dataset.id, user_id: me.id, guests: +val(f, 'guests') || 0, bringing: val(f, 'bringing') || null });
    closeSheet(); toast("You're in! See you there."); refresh();
  },
  async offer(f) {
    need(f, ['name', 'phone']);
    await insert('need_offers', { need_id: f.dataset.id, user_id: me.id, name: val(f, 'name'), phone: val(f, 'phone'), how: val(f, 'how') || null });
    if (!me.phone) patch(`profiles?id=eq.${me.id}`, { phone: val(f, 'phone') }).then(() => { me.phone = val(f, 'phone'); }).catch(() => {});
    closeSheet(); toast('Thank you! Our team will reach out to coordinate.');
  },
  async nominate(f) {
    need(f, ['your_first', 'your_last', 'your_phone', 'your_email', 'their_first', 'their_last', 'description', 'situation']);
    await rpc('submit_need', {
      p_submitter_name: `${val(f, 'your_first')} ${val(f, 'your_last')}`, p_submitter_phone: val(f, 'your_phone'), p_submitter_email: val(f, 'your_email'),
      p_first_name: val(f, 'their_first'), p_last_name: val(f, 'their_last'), p_their_phone: val(f, 'their_phone') || null, p_their_email: val(f, 'their_email') || null,
      p_description: val(f, 'description'), p_situation: val(f, 'situation'), p_prayer: val(f, 'prayer') || null });
    closeSheet(); toast('Thank you. Our team will review it and reach out.');
  },
  async heart(f) {
    need(f, ['name', 'phone', 'email']);
    await insert('volunteers', { user_id: me.id, name: val(f, 'name'), phone: val(f, 'phone'), email: val(f, 'email'),
      contact_pref: vals(f, 'contact_pref'), best_time: val(f, 'best_time') || null, serve_areas: vals(f, 'serve_areas'),
      why: val(f, 'why') || null, other: val(f, 'other') || null });
    closeSheet(); toast(`Thank you, ${me.first_name}! We'll be in touch soon.`);
  },
  async post(f) {
    need(f, ['message']);
    const kind = f.querySelector('[name="kind"]:checked')?.value || 'encouragement';
    await insert('wall_posts', { author_id: me.id, name: displayName(me), location: me.town || null,
      message: val(f, 'message'), kind, anonymous: f.elements.anonymous.checked });
    f.reset(); ui.kind = 'encouragement';
    toast('Thank you! Your post will appear after review.');
    refresh();
  },
  async report(f) {
    const reason = [f.querySelector('[name="reason"]:checked')?.value, val(f, 'details')].filter(Boolean).join(' — ').slice(0, 300);
    await insert('reports', { post_id: f.dataset.post || null, need_id: f.dataset.need || null, reporter_id: me.id, reason });
    closeSheet(); toast('Thank you. Our team will take a look.');
  },
  async event(f) {
    need(f, ['title', 'starts_at']);
    const row = { title: val(f, 'title'), category: val(f, 'category') || null, starts_at: fromLocalInput(val(f, 'starts_at')),
      location: val(f, 'location') || 'The Barn', description: val(f, 'description') || null, allow_dish: f.elements.allow_dish.checked };
    if (f.dataset.id) await patch(`events?id=eq.${f.dataset.id}`, row); else await insert('events', row);
    closeSheet(); toast(f.dataset.id ? 'Saved.' : 'Gathering added.'); refresh();
  },
  async shift(f) {
    need(f, ['team', 'starts_at', 'spots']);
    const spots = Math.max(1, Math.min(100, parseInt(val(f, 'spots'), 10) || 1));
    await insert('shifts', { event_id: val(f, 'event_id') || null, team: val(f, 'team'), starts_at: fromLocalInput(val(f, 'starts_at')), spots, notes: val(f, 'notes') || null });
    closeSheet(); toast('Shift added.'); refresh();
  },
  async meal(f) {
    need(f, ['start', 'nights']);
    const n = Math.max(1, Math.min(21, parseInt(val(f, 'nights'), 10) || 1));
    const start = new Date(val(f, 'start') + 'T12:00:00Z');
    const slots = Array.from({ length: n }, (_, i) => ({ need_id: f.dataset.id, night: new Date(start.getTime() + i * 864e5).toISOString().slice(0, 10) }));
    await insert('meal_slots', slots);
    await patch(`needs?id=eq.${f.dataset.id}`, { status: 'approved', is_meal_train: true });
    closeSheet(); toast('Meal train is live.'); refresh();
  },
  async announce(f) {
    need(f, ['text']);
    await patch('announcements?active=is.true', { active: false });
    await insert('announcements', { text: val(f, 'text'), link_label: val(f, 'link_label') || null, link_target: val(f, 'link_target') || null, active: true });
    toast('Banner posted.'); refresh();
  }
};

/* ---------- event wiring ---------- */
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  if (el.dataset.busy) return;
  el.dataset.busy = '1';
  try { await fn(el, e); } catch (err) { toast(err.message, true); } finally { delete el.dataset.busy; }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const btn = f.querySelector('button[type="submit"]');
  if (btn?.disabled) return;
  if (btn) btn.disabled = true;
  try { await FORM[f.dataset.form](f); } catch (err) { toast(err.message, true); } finally { if (btn?.isConnected) btn.disabled = false; }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.max) {
    const c = t.nextElementSibling?.classList.contains('count') ? t.nextElementSibling : t.closest('label')?.nextElementSibling;
    if (c?.classList.contains('count')) c.textContent = `${t.dataset.max - t.value.length} left`;
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.matches('[data-push]')) {
    store.set('barn.push', { ...(store.get('barn.push') || {}), [t.dataset.push]: t.checked });
    pushSync();
    return;
  }
  if (t.matches('[data-kind]')) {
    ui.kind = t.value;
    t.closest('.chips').querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.contains(t)));
  }
});
window.addEventListener('hashchange', () => { closeSheet(); render(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && session && me) refresh(); });

if (!NATIVE && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
finishOAuth().finally(render);

/* ---------- iOS/Android extras ---------- */
if (NATIVE) {
  document.documentElement.classList.add('native', 'native-' + NATIVE.platform);
  NATIVE.onAuthReturn(url => finishOAuth(url).finally(() => { closeSheet(); render(); }));
  NATIVE.push.onTap(route => { location.hash = route; });
  document.addEventListener('barn:back', closeSheet);
  // Web links open in the in-app browser sheet instead of replacing the app
  document.addEventListener('click', e => {
    const a = e.target.closest?.('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (/^https?:\/\//i.test(href)) { e.preventDefault(); NATIVE.openUrl(href); }
  }, true);
}
})();
