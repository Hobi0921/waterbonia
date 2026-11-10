// Boot, sign-in, the shell around every screen, routing and live updates.
import { html, api, post, actions, forms, changes, inputs, formValues, toast, closeDialog, dialogIsOpen, openDialog, wireDialog, setSignedOutHandler, ApiError } from './core.js';
import { icon, mark, gallon, avatar, clearMaps, loadGeo, setStation } from './ui.js';
import * as customer from './pages/customer.js';
import * as staff from './pages/staff.js';
import * as driver from './pages/driver.js';
import * as manager from './pages/manager.js';

const root = document.getElementById('root');
let me = null;
let source = null;
let current = null;   // { page, params, data }
let renderToken = 0;
let pendingLive = false;

const ROLE_WORDS = { customer: 'Customer', dispatcher: 'Dispatcher', driver: 'Driver', manager: 'Station manager' };

/* ---------- destinations by role ---------- */
const receiptRoute = { path: 'receipt/:id', page: customer.receiptPage };
const orderRoute = { path: 'order/:id', page: staff.orderPage };
// Pages that belong to a main destination light up that destination in the sidebar.
const staffRoutes = (orders) => [
  { ...orderRoute, nav: orders }, { ...receiptRoute, nav: orders },
  { path: 'stop/:id', page: driver.stopPage, nav: orders },
  { path: 'run/:id', page: staff.runPage, nav: orders },
  { path: 'new-order', page: staff.newOrderPage, nav: orders },
  { path: 'dispatch', page: staff.dispatchPage, nav: orders },
  { path: 'road', page: staff.roadPage, nav: orders },
];
const NAV = {
  customer: {
    nav: [
      { path: '', label: 'Order water', icon: icon.drop, page: customer.orderWaterPage },
      { path: 'orders', label: 'My orders', icon: icon.list, page: customer.myOrdersPage },
      { path: 'addresses', label: 'Addresses', icon: icon.pin, page: customer.addressesPage },
    ],
    routes: [{ path: 'orders/:id', page: customer.trackPage, nav: 'orders' }, { ...receiptRoute, nav: 'orders' }],
  },
  dispatcher: {
    nav: [
      { path: '', label: 'Orders', icon: icon.list, page: staff.queuePage, count: (c) => c.confirm },
      { path: 'customers', label: 'Customers', icon: icon.pin, page: staff.customersPage },
      { path: 'issues', label: 'Problems', icon: icon.alert, page: staff.issuesPage, count: (c) => c.problems },
      { path: 'inventory', label: 'Gallons', icon: icon.box, page: manager.inventoryPage },
      { path: 'schedule', label: 'Driver schedule', icon: icon.calendar, page: staff.schedulePage },
    ],
    routes: [{ path: 'queue', page: staff.queuePage, nav: '' }, ...staffRoutes('')],
  },
  manager: {
    nav: [
      { path: '', label: 'Today', icon: icon.home, page: manager.overviewPage },
      { path: 'queue', label: 'Orders', icon: icon.list, page: staff.queuePage, count: (c) => c.confirm },
      { path: 'customers', label: 'Customers', icon: icon.pin, page: staff.customersPage },
      { path: 'inventory', label: 'Gallons', icon: icon.box, page: manager.inventoryPage },
      { path: 'reports', label: 'Reports', icon: icon.chart, page: manager.reportsPage },
      { path: 'settings', label: 'Settings', icon: icon.cog, page: manager.settingsPage, apart: true },
    ],
    routes: [
      ...staffRoutes('queue'),
      { path: 'issues', page: staff.issuesPage, nav: '' },
      { path: 'team', page: manager.teamPage, nav: 'settings' },
      { path: 'schedule', page: staff.schedulePage, nav: 'settings' },
      { path: 'rules', page: manager.rulesPage, nav: 'settings' },
    ],
  },
  driver: {
    nav: [
      { path: '', label: 'My stops', icon: icon.truck, page: driver.myRunPage },
      { path: 'schedule', label: 'Schedule', icon: icon.calendar, page: staff.schedulePage },
    ],
    routes: [{ path: 'stop/:id', page: driver.stopPage, nav: '' }],
  },
};

const matchRoute = () => {
  const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
  const conf = NAV[me.user.role];
  const candidates = [...conf.nav.filter((n) => !n.group), ...conf.routes];
  const parts = hash.split('/').filter(Boolean);
  for (const r of candidates) {
    const rp = r.path.split('/').filter(Boolean);
    if (rp.length !== parts.length) continue;
    const params = {};
    if (rp.every((seg, i) => (seg.startsWith(':') ? ((params[seg.slice(1)] = decodeURIComponent(parts[i])), true) : seg === parts[i]))) {
      return { page: r.page, params, navPath: r.nav ?? r.path };
    }
  }
  return null;
};

const query = () => new URLSearchParams(location.hash.split('?')[1] ?? '');

/* ---------- what every screen is handed ---------- */
const ctx = {
  get me() { return me; },
  get isManager() { return me.user.role === 'manager'; },
  get isStaff() { return ['manager', 'dispatcher'].includes(me.user.role); },
  query,
  go: (path) => { location.hash = `#/${path}`; },
  refresh: () => renderPage({ keepScroll: true }),
  rerender: () => paint({ keepScroll: true }),
  get data() { return current?.data; },
  get params() { return current?.params ?? {}; },
};

/* ---------- the shell ---------- */
function sidebarCounts() {
  if (!ctx.isStaff) return Promise.resolve({});
  return api('/counts').catch(() => ({}));
}

function renderShell() {
  const conf = NAV[me.user.role];
  const hasBottom = ['customer', 'driver'].includes(me.user.role);
  root.innerHTML = String(html`<a class="skip" href="#sheet" data-act="skipToMain">Skip to main content</a><div class="frame ${hasBottom ? 'has-bottom' : ''}">
    <header class="phone-bar no-print">
      ${mark(22)}<b>Waterbonia</b><span class="spacer"></span>
      <button data-act="openMenu" aria-label="Open menu">${icon.menu}</button>
    </header>
    <aside class="side" id="side">
      <div class="between">
        <a class="brand" href="#/">${mark()}<span><b>Waterbonia</b><span>${me.station.name}</span></span></a>
        <button class="icon-btn side-close" data-act="closeMenu" aria-label="Close menu">${icon.x}</button>
      </div>
      <nav id="nav" aria-label="Main">${navItems(conf.nav, {})}</nav>
      <div class="who">
        <div class="name">${avatar(me.user.full_name)}<div style="min-width:0"><b>${me.user.full_name}</b><span>${ROLE_WORDS[me.user.role]}</span></div></div>
        <div class="who-actions"><button data-act="changePassword">Change password</button><button data-act="signOut">Sign out</button></div>
      </div>
    </aside>
    <div class="sheet-wrap"><main class="sheet" id="sheet" tabindex="-1"></main></div>
    <nav class="bottom-nav no-print" id="bottom-nav" aria-label="Main">${hasBottom ? bottomItems(conf.nav) : ''}</nav>
  </div>`);
  updateCounts();
}

const navItems = (items, counts) => items.map((n) => {
  if (n.group) return html`<div class="nav-group">${n.group}</div>`;
  const c = n.count?.(counts);
  return html`<a class="nav-item ${n.apart ? 'nav-apart' : ''}" href="#/${n.path}" data-nav="${n.path}">${n.icon}<span>${n.label}</span>${c ? html`<span class="count" aria-label="${c} waiting">${c}</span>` : ''}</a>`;
});
const bottomItems = (items) => items.filter((n) => !n.group).map((n) => html`<a href="#/${n.path}" data-nav="${n.path}">${n.icon}<span>${n.label}</span></a>`);

async function updateCounts() {
  const counts = await sidebarCounts();
  const nav = document.getElementById('nav');
  if (!nav) return;
  nav.innerHTML = String(html`${navItems(NAV[me.user.role].nav, counts)}`);
  markCurrentNav();
}

function markCurrentNav() {
  const route = matchRoute();
  const trail = route?.navPath ?? '';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === trail;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

const loadingView = html`<div class="loading" aria-label="Loading"><div class="bar" style="width:220px;height:28px"></div><div class="bar" style="width:40%"></div><div class="bar" style="height:96px;margin-top:24px"></div><div class="bar" style="height:240px"></div></div>`;

function paint({ keepScroll = false } = {}) {
  const sheet = document.getElementById('sheet');
  if (!sheet || !current) return;
  const scrollEl = window.matchMedia('(max-width: 860px)').matches ? document.documentElement : sheet;
  const top = scrollEl.scrollTop;
  const focusKey = document.activeElement?.dataset?.key;
  clearMaps();
  sheet.innerHTML = String(current.page.view(current.data, ctx));
  current.page.after?.(sheet, current.data, ctx);
  if (keepScroll) scrollEl.scrollTop = top; else scrollEl.scrollTop = 0;
  if (focusKey) sheet.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
}

async function renderPage({ keepScroll = false } = {}) {
  if (!me?.user) return; // the sign-in page has no routes
  const route = matchRoute();
  const sheet = document.getElementById('sheet');
  if (!sheet) return;
  if (!route) { location.hash = '#/'; return; }
  const token = ++renderToken;
  const samePage = current?.page === route.page && JSON.stringify(current?.params) === JSON.stringify(route.params);
  if (!samePage || !keepScroll) {
    current = null;
    clearMaps();
    sheet.innerHTML = String(loadingView);
  }
  markCurrentNav();
  document.getElementById('side')?.classList.remove('open');
  try {
    const data = await route.page.load(route.params, ctx);
    if (token !== renderToken) return;
    current = { page: route.page, params: route.params, data };
    document.title = `${route.page.title?.(data) ?? 'Waterbonia'} · Waterbonia`;
    paint({ keepScroll });
    updateCounts();
  } catch (err) {
    if (token !== renderToken) return;
    if (err instanceof ApiError && err.status === 401) return;
    sheet.innerHTML = String(html`<div class="err-block"><span class="grow">Could not load this screen. ${err.message}</span><button class="btn" data-act="retryPage">Retry</button></div>`);
  }
}

/* ---------- live updates ---------- */
let pollTimer = null;
let seenVersion = null;
function stopLive() {
  source?.close();
  clearInterval(pollTimer);
}
function connectLive() {
  stopLive();
  // not every network passes the event stream along, so also look for changes every 10 seconds
  seenVersion = null;
  api('/version').then(({ v }) => { seenVersion ??= v; }).catch(() => {});
  pollTimer = setInterval(async () => {
    if (document.hidden) return;
    try {
      const { v } = await api('/version');
      if (seenVersion !== null && v !== seenVersion) liveRefresh();
      seenVersion = v;
    } catch { /* offline for a moment: the next check will catch up */ }
  }, 10000);
  source = new EventSource('/api/events');
  let timer;
  source.addEventListener('changed', () => {
    clearTimeout(timer);
    timer = setTimeout(liveRefresh, 250);
  });
}
// A refresh never pulls a form out from under someone who is filling it in.
function liveRefresh() {
  const typing = document.activeElement?.matches?.('input, textarea, select');
  if (dialogIsOpen() || typing || current?.page?.live === false) {
    pendingLive = true;
    updateCounts();
    return;
  }
  pendingLive = false;
  renderPage({ keepScroll: true });
}

/* ---------- delegation ---------- */
async function runBusy(el, fn) {
  if (el.getAttribute('aria-busy') === 'true') return;
  el.setAttribute('aria-busy', 'true');
  if ('disabled' in el) el.disabled = true;
  try {
    await fn();
  } finally {
    el.removeAttribute('aria-busy');
    if ('disabled' in el) el.disabled = false;
  }
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  runBusy(el, async () => {
    try { await fn(el, ctx, e); } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      toast(err.message, 'bad');
    }
  });
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el) changes[el.dataset.change]?.(el, ctx, e);
});
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-input]');
  if (el) inputs[el.dataset.input]?.(el, ctx, e);
});
document.addEventListener('submit', async (e) => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const fn = forms[form.dataset.form];
  const errBox = form.querySelector('.form-error');
  if (errBox) errBox.textContent = '';
  const submit = form.querySelector('button:not([type=button])');
  await runBusy(submit ?? form, async () => {
    try { await fn(formValues(form), form, ctx); } catch (err) {
      if (err instanceof ApiError && err.status === 401 && form.dataset.form !== 'signIn') return;
      if (errBox) { errBox.textContent = err.message; errBox.scrollIntoView({ block: 'nearest' }); } else toast(err.message, 'bad');
    }
  });
});
// a small menu closes when you click anywhere else
document.addEventListener('click', (e) => {
  document.querySelectorAll('details.menu[open]').forEach((m) => { if (!m.contains(e.target)) m.open = false; });
});
window.addEventListener('hashchange', () => { pendingLive = false; renderPage(); });
wireDialog(() => { if (pendingLive) liveRefresh(); });
document.addEventListener('focusout', () => { setTimeout(() => { if (pendingLive && !document.activeElement?.matches?.('input, textarea, select')) liveRefresh(); }, 200); });

actions.skipToMain = () => document.getElementById('sheet')?.focus();
actions.openMenu = () => document.getElementById('side').classList.add('open');
actions.closeMenu = () => document.getElementById('side').classList.remove('open');
actions.closeDialog = () => closeDialog();
actions.retryPage = () => renderPage();
actions.print = () => window.print();
actions.signOut = async () => { stopLive(); await post('/auth/logout'); location.hash = ''; boot(); };
actions.changePassword = () => openDialog(html`<form class="dlg" data-form="changePassword">
  <div class="dlg-head"><h2>Change password</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  <div class="field"><label for="pw-cur">Current password</label><span class="pw"><input class="input" id="pw-cur" name="current" type="password" required autocomplete="current-password"><button class="text-btn pw-toggle" type="button" data-act="togglePassword" aria-pressed="false">Show</button></span></div>
  <div class="field"><label for="pw-new">New password</label><span class="pw"><input class="input" id="pw-new" name="next" type="password" required minlength="8" autocomplete="new-password" aria-describedby="pw-h"><button class="text-btn pw-toggle" type="button" data-act="togglePassword" aria-pressed="false">Show</button></span><span class="hint" id="pw-h">At least 8 characters.</span></div>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Change password</button></div>
</form>`);
forms.changePassword = async (v) => { await post('/auth/password', v); closeDialog(); toast('Password changed'); };

/* ---------- sign in ---------- */
let authMode = 'signin';
let demoAccounts = [];

function renderAuth() {
  document.title = `${authMode === 'newPassword' ? 'Choose a password' : authMode === 'register' ? 'Create an account' : 'Sign in'} · Waterbonia`;
  root.innerHTML = String(html`<div class="auth">
    <section class="auth-side">
      <div class="brand" style="padding:0">${mark(32)}<span><b style="font-size:18px">Waterbonia</b><span>${me?.station?.name ?? ''}</span></span></div>
      <div>
        <h1>The right gallon, to the right gate.</h1>
        <p>Order water, track it to your door, and keep every container accounted for, from the refilling station to the customer and back. Delivery is free.</p>
      </div>
      <div class="auth-bottles" aria-hidden="true">
        <figure>${gallon('ROUND', 128)}<figcaption>Round gallon, 20 liters</figcaption></figure>
        <figure>${gallon('SLIM', 128)}<figcaption>Slim with faucet, 20 liters</figcaption></figure>
      </div>
    </section>
    <section class="auth-form-wrap">
      ${authMode === 'newPassword' ? newPasswordForm() : authMode === 'signin' ? signInForm() : registerForm()}
    </section>
  </div>`);
}
const signInForm = () => html`<form class="auth-form" data-form="signIn">
  <h2>Sign in</h2>
  <div class="field"><label for="u">Username</label><input class="input" id="u" name="username" required autocomplete="username" autocapitalize="none"></div>
  <div class="field"><label for="p">Password</label><span class="pw"><input class="input" id="p" name="password" type="password" required autocomplete="current-password"><button class="text-btn pw-toggle" type="button" data-act="togglePassword" aria-pressed="false">Show</button></span></div>
  <p class="form-error" role="alert"></p>
  <button class="btn primary big full">Sign in</button>
  <p class="muted">New customer? <button class="text-btn" type="button" data-act="showRegister">Create an account</button></p>
  ${demoAccounts.length ? html`<div class="stack-s">
    <p class="muted">Try the demo as:</p>
    <div class="demo-list">${demoAccounts.map((d) => html`<button class="demo-row" type="button" data-act="demoLogin" data-user="${d.username}" data-pass="${d.password}"><b>${d.role}</b><span>${d.name}</span></button>`)}</div>
  </div>` : ''}
</form>`;
// shown in place of the app while a password set by the manager is still in use
const newPasswordForm = () => html`<form class="auth-form" data-form="newPassword">
  <h2>Choose your own password</h2>
  <p class="muted">Hello, ${me.user.full_name}. The station set the password you just used. Replace it with one only you know.</p>
  <div class="field"><label for="np-c">Password you were given</label><span class="pw"><input class="input" id="np-c" name="current" type="password" required autocomplete="current-password"><button class="text-btn pw-toggle" type="button" data-act="togglePassword" aria-pressed="false">Show</button></span></div>
  <div class="field"><label for="np-n">New password</label><span class="pw"><input class="input" id="np-n" name="next" type="password" required minlength="8" autocomplete="new-password" aria-describedby="np-h"><button class="text-btn pw-toggle" type="button" data-act="togglePassword" aria-pressed="false">Show</button></span><span class="hint" id="np-h">At least 8 characters.</span></div>
  <p class="form-error" role="alert"></p>
  <button class="btn primary big full">Save and continue</button>
  <p class="muted"><button class="text-btn" type="button" data-act="signOut">Sign out</button></p>
</form>`;
forms.newPassword = async (v) => { await post('/auth/password', v); toast('Password changed'); boot(); };
const registerForm = () => html`<form class="auth-form" data-form="register">
  <h2>Create your account</h2>
  <div class="field"><label for="r-n">Full name</label><input class="input" id="r-n" name="full_name" required maxlength="80" autocomplete="name"></div>
  <div class="field"><label for="r-ph">Mobile number</label><input class="input" id="r-ph" name="phone" type="tel" required maxlength="20" autocomplete="tel" placeholder="0917 555 0123"></div>
  <div class="field"><label for="r-u">Username</label><input class="input" id="r-u" name="username" required minlength="3" maxlength="40" autocapitalize="none" autocomplete="username"></div>
  <div class="field"><label for="r-p">Password</label><span class="pw"><input class="input" id="r-p" name="password" type="password" required minlength="8" autocomplete="new-password" aria-describedby="r-p-h"><button class="text-btn pw-toggle" type="button" data-act="togglePassword" aria-pressed="false">Show</button></span><span class="hint" id="r-p-h">At least 8 characters.</span></div>
  <p class="form-error" role="alert"></p>
  <button class="btn primary big full">Create account</button>
  <p class="muted">Already have one? <button class="text-btn" type="button" data-act="showSignIn">Sign in</button></p>
</form>`;
actions.togglePassword = (el) => {
  const input = el.parentElement.querySelector('input');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  el.textContent = show ? 'Hide' : 'Show';
  el.setAttribute('aria-pressed', String(show));
  input.focus();
};
actions.showRegister = () => { authMode = 'register'; renderAuth(); };
actions.showSignIn = () => { authMode = 'signin'; renderAuth(); };
actions.demoLogin = async (el) => { await post('/auth/login', { username: el.dataset.user, password: el.dataset.pass }); boot(); };
forms.signIn = async (v) => { await post('/auth/login', v); boot(); };
forms.register = async (v) => { await post('/auth/register', v); boot(); };

async function boot() {
  current = null;
  closeDialog();
  try {
    me = await api('/me');
  } catch (err) {
    root.innerHTML = String(html`<div class="err-block" style="margin:24px"><span class="grow">${err.message}</span><button class="btn" data-act="retryBoot">Retry</button></div>`);
    return;
  }
  if (!me.user) {
    demoAccounts = await api('/demo-accounts').catch(() => []);
    authMode = 'signin';
    renderAuth();
    return;
  }
  if (me.user.must_change) {
    authMode = 'newPassword';
    renderAuth();
    return;
  }
  await loadGeo();
  setStation(me.station);
  renderShell();
  connectLive();
  await renderPage();
}
actions.retryBoot = () => boot();
setSignedOutHandler(() => { stopLive(); boot(); });

boot();
