/* global Calc */
'use strict';

const state = {
  data: { orders: [], settings: {} },
  view: 'open',
  openStatus: 'all',
  openQ: '',
  filters: { q: '', year: 'all', status: 'all', distributor: 'all', openOnly: false },
  sort: { key: 'dateOrdered', dir: -1 },
  custQ: '',
  dash: { mode: 'all', key: null },
};
const S = () => state.data.settings;
const showProfit = () => S().showProfit !== false;
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d) => { if (!d) return ''; const [y, m, dd] = d.split('-'); return `${+m}/${+dd}/${y}`; };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const newId = () => 'o-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

let saveTimer;
function persist() {
  $('#save-state').textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await window.api.save(state.data); $('#save-state').textContent = 'All changes saved'; }
    catch (e) { $('#save-state').textContent = 'Save failed!'; alert('Could not save: ' + e.message); }
  }, 250);
}

// ---------- derived ----------
function years() {
  return [...new Set(state.data.orders.map(Calc.yearOf).filter(Boolean))].sort((a, b) => b - a);
}
function filteredOrders() {
  const f = state.filters; const q = f.q.trim().toLowerCase();
  return state.data.orders.filter((o) => {
    if (f.year !== 'all' && String(Calc.yearOf(o)) !== f.year) return false;
    if (f.status !== 'all' && o.status !== f.status) return false;
    if (f.distributor !== 'all' && o.distributor !== f.distributor) return false;
    if (f.openOnly && ['Installed', 'Sold', 'Declined'].includes(o.status)) return false;
    if (q) {
      const hay = [o.customer, o.phone, o.part, o.partNumber, o.distributor, o.orderNumber, o.notes, o.enteredBy].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
const COLS = [
  ['customer', 'Customer'], ['phone', 'Phone'], ['qty', 'Qty', 'num'], ['part', 'Part name'], ['distributor', 'Distributor'],
  ['partNumber', 'Part #'], ['cost', 'Cost', 'num'], ['shipping', 'Shipping', 'num'], ['price', 'Price', 'num'], ['deposit', 'Deposit', 'num'],
  ['dateOrdered', 'Date ordered'], ['enteredBy', 'Entered by'], ['shippedTo', 'Shipped to'], ['status', 'Status'], ['orderNumber', 'Order #'],
  ['balance', 'Balance due', 'num'], ['age', 'Age (days)', 'num'],
];
function sortVal(o, k) {
  if (k === 'profit') return Calc.profit(o);
  if (k === 'balance') return Calc.balanceDue(o);
  if (k === 'age') return Calc.orderAge(o) ?? -1;
  const v = o[k];
  return typeof v === 'string' ? v.toLowerCase() : (v ?? '');
}

function updateAttnCount() {
  const n = todayItems().filter((it) => it.tone !== 'muted').length;
  $('#attn-count').textContent = n ? String(n) : '';
}

// ---------- views ----------
function render() {
  document.querySelectorAll('.nav').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
  const main = $('#main');
  ({ open: renderOpen, today: renderToday, weather: renderWeather, orders: renderOrders, customers: renderCustomers, dashboard: renderDashboard, settings: renderSettings })[state.view](main);
  updateAttnCount();
  const wn = wxHeadsUp().filter((x) => ['alert', 'freeze'].includes(x.tone)).length;
  $('#wx-pill').textContent = wn ? String(wn) : '';
  const nOpen = openOrdersList().length;
  $('#open-count').textContent = nOpen ? String(nOpen) : '';
}

// ---------- open orders (home) ----------
const CLOSED = ['Installed', 'Sold', 'Declined'];
const openOrdersList = () => state.data.orders.filter((o) => !CLOSED.includes(o.status));
const stCls = (st) => 'st-' + String(st || '').replace(/\s+/g, '-');
const NEXT = {
  Ordered: [['Arrived', 'Mark arrived']],
  Arrived: [['Called customer', 'Customer called']],
  'Called customer': [['Installed', 'Installed'], ['Sold', 'Picked up / sold']],
  'On-hold': [['Ordered', 'Back to ordered']],
};

const STEPS = ['Ordered', 'Arrived', 'Called customer', 'Done'];
let formDirty = false;
const leaveOk = () => !formDirty || confirm('You have unsaved changes on this order. Leave without saving?');

function renderOpen(main) {
  const all = openOrdersList();
  const q = state.openQ.trim().toLowerCase();
  const counts = {};
  for (const o of all) counts[o.status] = (counts[o.status] || 0) + 1;
  const shown = all.filter((o) => (state.openStatus === 'all' || o.status === state.openStatus)
    && (!q || [o.customer, o.phone, o.part, o.partNumber, o.orderNumber].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => (Calc.orderAge(b) ?? -1) - (Calc.orderAge(a) ?? -1));
  if (state.openSel !== 'new' && !state.data.orders.some((o) => o.id === state.openSel)) state.openSel = null;
  if (!state.openSel && shown.length) state.openSel = shown[0].id;
  const chip = (val, label, n) => `<button class="chip ${state.openStatus === val ? 'on' : ''}" data-st="${esc(val)}">${esc(label)} <span>${n}</span></button>`;
  const stale = S().staleDays;
  main.innerHTML = `
    <div class="page-head">
      <h1>Open orders</h1>
      <button class="btn primary big" id="new-order">+ New order</button>
    </div>
    <div class="toolbar roomy">
      ${chip('all', 'All', all.length)}
      ${S().statuses.filter((st) => !CLOSED.includes(st)).map((st) => chip(st, st, counts[st] || 0)).join('')}
      <span style="flex:1"></span>
      <input type="search" id="oq" placeholder="Search" value="${esc(state.openQ)}">
    </div>
    <div class="split">
      <div class="olist">${shown.map((o) => {
        const age = Calc.orderAge(o);
        const late = o.status === 'Ordered' && age > stale;
        return `<button class="orow ${o.id === state.openSel ? 'sel' : ''}" data-id="${esc(o.id)}">
          <span class="orow-top"><b>${esc(Calc.titleCase(o.customer))}</b>${age != null ? `<span class="${late ? 'warn' : 'muted'} small">${age} d</span>` : ''}</span>
          <span class="orow-sub"><span class="muted">${esc(o.qty > 1 ? o.qty + ' × ' : '')}${esc(o.part)}</span><span class="badge ${stCls(o.status)}">${esc(o.status)}</span></span>
        </button>`;
      }).join('') || `<div class="olist-empty">${all.length ? 'No open orders match.' : 'No open orders. Nice work.'}</div>`}</div>
      <div class="odetail" id="odetail">${state.openSel ? '' : '<div class="empty">Pick an order on the left</div>'}</div>
    </div>`;
  $('#new-order').onclick = () => { if (!leaveOk()) return; formDirty = false; state.openSel = 'new'; render(); };
  main.querySelectorAll('.chip').forEach((b) => b.onclick = () => { if (!leaveOk()) return; formDirty = false; state.openStatus = b.dataset.st; state.openSel = null; render(); });
  $('#oq').oninput = (e) => {
    state.openQ = e.target.value;
    if (!formDirty) { rerenderKeepFocus('#oq'); return; }
    const q2 = state.openQ.trim().toLowerCase(); // keep unsaved edits: just hide rows
    main.querySelectorAll('.orow').forEach((r) => { const o = state.data.orders.find((x) => x.id === r.dataset.id);
      r.style.display = !q2 || [o.customer, o.phone, o.part, o.partNumber, o.orderNumber].join(' ').toLowerCase().includes(q2) ? '' : 'none'; });
  };
  main.querySelectorAll('.orow').forEach((el) => el.onclick = () => {
    if (el.dataset.id === state.openSel) return;
    if (!leaveOk()) return; formDirty = false; state.openSel = el.dataset.id; render();
  });
  if (state.openSel === 'new') openOrder(null, state.openPrefill || null, $('#odetail'));
  else if (state.openSel) openOrder(state.openSel, null, $('#odetail'));
  state.openPrefill = null;
}

// Jump to an order: open orders show in the Open orders page, closed ones in a pop-up.
function goToOrder(id) {
  const o = state.data.orders.find((x) => x.id === id);
  if (o && !CLOSED.includes(o.status)) { state.view = 'open'; state.openStatus = 'all'; state.openQ = ''; state.openSel = id; render(); }
  else openOrder(id);
}

// ---------- weather ----------
const wx = { data: null, at: 0, err: '', loading: false };
const WX_ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  partly: '<path d="M8 3.5v1.5M3.5 8H2M4.8 4.8l1 1M12.5 5.5l-1 1"/><path d="M5.5 11a3 3 0 0 1 5.6-1.6"/><path d="M8 20h9a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.5A3.3 3.3 0 0 0 8 20z"/>',
  cloud: '<path d="M7 19h10a4.5 4.5 0 0 0 .4-9 6 6 0 0 0-11.6 2A3.5 3.5 0 0 0 7 19z"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 2A3.2 3.2 0 0 0 7 15z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
  storm: '<path d="M7 14h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 2A3.2 3.2 0 0 0 7 14z"/><path d="M12 14l-2 4h3l-2 4"/>',
  snow: '<path d="M7 14h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 2A3.2 3.2 0 0 0 7 14z"/><path d="M8 18h.01M12 20h.01M16 18h.01M10 22h.01M14 22h.01"/>',
  fog: '<path d="M4 9h16M3 13h18M5 17h14"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>',
};
function wxKind(p) {
  const t = (p.short || '').toLowerCase();
  if (/thunder|t-storm/.test(t)) return 'storm';
  if (/snow|sleet|ice|flurr|freezing/.test(t)) return 'snow';
  if (/rain|shower|drizzle/.test(t)) return 'rain';
  if (/fog|haze|smoke/.test(t)) return 'fog';
  if (/partly|mostly sunny|mostly clear/.test(t)) return p.day === false ? 'moon' : 'partly';
  if (/cloud|overcast/.test(t)) return 'cloud';
  if (/wind|breez/.test(t)) return 'wind';
  return p.day === false ? 'moon' : 'sun';
}
const wxIcon = (p, cls = '') => `<svg class="wx-ico ${cls} wx-${wxKind(p)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WX_ICONS[wxKind(p)]}</svg>`;
const windMax = (w) => Math.max(0, ...String(w || '').match(/\d+/g)?.map(Number) || [0]);
const hourLbl = (iso) => { const d = new Date(iso); const h = d.getHours(); return h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`; };

function loadWeather(force) {
  const loc = S().weather;
  if (!loc || loc.lat == null || !window.api.weather) return;
  if (wx.loading || (!force && wx.data && Date.now() - wx.at < 30 * 60 * 1000)) return;
  wx.loading = true; wx.err = '';
  window.api.weather(loc.lat, loc.lon).then((d) => { wx.data = d; wx.at = Date.now(); })
    .catch((e) => { wx.err = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); })
    .finally(() => { wx.loading = false; if (['today', 'weather'].includes(state.view) && !formDirty) render(); });
}

// Things a pool/spa coordinator should plan around in the next few days.
function wxHeadsUp() {
  const out = [];
  if (!wx.data) return out;
  for (const a of wx.data.alerts) out.push({ tone: 'alert', text: a.event, sub: a.headline || '' });
  for (const p of wx.data.periods.slice(0, 8)) {
    if (!p.day && p.temp <= 32) out.push({ tone: 'freeze', text: `${p.name}: freezing, low ${p.temp}°`, sub: 'Check freeze protection on pools and spas, especially any without power.' });
    else if (!p.day && p.temp <= 36) out.push({ tone: 'cold', text: `${p.name}: near freezing, low ${p.temp}°`, sub: 'Possible frost.' });
    if (p.pop != null && p.pop >= 60) out.push({ tone: 'rain', text: `${p.name}: ${p.pop}% chance of ${/thunder/i.test(p.short) ? 'storms' : /snow/i.test(p.short) ? 'snow' : 'rain'}`, sub: p.short });
    if (windMax(p.wind) >= 25) out.push({ tone: 'wind', text: `${p.name}: wind up to ${windMax(p.wind)} mph`, sub: 'Cover removals and outdoor work may be tough.' });
    if (p.day && p.temp >= 95) out.push({ tone: 'heat', text: `${p.name}: high of ${p.temp}°`, sub: 'Heat: plan outdoor work early.' });
  }
  return out;
}

function wxSummaryCard() {
  const loc = S().weather;
  if (!loc) return '';
  if (!wx.data) return `<section class="panel wx-card"><div class="section-title">Weather</div><div class="muted small">${wx.err ? 'Weather unavailable: ' + esc(wx.err) : 'Loading the forecast…'}</div></section>`;
  const now = wx.data.hourly[0] || wx.data.periods[0];
  const next = wx.data.periods.slice(0, 2);
  const heads = wxHeadsUp().slice(0, 3);
  return `<section class="panel wx-card"><div class="section-title" style="justify-content:space-between">Weather <button class="link" id="wx-more">7-day →</button></div>
    <div class="wx-now">${wxIcon(now, 'big')}<div><div class="wx-temp">${now.temp}°</div><div class="muted small">${esc(now.short)}</div></div>
      <div class="wx-next">${next.map((p) => `<div><span class="muted small">${esc(p.name)}</span><b>${p.day ? 'High' : 'Low'} ${p.temp}°</b>${p.pop ? `<span class="small wx-pop">${p.pop}% precip</span>` : ''}</div>`).join('')}</div></div>
    ${heads.map((h) => `<div class="wx-chip ${h.tone}">${esc(h.text)}</div>`).join('')}
    <div class="wx-strip">${wxDays().slice(0, 5).map((x) => { const p = x.day || x.night; return `<div><span class="muted small">${esc(shortDay(p))}</span>${wxIcon(p)}<span class="small"><b>${x.day ? x.day.temp + '°' : ''}</b> <span class="muted">${x.night ? x.night.temp + '°' : ''}</span></span></div>`; }).join('')}</div>
  </section>`;
}

function wxDays() {
  const days = [];
  if (wx.data) for (const p of wx.data.periods) {
    const last = days[days.length - 1];
    if (!p.day && last && !last.night && last.day) last.night = p; else days.push(p.day ? { day: p } : { night: p });
  }
  return days;
}
const shortDay = (p) => (/tonight|this afternoon|today|this morning/i.test(p.name) ? 'Today' : p.name.replace(/ Night$/, '').slice(0, 3));
const clockText = () => new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function renderWeather(main) {
  const loc = S().weather;
  loadWeather();
  const d = wx.data;
  const heads = wxHeadsUp();
  const days = wxDays();
  const updated = d && d.updated ? new Date(d.updated).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  main.innerHTML = `<div class="page-head"><div><h1>Weather</h1><div class="muted">${esc((d && d.place) || (loc && loc.label) || '')}${updated ? ` · National Weather Service, updated ${esc(updated)}` : ''}</div></div>
      <button class="btn" id="wx-refresh">${wx.loading ? 'Refreshing…' : 'Refresh'}</button></div>
    ${!d ? `<div class="empty">${wx.err ? 'Could not load the forecast: ' + esc(wx.err) : 'Loading the forecast…'}</div>` : `
    ${d.alerts.map((a) => `<div class="wx-alert"><b>${esc(a.event)}</b><div>${esc(a.headline || '')}</div>${a.desc ? `<details><summary>Details</summary><p>${esc(a.desc)}</p>${a.instruction ? `<p>${esc(a.instruction)}</p>` : ''}</details>` : ''}</div>`).join('')}
    ${heads.filter((h) => h.tone !== 'alert').length ? `<div class="panel wx-heads"><div class="section-title">Heads up</div>${heads.filter((h) => h.tone !== 'alert').map((h) => `<div class="wx-head ${h.tone}"><span class="dot"></span><div><b>${esc(h.text)}</b><div class="muted small">${esc(h.sub)}</div></div></div>`).join('')}</div>` : ''}
    <div class="section-title" style="margin-top:22px">Next 12 hours</div>
    <div class="wx-hours">${d.hourly.slice(0, 12).map((h) => `<div class="wx-hour"><span class="muted small">${hourLbl(h.start)}</span>${wxIcon(h)}<b>${h.temp}°</b><span class="small wx-pop">${h.pop ? h.pop + '%' : ''}</span></div>`).join('')}</div>
    <div class="section-title" style="margin-top:26px">7 days</div>
    <div class="wx-days">${days.map((x) => { const p = x.day || x.night; return `<div class="wx-day">
      <div class="wx-day-name">${esc(x.day ? x.day.name : x.night.name)}</div>${wxIcon(p, 'mid')}
      <div class="wx-hilo">${x.day ? `<b>${x.day.temp}°</b>` : ''}${x.night ? `<span class="muted">${x.night.temp}°</span>` : ''}</div>
      <div class="small">${esc(p.short)}</div>
      <div class="small muted">${Math.max(x.day?.pop || 0, x.night?.pop || 0) ? `${Math.max(x.day?.pop || 0, x.night?.pop || 0)}% precip · ` : ''}${esc(p.wind)}</div></div>`; }).join('')}</div>`}`;
  $('#wx-refresh').onclick = () => { loadWeather(true); render(); };
}

// ---------- today ----------
function todayItems() {
  const s = S(); const os = state.data.orders;
  const age = (o) => Calc.orderAge(o) ?? 0;
  const name = (o) => Calc.titleCase(o.customer);
  const isOpen = (o) => !CLOSED.includes(o.status);
  const items = [];
  // Weather lives in the line under the date; only the freeze warning is a real to-do.
  const fz = wxHeadsUp().find((x) => x.tone === 'freeze');
  if (fz) items.push({ tone: 'warn', view: 'weather', title: 'Check freeze protection', sub: `${fz.text}. Especially pools and spas without power.`, btn: 'Forecast' });
  os.filter((o) => o.status === 'Ordered' && age(o) > s.staleDays).sort((a, b) => age(b) - age(a)).forEach((o) => items.push({ o, tone: 'warn',
    title: `Check on ${name(o)}'s ${o.part}`, sub: `${[o.distributor, o.orderNumber && '#' + o.orderNumber].filter(Boolean).join(' ')} · ordered ${age(o)} days ago`,
    btn: 'Mark arrived', act: () => setStatus(o, 'Arrived') }));
  items.push(...jobTodos());
  os.filter((o) => o.status === 'Arrived').forEach((o) => items.push({ o, tone: 'go',
    title: `Call ${name(o)}: ${o.part} is in`, sub: o.phone || 'No phone number on file', btn: 'Called', act: () => setStatus(o, 'Called customer') }));
  os.filter((o) => ['Installed', 'Sold'].includes(o.status) && Calc.balanceDue(o) > 0.004).forEach((o) => items.push({ o, tone: 'warn',
    title: `Collect ${money(Calc.balanceDue(o))} from ${name(o)}`, sub: `${o.part} · ${o.status.toLowerCase()}`, btn: 'Mark paid',
    act: () => { o.paidInFull = true; o.updatedAt = new Date().toISOString(); persist(); render(); toast(`${name(o)} marked paid`); } }));
  os.filter((o) => o.status === 'On-hold').forEach((o) => items.push({ o, tone: 'info',
    title: `Decide on ${name(o)}'s ${o.part}`, sub: 'On hold', btn: 'Open' }));
  os.filter((o) => isOpen(o) && o.status !== 'On-hold' && !Calc.num(o.price)).forEach((o) => items.push({ o, tone: 'info',
    title: `Price ${name(o)}'s ${o.part}`, sub: 'No price entered yet', btn: 'Open' }));
  os.filter((o) => isOpen(o) && !o.dateOrdered).forEach((o) => items.push({ o, tone: 'muted',
    title: `Add the order date for ${name(o)}'s ${o.part}`, sub: 'Needed to track how long it has been', btn: 'Open' }));
  const noPhone = os.filter((o) => isOpen(o) && !o.phone);
  const seen = new Set();
  const np = noPhone.filter((o) => { const k = Calc.normName(o.customer); if (seen.has(k)) return false; seen.add(k); return true; });
  if (np.length === 1) items.push({ o: np[0], tone: 'muted', title: `Add a phone number for ${name(np[0])}`, sub: np[0].part, btn: 'Open' });
  else if (np.length > 1) items.push({ o: np[0], tone: 'muted', title: `Add phone numbers for ${np.length} customers`,
    sub: np.map(name).join(', '), btn: 'Start' });
  return items;
}
function setStatus(o, st) {
  if (st === 'Installed' && !o.installedBy) { openOrder(o.id, { status: 'Installed' }); return; }
  if (['Arrived', 'Called customer'].includes(st) && !o.dateReceived) o.dateReceived = todayISO();
  if (['Installed', 'Sold'].includes(st) && !o.dateDone) o.dateDone = todayISO();
  o.status = st; o.updatedAt = new Date().toISOString();
  persist(); render(); toast(`${Calc.titleCase(o.customer)}: ${o.part} → ${st}`);
}

function renderToday(main) {
  const items = todayItems();
  const st = Calc.stats(state.data.orders);
  const open = openOrdersList();
  const waiting = open.filter((o) => o.status === 'Ordered').sort((a, b) => (Calc.orderAge(b) ?? 0) - (Calc.orderAge(a) ?? 0));
  const d = new Date();
  const dateLbl = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  main.innerHTML = `
    <div class="page-head">
      <div><h1>Today</h1>
        <div class="muted today-date">${esc(dateLbl)} · <span class="clock">${esc(clockText())}</span></div></div>
      <div class="head-actions"><input type="search" id="tq" class="big-search" placeholder="Find a customer, part or order #">
        <button class="btn primary big" id="new-order">+ New order</button></div>
    </div>
    ${wxLine()}
    <div class="cards three">
      <div class="card"><div class="label">Open orders</div><div class="value">${open.length}</div></div>
      <div class="card"><div class="label">Owed by customers</div><div class="value">${money(st.outstanding)}</div></div>
      <div class="card"><div class="label">Deposits held</div><div class="value">${money(st.depositsHeld)}</div></div>
    </div>
    ${jobsStrip()}
    <div class="today-grid">
      <section class="panel todo"><div class="section-title">To do <span class="count">${items.length}</span></div>
        ${items.map((it, i) => `<div class="todo-row" data-i="${i}"><span class="dot ${it.tone}"></span>
          <div class="todo-text"><div class="todo-title">${esc(it.title)}</div><div class="muted small">${esc(it.sub)}</div></div>
          <button class="btn small-btn" data-act="${i}">${esc(it.btn)}</button></div>`).join('') || '<div class="all-clear">All clear</div>'}
      </section>
      <div class="today-side">
      <section class="panel"><div class="section-title" style="justify-content:space-between">Waiting on parts <button class="link" id="all-open">All open →</button></div>
        ${waiting.map((o) => `<div class="wait-row" data-id="${esc(o.id)}"><span><b>${esc(Calc.titleCase(o.customer))}</b> <span class="muted">· ${esc(o.part)}</span></span>
          <span class="${(Calc.orderAge(o) ?? 0) > S().staleDays ? 'warn' : 'muted'}">${Calc.orderAge(o) ?? ''} d</span></div>`).join('') || '<div class="muted small">Nothing on order.</div>'}
      </section></div>
    </div>
    <div id="tq-results"></div>`;
  loadWeather();
  if ($('#wx-more')) $('#wx-more').onclick = () => { state.view = 'weather'; render(); };
  bindJobsStrip(main);
  $('#new-order').onclick = () => { state.view = 'open'; state.openSel = 'new'; render(); };
  $('#all-open').onclick = () => { state.view = 'open'; render(); };
  main.querySelectorAll('.wait-row').forEach((el) => el.onclick = () => goToOrder(el.dataset.id));
  const openItem = (it) => (it.view ? (state.view = it.view, render()) : goToOrder(it.o.id));
  main.querySelectorAll('.todo-row').forEach((el) => el.onclick = () => openItem(items[el.dataset.i]));
  main.querySelectorAll('[data-act]').forEach((b) => b.onclick = (e) => {
    e.stopPropagation(); const it = items[b.dataset.act];
    if (it.act) it.act(); else openItem(it);
  });
  $('#tq').onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    state.filters = { q: e.target.value, year: 'all', status: 'all', distributor: 'all', openOnly: false };
    state.view = 'orders'; render(); const q = $('#q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  };
}

function rowHtml(o) {
  const p = Calc.profit(o), b = Calc.balanceDue(o), a = Calc.orderAge(o);
  const stale = o.status === 'Ordered' && a > S().staleDays;
  const statuses = S().statuses.includes(o.status) || !o.status ? S().statuses : [o.status, ...S().statuses];
  return `<tr data-id="${esc(o.id)}">
    <td>${esc(o.customer)}</td><td>${esc(o.phone)}</td><td class="num">${esc(o.qty)}</td><td>${esc(o.part)}</td>
    <td>${esc(o.distributor)}</td><td>${esc(o.partNumber)}</td><td class="num">${money(o.cost)}</td><td class="num">${money(o.shipping)}</td>
    <td class="num">${money(o.price)}${o.priceOverride ? ' <span class="muted small" title="Price entered by hand">✎</span>' : ''}</td>
    <td class="num">${money(o.deposit)}</td><td>${fmtDate(o.dateOrdered)}</td><td>${esc(o.enteredBy)}</td><td>${esc(o.shippedTo)}</td>
    <td><select class="status st-${esc(String(o.status).replace(/\s+/g, "-"))}" data-id="${esc(o.id)}">${statuses.map((s) => `<option ${s === o.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></td>
    <td>${esc(o.orderNumber)}</td>
    <td class="num">${o.paidInFull ? '<span class="pos small">Paid</span>' : money(b)}</td>
    <td class="num ${stale ? 'warn' : ''}">${a ?? ''}</td></tr>`;
}

function renderOrders(main) {
  const f = state.filters; const s = S();
  const rows = filteredOrders().sort((a, b) => {
    const x = sortVal(a, state.sort.key), y = sortVal(b, state.sort.key);
    return (x > y ? 1 : x < y ? -1 : 0) * state.sort.dir;
  });
  const live = rows.filter((o) => o.status !== 'Declined');
  const tot = (fn) => live.reduce((t, o) => t + fn(o), 0);
  main.innerHTML = `
    <div class="page-head"><h1>All orders</h1></div>
    <div class="toolbar">
      <button class="btn primary" id="new-order">+ New order</button>
      <input type="search" id="q" placeholder="Search customer, phone, part, order #…" value="${esc(f.q)}">
      <select id="f-year"><option value="all">All years</option>${years().map((y) => `<option ${String(y) === f.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
      <select id="f-status"><option value="all">All statuses</option>${s.statuses.map((x) => `<option ${x === f.status ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <select id="f-dist"><option value="all">All distributors</option>${s.distributors.map((x) => `<option ${x === f.distributor ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
      <label class="small"><input type="checkbox" id="f-open" ${f.openOnly ? 'checked' : ''}> Open orders only</label>
      <span style="flex:1"></span>
      <button class="btn" id="export">Export CSV</button>
    </div>
    <div class="table-wrap" style="max-height:calc(100vh - 140px)">
      <table>
        <thead><tr>${COLS.map(([k, l, c]) => `<th data-k="${k}" class="${c || ''}">${l}${state.sort.key === k ? (state.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
        <tbody>${rows.map(rowHtml).join('') || `<tr><td colspan="${COLS.length}" class="muted">No orders match.</td></tr>`}</tbody>
        <tfoot><tr><td colspan="8">${rows.length} orders${rows.length !== live.length ? ` (${rows.length - live.length} declined, left out of totals)` : ''}</td>
          <td class="num">${money(tot((o) => Calc.num(o.price)))}</td><td class="num">${money(tot((o) => Calc.num(o.deposit)))}</td>
          <td colspan="5"></td><td class="num">${money(tot(Calc.balanceDue))}</td><td></td></tr></tfoot>
      </table>
    </div>`;
  $('#new-order').onclick = () => openOrder(null);
  $('#q').oninput = (e) => { f.q = e.target.value; rerenderKeepFocus('#q'); };
  $('#f-year').onchange = (e) => { f.year = e.target.value; render(); };
  $('#f-status').onchange = (e) => { f.status = e.target.value; render(); };
  $('#f-dist').onchange = (e) => { f.distributor = e.target.value; render(); };
  $('#f-open').onchange = (e) => { f.openOnly = e.target.checked; render(); };
  $('#export').onclick = () => exportCsv(rows);
  main.querySelectorAll('th[data-k]').forEach((th) => th.onclick = () => {
    const k = th.dataset.k; state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : 1 }; render();
  });
  bindRows(main);
}

function bindRows(el) {
  el.querySelectorAll('tbody tr[data-id]').forEach((tr) => tr.onclick = (e) => {
    if (e.target.tagName === 'SELECT' || e.target.tagName === 'OPTION') return;
    openOrder(tr.dataset.id);
  });
  el.querySelectorAll('select.status').forEach((sel) => {
    sel.onclick = (e) => e.stopPropagation();
    sel.onchange = () => {
      const o = state.data.orders.find((x) => x.id === sel.dataset.id);
      if (sel.value === 'Installed' && !o.installedBy) { const v = sel.value; sel.value = o.status; openOrder(o.id, { status: v }); return; }
      if (['Arrived', 'Called customer'].includes(sel.value) && !o.dateReceived) o.dateReceived = todayISO();
      if (['Installed', 'Sold'].includes(sel.value) && !o.dateDone) o.dateDone = todayISO();
      o.status = sel.value; o.updatedAt = new Date().toISOString();
      persist(); render(); toast(`${o.customer}: ${o.status}`);
    };
  });
}

function rerenderKeepFocus(sel) {
  const el = $(sel); const pos = el.selectionStart; render();
  const n = $(sel); n.focus(); n.setSelectionRange(pos, pos);
}

function smallTable(orders, cols = ['customer', 'phone', 'part', 'status', 'price', 'balance', 'age']) {
  const C = Object.fromEntries(COLS.map(([k, l, c]) => [k, [l, c]]));
  C.profit = ['Profit', 'num'];
  const cell = (o, k) => {
    if (k === 'price') return money(o.price);
    if (k === 'balance') return money(Calc.balanceDue(o));
    if (k === 'profit') return money(Calc.profit(o));
    if (k === 'age') return Calc.orderAge(o) ?? '';
    if (k === 'dateOrdered') return fmtDate(o.dateOrdered);
    if (k === 'status') return `<select class="status st-${esc(String(o.status).replace(/\s+/g, "-"))}" data-id="${esc(o.id)}">${S().statuses.map((s) => `<option ${s === o.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>`;
    return esc(o[k]);
  };
  return `<div class="table-wrap"><table><thead><tr>${cols.map((k) => `<th class="${C[k][1] || ''}">${C[k][0]}</th>`).join('')}</tr></thead>
    <tbody>${orders.map((o) => `<tr data-id="${esc(o.id)}">${cols.map((k) => `<td class="${C[k][1] || ''}">${cell(o, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function renderCustomers(main) {
  const q = state.custQ.toLowerCase();
  const map = new Map();
  const get = (k) => { if (!map.has(k)) map.set(k, { name: Calc.titleCase(k), phones: new Set(), orders: [], jobs: [], addr: '' }); return map.get(k); };
  for (const o of state.data.orders) {
    const k = custKey(o.customer); if (!k) continue;
    const c = get(k); if (o.phone) c.phones.add(o.phone); c.orders.push(o);
  }
  for (const j of state.data.jobs || []) {
    const k = custKey(j.customer); if (!k) continue;
    const c = get(k); if (j.phone) c.phones.add(j.phone); c.jobs.push(j); if (j.address) c.addr = [j.address, j.city].filter(Boolean).join(', ');
  }
  for (const k of Object.keys(state.data.customerNotes || {})) if (customerNotes(k).length) get(k);
  const list = [...map.values()].filter((c) => !q || c.name.toLowerCase().includes(q) || [...c.phones].join(' ').includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const sel = state.selCustomer && map.get(state.selCustomer);
  main.innerHTML = `<div class="page-head"><h1>Customers</h1></div>
    <div class="grid2" style="grid-template-columns:320px 1fr">
      <div class="panel" style="padding:0;max-height:calc(100vh - 110px);overflow:auto">
        <div style="padding:10px"><input type="search" id="cq" placeholder="Search name or phone" value="${esc(state.custQ)}" style="width:100%"></div>
        ${list.map((c) => {
          const bal = c.orders.reduce((t, o) => t + Calc.balanceDue(o), 0);
          const bits = [c.orders.length && `${c.orders.length} part${c.orders.length > 1 ? 's' : ''}`, c.jobs.length && `${c.jobs.length} visit${c.jobs.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
          return `<div class="list-item ${state.selCustomer === Calc.normName(c.name) ? 'on' : ''}" data-k="${esc(Calc.normName(c.name))}"><b>${esc(c.name)}</b>
            <div class="small muted">${esc([...c.phones][0] || 'no phone')}${bits ? ' · ' + bits : ''}${bal > 0.004 ? ` · <span class="warn">owes ${money(bal)}</span>` : ''}</div></div>`;
        }).join('')}
      </div>
      <div>${sel ? customerDetail(sel) : '<div class="empty">Select a customer</div>'}</div>
    </div>`;
  $('#cq').oninput = (e) => { state.custQ = e.target.value; rerenderKeepFocus('#cq'); };
  main.querySelectorAll('.list-item').forEach((el) => el.onclick = () => { state.selCustomer = el.dataset.k; render(); });
  const n = $('#new-for-cust'); if (n) n.onclick = () => openOrder(null, { customer: sel.name, phone: [...sel.phones][0] || '' });
  if (sel) bindTimeline(main, state.selCustomer);
  bindRows(main);
}
function customerDetail(c) {
  const live = c.orders.filter((o) => o.status !== 'Declined');
  const sum = (f) => live.reduce((t, o) => t + f(o), 0);
  const k = Calc.normName(c.name);
  const lastVisit = c.jobs.map((j) => j.date).filter((d) => d <= todayISO()).sort().pop();
  return `<div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:16px">
      <div><h1 style="margin:0">${esc(c.name)}</h1><div class="muted">${esc([[...c.phones].join(', ') || 'No phone on file', c.addr].filter(Boolean).join(' · '))}</div></div>
      <button class="btn primary" id="new-for-cust">+ New order</button></div>
    <div class="summary"><div>Parts ordered<b>${c.orders.length}</b></div><div>Revenue<b>${money(sum((o) => Calc.num(o.price)))}</b></div>
      <div>RB visits<b>${c.jobs.length}</b></div><div>Last visit<b>${lastVisit ? fmtDate(lastVisit) : '—'}</b></div></div></div>
    <h2>Timeline</h2>${timelineHtml(c, k)}
    ${c.orders.length ? `<h2>Orders</h2>${smallTable(c.orders.slice().sort((a, b) => (b.dateOrdered || '').localeCompare(a.dateOrdered || '')),
      ['part', 'dateOrdered', 'status', 'price', 'balance'])}` : ''}`;
}

// ---------- dashboard periods ----------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function periodKey(mode, o) {
  if (mode === 'year') { const y = Calc.yearOf(o); return y ? String(y) : null; }
  if (!o.dateOrdered) return null;
  const y = o.dateOrdered.slice(0, 4), m = Number(o.dateOrdered.slice(5, 7));
  if (mode === 'quarter') return `${y}-Q${Math.ceil(m / 3)}`;
  if (mode === 'month') return o.dateOrdered.slice(0, 7);
  return null;
}
function periodLabel(mode, k) {
  if (mode === 'year') return k;
  if (mode === 'quarter') return `${k.slice(5)} ${k.slice(0, 4)}`;
  if (mode === 'month') return `${MONTHS[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
  return 'All time';
}
function currentPeriod(mode) { return periodKey(mode, { dateOrdered: todayISO() }); }
function prevPeriod(mode, k) {
  if (mode === 'year') return String(Number(k) - 1);
  if (mode === 'quarter') { let y = Number(k.slice(0, 4)), q = Number(k.slice(6)) - 1; if (q < 1) { q = 4; y--; } return `${y}-Q${q}`; }
  if (mode === 'month') { let y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7)) - 1; if (m < 1) { m = 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; }
  return null;
}

function renderDashboard(main) {
  const d = state.dash;
  const all = state.data.orders;
  const keys = d.mode === 'all' ? [] : [...new Set([...all.map((o) => periodKey(d.mode, o)).filter(Boolean), currentPeriod(d.mode)])].sort().reverse();
  if (d.mode !== 'all' && !keys.includes(d.key)) d.key = currentPeriod(d.mode);
  const inP = (k) => (o) => periodKey(d.mode, o) === k;
  const os = d.mode === 'all' ? all : all.filter(inP(d.key));
  const st = Calc.stats(os);
  const prevK = d.mode === 'all' ? null : prevPeriod(d.mode, d.key);
  const prevOs = prevK ? all.filter(inP(prevK)) : [];
  const pst = prevOs.length ? Calc.stats(prevOs) : null;
  const delta = (cur, prev, isMoney) => {
    if (!pst) return '';
    const diff = cur - prev;
    if (Math.abs(diff) < 0.005) return `<div class="delta">Same as ${esc(periodLabel(d.mode, prevK))}</div>`;
    const txt = isMoney ? money(Math.abs(diff)) : Math.abs(diff);
    return `<div class="delta ${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '▲' : '▼'} ${txt} vs ${esc(periodLabel(d.mode, prevK))}</div>`;
  };
  const maxRev = Math.max(1, ...st.byDistributor.map((x) => x.revenue));
  // trend buckets: one level finer than the range
  const live = os.filter((o) => o.status !== 'Declined');
  let trendTitle, buckets = {};
  const add = (k, o) => { if (k) buckets[k] = (buckets[k] || 0) + Calc.num(o.price); };
  if (d.mode === 'month') {
    trendTitle = 'Revenue by week';
    for (const o of live) if (o.dateOrdered) add(`Week ${Math.ceil(Number(o.dateOrdered.slice(8, 10)) / 7)}`, o);
  } else {
    trendTitle = 'Revenue by month';
    for (const o of live) if (o.dateOrdered) add(o.dateOrdered.slice(0, 7), o);
  }
  let bk = Object.keys(buckets).sort(); if (d.mode === 'all') bk = bk.slice(-12);
  const bMax = Math.max(1, ...bk.map((k) => buckets[k]));
  const bLabel = (k) => (d.mode === 'month' ? k : periodLabel('month', k));
  // breakdown table: years for all time, quarters for a year, months for a quarter
  const subMode = { all: 'year', year: 'quarter', quarter: 'month' }[d.mode];
  let breakdown = '';
  if (subMode) {
    const g = new Map();
    for (const o of live) { const k = periodKey(subMode, o); if (!k) continue; if (!g.has(k)) g.set(k, []); g.get(k).push(o); }
    const rows = [...g.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, list]) => {
      const s2 = Calc.stats(list);
      return `<tr class="drill" data-mode="${subMode}" data-key="${esc(k)}"><td>${esc(periodLabel(subMode, k))}</td><td class="num">${list.length}</td><td class="num">${money(s2.totalRevenue)}</td>${showProfit() ? `<td class="num">${money(s2.totalProfit)}</td>` : ''}</tr>`;
    }).join('');
    breakdown = `<h2>By ${subMode}</h2><table><thead><tr><th>${subMode[0].toUpperCase() + subMode.slice(1)}</th><th class="num">Orders</th><th class="num">Revenue</th>${showProfit() ? '<th class="num">Profit</th>' : ''}</tr></thead>${rows || '<tr><td class="muted">No dated orders.</td></tr>'}</table>`;
  }
  const seg = (m, l) => `<button class="seg-btn ${d.mode === m ? 'on' : ''}" data-mode="${m}">${l}</button>`;
  const idx = keys.indexOf(d.key);
  main.innerHTML = `<div class="page-head"><h1>Dashboard</h1>
    <div class="range">
      <div class="seg">${seg('all', 'All time')}${seg('year', 'Year')}${seg('quarter', 'Quarter')}${seg('month', 'Month')}</div>
      ${d.mode === 'all' ? '' : `<div class="period">
        <button class="icon-btn" id="p-prev" title="Earlier" ${idx >= keys.length - 1 ? 'disabled' : ''}>‹</button>
        <select id="p-key">${keys.map((k) => `<option value="${esc(k)}" ${k === d.key ? 'selected' : ''}>${esc(periodLabel(d.mode, k))}</option>`).join('')}</select>
        <button class="icon-btn" id="p-next" title="Later" ${idx <= 0 ? 'disabled' : ''}>›</button></div>`}
    </div></div>
    <div class="cards">
      <div class="card"><div class="label">Revenue</div><div class="value">${money(st.totalRevenue)}</div>${delta(st.totalRevenue, pst && pst.totalRevenue, true)}</div>
      ${showProfit() ? `<div class="card"><div class="label">Profit</div><div class="value">${money(st.totalProfit)}</div>${delta(st.totalProfit, pst && pst.totalProfit, true)}</div>` : ''}
      <div class="card"><div class="label">Orders</div><div class="value">${st.totalOrders}</div>${delta(st.totalOrders, pst && pst.totalOrders, false)}</div>
      <div class="card"><div class="label">Balance owed by customers</div><div class="value">${money(st.outstanding)}</div></div>
      <div class="card"><div class="label">Deposits on open orders</div><div class="value">${money(st.depositsHeld)}</div></div>
    </div>
    <div class="grid2">
      <div class="panel"><h2 style="margin-top:0">Status</h2><table>${Object.entries(st.statusCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('') || '<tr><td class="muted">No orders in this period.</td></tr>'}</table>
        ${breakdown}</div>
      <div class="panel"><h2 style="margin-top:0">Distributor breakdown</h2><table><thead><tr><th>Distributor</th><th class="num">Orders</th><th class="num">Revenue</th>${showProfit() ? '<th class="num">Profit</th><th class="num">Profit per order</th>' : '<th class="num">Avg sale</th>'}<th style="width:30%"></th></tr></thead>
        ${st.byDistributor.map((x) => `<tr><td>${esc(x.name)}</td><td class="num">${x.orders}</td><td class="num">${money(x.revenue)}</td>${showProfit() ? `<td class="num">${money(x.profit)}</td><td class="num">${money(x.perOrder)}</td>` : `<td class="num">${money(x.orders ? x.revenue / x.orders : 0)}</td>`}<td><div class="bar" style="width:${(x.revenue / maxRev) * 100}%"></div></td></tr>`).join('')}</table>
        <h2>${trendTitle}</h2><table>${bk.map((k) => `<tr><td>${esc(bLabel(k))}</td><td style="width:60%"><div class="bar" style="width:${(buckets[k] / bMax) * 100}%"></div></td><td class="num">${money(buckets[k])}</td></tr>`).join('') || '<tr><td class="muted">No dated orders.</td></tr>'}</table></div>
    </div>
    <h2>Top customers</h2>
    <div class="table-wrap"><table><thead><tr><th>Customer</th><th class="num">Parts</th><th class="num">Revenue</th><th class="num">Balance owed</th></tr></thead>
      <tbody>${st.byCustomer.map((c) => `<tr data-cust="${esc(Calc.normName(c.name))}"><td>${esc(c.name)}</td><td class="num">${c.orders}</td><td class="num">${money(c.revenue)}</td><td class="num">${money(c.balance)}</td></tr>`).join('') || '<tr><td class="muted">No orders in this period.</td></tr>'}</tbody></table></div>`;
  main.querySelectorAll('.seg-btn').forEach((b) => b.onclick = () => { d.mode = b.dataset.mode; d.key = null; render(); });
  main.querySelectorAll('tr.drill').forEach((tr) => tr.onclick = () => { d.mode = tr.dataset.mode; d.key = tr.dataset.key; render(); });
  if ($('#p-key')) {
    $('#p-key').onchange = (e) => { d.key = e.target.value; render(); };
    $('#p-prev').onclick = () => { d.key = keys[idx + 1]; render(); };
    $('#p-next').onclick = () => { d.key = keys[idx - 1]; render(); };
  }
  main.querySelectorAll('tr[data-cust]').forEach((tr) => tr.onclick = () => { state.selCustomer = tr.dataset.cust; state.view = 'customers'; render(); });
}

function renderSettings(main) {
  const s = S();
  main.innerHTML = `<div class="page-head"><h1>Settings</h1></div>
    <div class="panel" style="max-width:760px"><div class="form">
      <label>Deposit %<input id="s-dep" type="number" step="1" value="${Math.round(s.depositPct * 100)}"></label>
      <label>Flag "Ordered" after (days)<input id="s-stale" type="number" step="1" value="${s.staleDays}"></label>
      <label class="full">Distributors (comma separated)<input id="s-dist" value="${esc(s.distributors.join(', '))}"></label>
      <label class="full">Staff (Entered by)<input id="s-staff" value="${esc(s.staff.join(', '))}"></label>
      <label class="full">Shipped to options<input id="s-ship" value="${esc(s.shipTo.join(', '))}"></label>
      <label class="full">Statuses, in order<input id="s-status" value="${esc(s.statuses.join(', '))}"></label>
    </div>
    <h2>Markup by part cost</h2>
    <div id="tiers"></div>
    <div class="toolbar" style="margin-top:8px"><button class="btn" id="add-tier">+ Add a price range</button></div>
    <div id="tier-preview" class="summary"></div>
    <div class="modal-actions"><span></span><button class="btn primary" id="s-save">Save settings</button></div></div>
    <h2>Display</h2>
    <div class="panel" style="max-width:760px" id="display-box">
      <div class="disp-row"><span>Theme</span><div class="seg">${['light', 'dark'].map((t) => `<button class="seg-btn ${(s.theme || 'light') === t ? 'on' : ''}" data-theme-set="${t}">${t === 'light' ? 'Light' : 'Dark'}</button>`).join('')}</div></div>
      <div class="disp-row"><span>Text size</span><div class="zoom-ctl"><button class="btn" id="z-minus">−</button><b id="z-val">${Math.round((s.zoom || 1) * 100)}%</b><button class="btn" id="z-plus">+</button></div></div>
      <div class="disp-row"><span>Monitor</span><div class="profit-actions"><select id="disp-sel"><option>Loading…</option></select><button class="btn" id="disp-move">Move here</button></div></div>
      <div class="disp-row"><span>Full screen <span class="muted small">(F11)</span></span><button class="btn primary" id="fs-btn">Go full screen</button></div>
    </div>
    <h2>Weather location</h2>
    <div class="panel" style="max-width:760px">
      <div class="profit-row"><div><b id="wx-loc-label">${esc((s.weather && s.weather.label) || 'Not set')}</b><div class="muted small">Forecasts and alerts are for this spot.</div></div>
        <div class="profit-actions"><input id="wx-addr" placeholder="Shop street address, city, state" style="width:300px"><button class="btn" id="wx-find">Find</button></div></div>
      <div id="wx-matches"></div>
    </div>
    <h2>Profit</h2>
    <div class="panel" style="max-width:760px" id="profit-box"></div>
    <h2>Data</h2>
    <div class="panel" style="max-width:760px">
      <div class="toolbar">
        <button class="btn" id="open-folder">Open data folder</button>
        <button class="btn" id="backup">Save a backup file…</button>
        <button class="btn" id="restore">Restore from backup file…</button>
      </div>
      <h2>RB Service schedule</h2>
      <p class="muted small" style="margin-top:0">${state.data.rbFile ? `${state.data.rbFile.count} jobs loaded from ${esc((state.data.rbFile.path || '').split(/[\\/]/).pop() || 'a file')}, ${fmtDate(state.data.rbFile.from)} to ${fmtDate(state.data.rbFile.to)}. If RB saves over the same file, the app picks up the changes on its own.` : 'Export the schedule from RB Service as a CSV file, then load it here or from the Today page.'}</p>
      <div class="toolbar"><button class="btn" id="rb-load-s">Load RB schedule…</button>${(state.data.jobs || []).length ? '<button class="btn" id="rb-clear">Clear schedule</button>' : ''}</div>
      <h2>Share with Google Sheets</h2>
      <div class="toolbar">
        <button class="btn primary" id="export-all">Export all orders…</button>
        <button class="btn" id="import-file">Import a file…</button>
      </div>
      <details class="paste-box"><summary>Or paste rows copied from a sheet</summary>
        <textarea id="paste" rows="6" style="width:100%" placeholder="Paste rows including the header row"></textarea>
        <div class="toolbar" style="margin-top:8px"><button class="btn" id="import-paste">Import pasted rows</button></div>
      </details>
    </div>`;
  let tiers = Calc.tiersOf(s).map((t) => ({ ...t }));
  const drawTiers = () => {
    tiers = tiers.sort((a, b) => (a.upTo == null ? Infinity : a.upTo) - (b.upTo == null ? Infinity : b.upTo));
    let prev = 0;
    $('#tiers').innerHTML = tiers.map((t, i) => {
      const from = i === 0 ? 'Parts costing' : `Over ${money(prev)}`;
      if (t.upTo != null) prev = t.upTo;
      return `<div class="tier-row" data-i="${i}">
        <span class="tier-from">${from}</span>
        ${t.upTo == null ? `<span class="tier-upto">${i === 0 ? 'any amount' : 'and up'}</span>` : `<span class="tier-upto">up to $<input class="t-upto" type="number" step="0.01" value="${esc(t.upTo)}"></span>`}
        <select class="t-type"><option value="x" ${t.type === 'x' ? 'selected' : ''}>cost ×</option><option value="+" ${t.type === '+' ? 'selected' : ''}>cost + $</option></select>
        <input class="t-val" type="number" step="0.01" value="${esc(t.value)}">
        ${t.upTo == null ? '' : '<button class="link t-del">Remove</button>'}</div>`;
    }).join('');
    const ex = [10, 50, 150, 400];
    const tmp = { markupTiers: tiers };
    $('#tier-preview').innerHTML = ex.map((c) => `<div>Cost ${money(c)}<b>${money(Calc.unitPrice(c, tmp))}</b></div>`).join('');
    $('#tiers').querySelectorAll('.tier-row').forEach((row) => {
      const t = tiers[row.dataset.i];
      const upd = () => {
        const u = row.querySelector('.t-upto'); if (u) t.upTo = Calc.num(u.value);
        t.type = row.querySelector('.t-type').value; t.value = Calc.num(row.querySelector('.t-val').value);
        $('#tier-preview').innerHTML = ex.map((c) => `<div>Cost ${money(c)}<b>${money(Calc.unitPrice(c, tmp))}</b></div>`).join('');
      };
      row.querySelectorAll('input, select').forEach((el) => { el.oninput = upd; el.onchange = upd; });
      row.querySelector('.t-upto')?.addEventListener('change', drawTiers);
      const d = row.querySelector('.t-del'); if (d) d.onclick = () => { tiers.splice(row.dataset.i, 1); drawTiers(); };
    });
  };
  drawTiers();
  $('#add-tier').onclick = () => {
    const caps = tiers.filter((t) => t.upTo != null).map((t) => t.upTo);
    const top = tiers.find((t) => t.upTo == null);
    tiers.push({ upTo: (caps.length ? Math.max(...caps) : 0) + 50, type: top.type, value: top.value });
    drawTiers();
  };
  const list = (id) => $(id).value.split(',').map((x) => x.trim()).filter(Boolean);
  $('#s-save').onclick = () => {
    const bad = tiers.find((t) => !(Calc.num(t.value) > 0) || (t.type === 'x' && Calc.num(t.value) < 1));
    if (bad) { alert('Each markup needs a value. A "cost ×" markup should be 1 or more (1.85 = 85% markup).'); return; }
    Object.assign(s, { markupTiers: tiers.map((t) => ({ upTo: t.upTo == null ? null : Calc.num(t.upTo), type: t.type, value: Calc.num(t.value) })), depositPct: (Number($('#s-dep').value) || 0) / 100,
      staleDays: Number($('#s-stale').value) || 14, distributors: list('#s-dist'), staff: list('#s-staff'), shipTo: list('#s-ship'), statuses: list('#s-status') });
    persist(); toast('Settings saved');
  };
  $('#open-folder').onclick = () => window.api.openDataFolder();
  $('#backup').onclick = async () => {
    const p = await window.api.saveText({ defaultName: `parts-orders-backup-${todayISO()}.json`, text: JSON.stringify(state.data, null, 1), filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (p) toast('Backup saved');
  };
  $('#restore').onclick = async () => {
    const f = await window.api.openText({ filters: [{ name: 'JSON', extensions: ['json'] }] }); if (!f) return;
    try {
      const d = JSON.parse(f.text); if (!Array.isArray(d.orders)) throw new Error('Not a Coordination Hub backup');
      if (!confirm(`Replace all ${state.data.orders.length} current orders with ${d.orders.length} orders from the backup?`)) return;
      state.data = { orders: d.orders, settings: { ...state.data.settings, ...(d.settings || {}), showProfit: state.data.settings.showProfit, profitPin: state.data.settings.profitPin } }; persist(); render(); toast('Backup restored');
    } catch (e) { alert('Could not restore: ' + e.message); }
  };
  drawProfitBox();
  main.querySelectorAll('[data-theme-set]').forEach((b) => b.onclick = () => { S().theme = b.dataset.themeSet; applyDisplay(); persist(); render(); });
  $('#z-minus').onclick = () => setZoom(-0.1); $('#z-plus').onclick = () => setZoom(0.1);
  if (window.api.displays) window.api.displays().then((ds) => {
    $('#disp-sel').innerHTML = ds.map((d) => `<option value="${d.id}" ${d.current ? 'selected' : ''}>${esc(d.label)}${d.current ? ' (this one)' : ''}</option>`).join('');
    $('#disp-move').disabled = ds.length < 2;
  });
  $('#disp-move').onclick = () => window.api.moveTo(Number($('#disp-sel').value));
  $('#fs-btn').onclick = () => window.api.fullscreen(true);
  $('#wx-find').onclick = async () => {
    const q = $('#wx-addr').value.trim(); if (!q) return;
    $('#wx-matches').innerHTML = '<div class="muted small" style="margin-top:10px">Looking up…</div>';
    try {
      const m = await window.api.geocode(q);
      $('#wx-matches').innerHTML = m.length ? m.map((x, i) => `<button class="orow wx-match" data-i="${i}"><b>${esc(x.label)}</b></button>`).join('')
        : '<div class="muted small" style="margin-top:10px">No match. Try the full street address with city and state.</div>';
      $('#wx-matches').querySelectorAll('.wx-match').forEach((b) => b.onclick = () => {
        const x = m[b.dataset.i]; S().weather = { lat: x.lat, lon: x.lon, label: x.label };
        wx.data = null; wx.at = 0; persist(); loadWeather(true); render(); toast('Weather location saved');
      });
    } catch (e) { $('#wx-matches').innerHTML = `<div class="muted small" style="margin-top:10px">Lookup failed: ${esc(e.message)}</div>`; }
  };
  $('#import-paste').onclick = () => importText($('#paste').value, '\t');
  $('#export-all').onclick = () => exportCsv(state.data.orders.slice().sort((a, b) => (a.dateOrdered || '').localeCompare(b.dateOrdered || '')));
  $('#rb-load-s').onclick = () => loadRbFile();
  if ($('#rb-clear')) $('#rb-clear').onclick = () => { if (!confirm('Remove all loaded RB jobs? Customer notes and orders stay.')) return; state.data.jobs = []; delete state.data.rbFile; persist(); render(); };
  $('#import-file').onclick = async () => {
    const f = await window.api.openText({ filters: [{ name: 'CSV / TSV', extensions: ['csv', 'tsv', 'txt'] }] });
    if (f) importText(f.text, f.path.endsWith('.tsv') ? '\t' : ',');
  };
}

// ---------- profit visibility (per computer, optional PIN) ----------
async function pinHash(pin) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('parts-orders:' + pin));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function drawProfitBox() {
  const s = S(); const box = $('#profit-box'); if (!box) return;
  if (showProfit()) {
    box.innerHTML = `<div class="profit-row"><div><b>Profit is shown on this computer</b><div class="muted small">Hide it to show revenue only on the Dashboard and in exports.</div></div>
      <div class="profit-actions"><input id="pf-pin" type="password" inputmode="numeric" placeholder="PIN (optional)" style="width:150px"><button class="btn" id="pf-hide">Hide profit</button></div></div>`;
    $('#pf-hide').onclick = async () => {
      const pin = $('#pf-pin').value.trim();
      s.showProfit = false; s.profitPin = pin ? await pinHash(pin) : '';
      persist(); render(); toast(pin ? 'Profit hidden. The PIN is needed to show it again.' : 'Profit hidden');
    };
  } else {
    box.innerHTML = `<div class="profit-row"><div><b>Profit is hidden on this computer</b><div class="muted small">${s.profitPin ? 'Enter the PIN to show it again.' : 'The Dashboard and exports show revenue only.'}</div></div>
      <div class="profit-actions">${s.profitPin ? '<input id="pf-pin" type="password" inputmode="numeric" placeholder="PIN" style="width:150px">' : ''}<button class="btn" id="pf-show">Show profit</button></div></div>`;
    $('#pf-show').onclick = async () => {
      if (s.profitPin && (await pinHash($('#pf-pin').value.trim())) !== s.profitPin) { toast('Wrong PIN'); return; }
      s.showProfit = true; s.profitPin = ''; persist(); render(); toast('Profit shown');
    };
  }
}

// ---------- order editor ----------
function blankOrder(pre = {}) {
  const s = S();
  return { id: newId(), customer: '', phone: '', qty: 1, part: '', distributor: s.distributors[0] || '', partNumber: '', cost: 0, shipping: 0,
    price: 0, priceOverride: false, deposit: 0, depositOverride: false, dateOrdered: todayISO(), enteredBy: s.staff[0] || '',
    shippedTo: s.shipTo[0] || '', status: 'Ordered', orderNumber: '', paidInFull: false, notes: '', dateReceived: '', installedBy: '', ...pre };
}

function openOrder(id, prefill, target) {
  const inline = !!target;
  const root = target || $('#modal-root');
  const existing = id ? state.data.orders.find((o) => o.id === id) : null;
  const o = existing ? { dateReceived: '', installedBy: '', ...existing, ...(prefill || {}) } : blankOrder(prefill);
  const s = S();
  const opts = (list, v) => [...new Set([...(v ? [v] : []), ...list])].map((x) => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const customers = [...new Map(state.data.orders.map((x) => [Calc.normName(x.customer), x])).values()];
  const body = `
    <datalist id="installer-list">${[...new Set([...s.staff, ...state.data.orders.map((x) => x.installedBy).filter(Boolean)])].map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
    <datalist id="cust-list">${customers.map((c) => `<option value="${esc(c.customer)}">`).join('')}</datalist>
    <div class="form-section">Customer</div>
    <div class="form">
      <label class="wide">Name<input id="m-customer" list="cust-list" value="${esc(o.customer)}"></label>
      <label>Phone<input id="m-phone" value="${esc(o.phone)}"></label>
    </div>
    <div class="form-section">Part</div>
    <div class="form">
      <label class="wide">Part name<input id="m-part" value="${esc(o.part)}"></label>
      <label>Part number<input id="m-partNumber" value="${esc(o.partNumber)}"></label>
      <label>Distributor<select id="m-distributor">${opts(s.distributors, o.distributor)}</select></label>
      <label>Distributor order #<input id="m-orderNumber" value="${esc(o.orderNumber)}"></label>
      <label>Quantity<input id="m-qty" type="number" min="1" step="1" value="${esc(o.qty)}"></label>
    </div>
    <div class="form-section">Pricing</div>
    <div class="form four">
      <label>Cost each<input id="m-cost" type="number" step="0.01" value="${esc(o.cost)}"></label>
      <label>Shipping<input id="m-shipping" type="number" step="0.01" value="${esc(o.shipping)}"></label>
      <label><span class="lbl-row">Price <span class="manual"><input type="checkbox" id="m-priceOverride" ${o.priceOverride ? 'checked' : ''}> Manual</span></span>
        <input id="m-price" type="number" step="0.01" value="${esc(o.price)}" class="${o.priceOverride ? '' : 'calc'}"></label>
      <label><span class="lbl-row">Deposit <span class="manual"><input type="checkbox" id="m-depositOverride" ${o.depositOverride ? 'checked' : ''}> Manual</span></span>
        <input id="m-deposit" type="number" step="0.01" value="${esc(o.deposit)}" class="${o.depositOverride ? '' : 'calc'}"></label>
    </div>
    <div class="form-section">Tracking</div>
    <div class="form four">
      <label>Date ordered<input id="m-dateOrdered" type="date" value="${esc(o.dateOrdered)}"></label>
      <label>Date received<input id="m-dateReceived" type="date" value="${esc(o.dateReceived)}"></label>
      <label>Entered by<select id="m-enteredBy">${opts(s.staff, o.enteredBy)}</select></label>
      <label>Shipped to<select id="m-shippedTo">${opts(s.shipTo, o.shippedTo)}</select></label>
      <label>Status<select id="m-status">${opts(s.statuses, o.status)}</select></label>
      <label>Installed by<input id="m-installedBy" list="installer-list" value="${esc(o.installedBy)}" placeholder="${o.status === 'Installed' ? 'Who installed it?' : ''}"></label>
      <label class="full">Notes<textarea id="m-notes" rows="2">${esc(o.notes)}</textarea></label>
    </div>
    <div class="summary" id="m-summary"></div>
    <label class="paid-toggle"><input type="checkbox" id="m-paidInFull" ${o.paidInFull ? 'checked' : ''}> Paid in full</label>
`;
  const leftBtns = existing ? '<button class="btn ghost danger" id="m-delete">Delete</button> <button class="btn ghost" id="m-print">Print ticket</button>' : '';
  if (!inline) {
    root.innerHTML = `<div class="modal-bg"><div class="modal">
    <div class="modal-head"><h1>${existing ? 'Edit order' : 'New order'}</h1><button class="icon-btn" id="m-x" title="Close">✕</button></div>
    ${body}
    <div class="modal-actions">
      <div>${leftBtns}</div>
      <div><button class="btn" id="m-cancel">Cancel</button> <button class="btn" id="m-save-another">Save + add part</button> <button class="btn primary" id="m-save">Save</button></div>
    </div></div></div>`;
  } else {
    const cur = ['Installed', 'Sold'].includes(o.status) ? 3 : STEPS.indexOf(o.status);
    const age = Calc.orderAge(o);
    const stepper = existing ? `<div class="stepper-card">
      <div class="stepper">${STEPS.map((t, i) => `<div class="step ${cur >= 0 && i <= cur ? 'done' : ''} ${i === cur ? 'cur' : ''}"><i></i><span>${t === 'Done' ? 'Installed or sold' : esc(t)}</span></div>`).join('')}</div>
      <div class="stepper-foot"><span class="${o.status === 'Ordered' && age > S().staleDays ? 'warn' : 'muted'}">${o.status === 'On-hold' ? 'On hold · ' : ''}${o.dateReceived ? `Received ${fmtDate(o.dateReceived)}${o.dateOrdered ? `, ${Math.round((new Date(o.dateReceived) - new Date(o.dateOrdered)) / 864e5)} days after ordering` : ''}` : age != null ? `Ordered ${age} day${age === 1 ? '' : 's'} ago` : 'No order date yet'}</span>
        <span class="next-btns">${(NEXT[o.status] || []).map(([to, label], i) => `<button class="btn ${i === 0 ? 'primary' : ''}" data-next="${esc(to)}">${esc(label)}</button>`).join('')}</span></div>
    </div>` : '';
    root.innerHTML = `<div class="detail-head"><div><h2 class="detail-name">${existing ? esc(Calc.titleCase(o.customer)) : 'New order'}</h2>
        ${existing ? `<div class="muted">${esc([o.part, o.distributor, o.partNumber && '#' + o.partNumber].filter(Boolean).join(' · '))}</div>` : ''}</div>
        ${existing ? `<div class="detail-bal"><span>Balance due</span><b id="d-bal">${money(Calc.balanceDue(o))}</b></div>` : ''}</div>
      ${stepper}
      <div class="form-card">${body}</div>
      <div class="detail-actions">
        <div>${leftBtns}</div>
        <div>${existing ? '' : '<button class="btn" id="m-cancel">Cancel</button> '}<button class="btn" id="m-save-another">Save + add part</button> <button class="btn primary" id="m-save">Save</button></div>
      </div>`;
  }

  const F = ['customer', 'phone', 'part', 'partNumber', 'distributor', 'orderNumber', 'qty', 'cost', 'shipping', 'price', 'deposit', 'dateOrdered', 'dateReceived', 'enteredBy', 'shippedTo', 'status', 'installedBy', 'notes'];
  const NUM = ['qty', 'cost', 'shipping', 'price', 'deposit'];
  // Saved orders keep their price: re-price only when Qty, Cost or Shipping is changed here (or for a new order).
  let reprice = !existing;
  const PRICE_INPUTS = ['m-qty', 'm-cost', 'm-shipping', 'm-priceOverride'];
  const read = (e) => {
    const src = e && e.target && e.target.id;
    if (e && inline) { formDirty = true; root.classList.add('dirty'); }
    if (PRICE_INPUTS.includes(src)) reprice = true;
    for (const k of F) o[k] = NUM.includes(k) ? Calc.num($('#m-' + k).value) : $('#m-' + k).value.trim();
    o.priceOverride = $('#m-priceOverride').checked; o.depositOverride = $('#m-depositOverride').checked; o.paidInFull = $('#m-paidInFull').checked;
    if (!o.qty) o.qty = 1;
    if (src === 'm-status' && ['Arrived', 'Called customer'].includes(o.status) && !o.dateReceived) { o.dateReceived = todayISO(); $('#m-dateReceived').value = o.dateReceived; }
    $('#m-installedBy').placeholder = o.status === 'Installed' ? 'Who installed it?' : '';
    if (!o.priceOverride && reprice) { o.price = Calc.suggestedPrice(o, s); $('#m-price').value = o.price.toFixed(2); }
    const priceChanged = !existing || reprice || src === 'm-price' || src === 'm-depositOverride';
    if (!o.depositOverride && priceChanged) { o.deposit = Calc.suggestedDeposit(o.price, s); $('#m-deposit').value = o.deposit.toFixed(2); }
    $('#m-price').classList.toggle('calc', !o.priceOverride); $('#m-deposit').classList.toggle('calc', !o.depositOverride);
    if ($('#d-bal')) $('#d-bal').textContent = money(Calc.balanceDue(o));
    $('#m-summary').innerHTML = `<div>Balance due<b>${money(Calc.balanceDue(o))}</b></div><div>Order age<b>${Calc.orderAge(o) ?? '—'} days</b></div>`;
  };
  root.querySelectorAll('input, select, textarea').forEach((el) => { el.oninput = read; el.onchange = read; });
  // Fill phone from past orders when a known customer is picked
  $('#m-customer').addEventListener('change', () => {
    if ($('#m-phone').value) return;
    const prev = state.data.orders.find((x) => Calc.normName(x.customer) === Calc.normName($('#m-customer').value) && x.phone);
    if (prev) { $('#m-phone').value = prev.phone; read(); }
  });
  read();
  // Enter moves to the next field. On a dropdown, Enter (or picking an option from the open list) moves on too.
  const fieldOrder = () => [...root.querySelectorAll('.form input, .form select, .form textarea')].filter((el) => {
    if (el.type === 'checkbox') return false;
    if (el.id === 'm-price' && !$('#m-priceOverride').checked) return false;
    if (el.id === 'm-deposit' && !$('#m-depositOverride').checked) return false;
    return true;
  });
  const advance = (el) => {
    const list = fieldOrder(); const i = list.indexOf(el);
    const next = list[i + 1];
    if (next) { next.focus(); if (next.select && next.tagName === 'INPUT' && next.type !== 'date') next.select(); }
    else $('#m-save').focus();
  };
  root.querySelectorAll('.form select').forEach((sel) => {
    let open = false;
    sel.addEventListener('mousedown', () => { open = true; });
    sel.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown')) open = true; });
    sel.addEventListener('change', () => { if (open) { open = false; setTimeout(() => advance(sel), 0); } });
    sel.addEventListener('blur', () => { open = false; });
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if ((e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); return; }
    const el = e.target;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'BUTTON') return;
    if (!el.closest('.form')) return;
    e.preventDefault();
    setTimeout(() => advance(el), 0);
  });
  root.querySelectorAll('.form input[type=number]').forEach((el) => el.addEventListener('focus', () => el.select()));
  const close = () => {
    if (inline) { formDirty = false; state.openSel = null; render(); } else $('#modal-root').innerHTML = '';
  };
  const save = () => {
    read();
    if (!o.customer) { alert('Customer name is required.'); return false; }
    o.year = o.dateOrdered ? Number(o.dateOrdered.slice(0, 4)) : (o.year || new Date().getFullYear());
    if (['Installed', 'Sold'].includes(o.status) && !o.dateDone && (!existing || existing.status !== o.status)) o.dateDone = todayISO();
    o.updatedAt = new Date().toISOString();
    if (existing) Object.assign(existing, o); else state.data.orders.push(o);
    formDirty = false;
    if (inline) { state.openSel = CLOSED.includes(o.status) ? null : o.id; persist(); render(); }
    else { persist(); close(); render(); }
    toast('Order saved');
    return true;
  };
  $('#m-save').onclick = save;
  $('#m-save-another').onclick = () => {
    const keep = { customer: o.customer, phone: o.phone, distributor: o.distributor, orderNumber: o.orderNumber, enteredBy: o.enteredBy, shippedTo: o.shippedTo, dateOrdered: o.dateOrdered };
    if (!save()) return;
    if (inline) { state.openSel = 'new'; state.openPrefill = keep; render(); $('#m-part').focus(); } else openOrder(null, keep);
  };
  if ($('#m-cancel')) $('#m-cancel').onclick = close;
  if (!inline) {
    $('#m-x').onclick = close;
    $('.modal-bg').onclick = (e) => { if (e.target.classList.contains('modal-bg')) close(); };
    document.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  }
  const askInstaller = () => { const f = $('#m-installedBy'); f.focus(); f.scrollIntoView({ block: 'center' }); toast('Who installed it? Fill that in, then Save.'); };
  root.querySelectorAll('[data-next]').forEach((b) => b.onclick = () => {
    $('#m-status').value = b.dataset.next; read({ target: $('#m-status') });
    if (b.dataset.next === 'Installed' && !$('#m-installedBy').value.trim()) { askInstaller(); return; }
    save();
  });
  if (prefill && prefill.status === 'Installed' && existing && !o.installedBy) setTimeout(askInstaller, 50);
  if (!existing) setTimeout(() => (prefill && prefill.customer ? $('#m-part') : $('#m-customer')).focus(), 0);
  if (existing) {
    $('#m-delete').onclick = () => {
      if (!confirm(`Delete ${existing.part} for ${existing.customer}?`)) return;
      state.data.orders = state.data.orders.filter((x) => x.id !== existing.id); formDirty = false; persist(); close(); render(); toast('Order deleted');
    };
    $('#m-print').onclick = () => { read(); printTicket(o); };
  }
}

function printTicket(o) {
  const same = state.data.orders.filter((x) => Calc.normName(x.customer) === Calc.normName(o.customer) && x.status !== 'Declined'
    && (o.orderNumber ? x.orderNumber === o.orderNumber : x.dateOrdered === o.dateOrdered));
  const items = same.length ? same.map((x) => (x.id === o.id ? o : x)) : [o];
  const tot = (f) => items.reduce((t, x) => t + f(x), 0);
  $('#print-area').innerHTML = `<h2>Special order</h2>
    <p><b>${esc(o.customer)}</b> ${esc(o.phone)}<br>Ordered ${fmtDate(o.dateOrdered)}${o.orderNumber ? ' · Order # ' + esc(o.orderNumber) : ''}</p>
    <table style="width:100%"><thead><tr><th>Qty</th><th>Part</th><th>Part #</th><th style="text-align:right">Price</th></tr></thead>
    <tbody>${items.map((x) => `<tr><td>${esc(x.qty)}</td><td>${esc(x.part)}</td><td>${esc(x.partNumber)}</td><td style="text-align:right">${money(x.price)}</td></tr>`).join('')}</tbody></table>
    <p style="text-align:right">Total ${money(tot((x) => Calc.num(x.price)))}<br>Deposit paid ${money(tot((x) => Calc.num(x.deposit)))}<br><b>Balance due ${money(tot(Calc.balanceDue))}</b></p>`;
  window.api.print();
}

// ---------- import / export ----------
const HEADERS = { 'customer name': 'customer', 'phone number': 'phone', quantity: 'qty', 'part name': 'part', distributor: 'distributor', 'part number': 'partNumber',
  cost: 'cost', shipping: 'shipping', price: 'price', deposit: 'deposit', 'date ordered': 'dateOrdered', 'entered by': 'enteredBy', 'shipped to': 'shippedTo',
  status: 'status', year: 'year', 'order number': 'orderNumber', notes: 'notes', 'paid in full': 'paidInFull', 'date received': 'dateReceived', 'installed by': 'installedBy', id: 'id', 'last updated': 'updatedAt' };

function parseDelimited(text, delim) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function toISODate(v) {
  v = String(v || '').trim(); if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  return '';
}
function importText(text, delim) {
  if (!text.trim()) { alert('Nothing to import.'); return; }
  if (delim === '\t' && !text.includes('\t') && text.includes(',')) delim = ',';
  const rows = parseDelimited(text, delim);
  const hi = rows.findIndex((r) => r.some((c) => c.trim().toLowerCase() === 'customer name'));
  if (hi < 0) { alert('Could not find the header row. Include the row that starts with "Customer Name".'); return; }
  const map = rows[hi].map((h) => HEADERS[h.trim().toLowerCase()]);
  const s = S(); const added = [];
  for (const r of rows.slice(hi + 1)) {
    const raw = {}; map.forEach((k, i) => { if (k) raw[k] = (r[i] || '').trim(); });
    if (!raw.customer || raw.customer.toLowerCase() === 'customer name') continue;
    const o = blankOrder({ dateOrdered: '' });
    const fileId = raw.id; delete raw.id;
    Object.assign(o, raw);
    if (fileId) { o.id = fileId; o.idFromFile = true; }
    o.updatedAt = raw.updatedAt && !isNaN(Date.parse(raw.updatedAt)) ? new Date(raw.updatedAt).toISOString() : '';
    o.customer = /[a-z]/.test(o.customer) ? o.customer.replace(/\s+/g, ' ') : Calc.titleCase(o.customer);
    for (const k of ['qty', 'cost', 'shipping', 'price', 'deposit']) o[k] = Calc.num(raw[k]);
    if (!o.qty) o.qty = 1;
    o.partNumber = (o.partNumber || '').replace(/^#\s*/, '');
    o.dateOrdered = toISODate(raw.dateOrdered);
    if (raw.dateReceived) o.dateReceived = toISODate(raw.dateReceived);
    o.year = Number(raw.year) || (o.dateOrdered ? Number(o.dateOrdered.slice(0, 4)) : null);
    o.status = /^declined$/i.test(o.status) ? 'Declined' : o.status;
    o.priceOverride = Math.abs(Calc.suggestedPrice(o, s) - o.price) > 0.02;
    o.depositOverride = Math.abs(Calc.suggestedDeposit(o.price, s) - o.deposit) > 0.5;
    o.paidInFull = raw.paidInFull !== undefined && raw.paidInFull !== '' ? /^(y|yes|true|1)$/i.test(raw.paidInFull) : ['Installed', 'Sold'].includes(o.status);
    added.push(o);
  }
  if (!added.length) { alert('No order rows found under the header.'); return; }
  // Merge: rows exported from this app carry an ID, so the same order updates instead of duplicating.
  const key = (x) => [Calc.normName(x.customer), (x.part || '').toLowerCase(), x.dateOrdered, Calc.num(x.price)].join('|');
  const byId = new Map(state.data.orders.map((x) => [x.id, x]));
  const byKey = new Set(state.data.orders.map(key));
  const SAME = ['customer', 'phone', 'qty', 'part', 'distributor', 'partNumber', 'cost', 'shipping', 'price', 'deposit', 'dateOrdered', 'dateReceived', 'enteredBy', 'shippedTo', 'status', 'orderNumber', 'paidInFull', 'notes', 'installedBy'];
  const fresh = [], updates = [], mineNewer = []; let same = 0;
  for (const x of added) {
    const cur = x.idFromFile ? byId.get(x.id) : null;
    if (cur) {
      if (SAME.every((k) => String(cur[k] ?? '') === String(x[k] ?? ''))) { same++; continue; }
      if ((cur.updatedAt || '') > (x.updatedAt || '')) { mineNewer.push(x); continue; }
      updates.push([cur, x]);
    } else if (!x.idFromFile && byKey.has(key(x))) same++;
    else fresh.push(x);
  }
  const parts = [`${fresh.length} new`, `${updates.length} changed`, `${same} already up to date`];
  if (mineNewer.length) parts.push(`${mineNewer.length} skipped because your copy was edited more recently`);
  if (!fresh.length && !updates.length) { alert(`Found ${added.length} rows: ${parts.join(', ')}. Nothing to import.`); return; }
  if (!confirm(`Found ${added.length} rows: ${parts.join(', ')}.\n\nImport the new and changed orders?`)) return;
  for (const x of fresh) { delete x.idFromFile; if (!x.updatedAt) x.updatedAt = new Date().toISOString(); state.data.orders.push(x); }
  for (const [cur, x] of updates) { const id = cur.id; delete x.idFromFile; Object.assign(cur, x, { id }); }
  // New names in "Entered by" join the staff list so they show in the dropdown.
  const newStaff = [...new Set([...fresh, ...updates.map((u) => u[1])].map((x) => x.enteredBy).filter((n) => n && !s.staff.includes(n)))];
  if (newStaff.length) s.staff = [...s.staff, ...newStaff];
  persist(); render(); toast(`Imported ${fresh.length} new, updated ${updates.length}`);
}

function csvText(rows) {
  const head = ['Customer Name', 'Phone number', 'Quantity', 'Part name', 'Distributor', 'Part number', 'Cost', 'Shipping', 'Price', 'Deposit', 'Date ordered',
    'Entered by', 'Shipped to', 'Status', 'PROFIT', 'BALANCE DUE', 'ORDER AGE', 'YEAR', 'ORDER NUMBER', 'Paid in full', 'Notes', 'Date received', 'Installed by', 'ID', 'Last updated'];
  const q = (v) => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const pi = head.indexOf('PROFIT'); const hide = !showProfit();
  if (hide) head.splice(pi, 1);
  const lines = [head.join(',')].concat(rows.map((o) => [o.customer, o.phone, o.qty, o.part, o.distributor, o.partNumber, o.cost, o.shipping, o.price, o.deposit,
    fmtDate(o.dateOrdered), o.enteredBy, o.shippedTo, o.status, Calc.profit(o), Calc.balanceDue(o), Calc.orderAge(o) ?? '', Calc.yearOf(o) ?? '', o.orderNumber,
    o.paidInFull ? 'Yes' : 'No', o.notes, fmtDate(o.dateReceived), o.installedBy, o.id, o.updatedAt || ''].filter((_, i) => !hide || i !== pi).map(q).join(',')));
  return lines.join('\n');
}
async function exportCsv(rows) {
  const p = await window.api.saveText({ defaultName: `parts-orders-${todayISO()}.csv`, text: csvText(rows), filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (p) toast('Exported ' + rows.length + ' orders');
}

// ---------- display: theme, text size, clock ----------
function applyDisplay() {
  document.documentElement.dataset.theme = S().theme === 'dark' ? 'dark' : 'light';
  if (window.api.zoom) window.api.zoom(S().zoom || 1);
}
function setZoom(delta, reset) {
  const z = reset ? 1 : Math.round(Math.min(1.6, Math.max(0.8, (S().zoom || 1) + delta)) * 100) / 100;
  S().zoom = z; applyDisplay(); persist();
  const v = $('#z-val'); if (v) v.textContent = Math.round(z * 100) + '%';
  toast(`Text size ${Math.round(z * 100)}%`);
}
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); setZoom(0.1); }
  else if (e.key === '-') { e.preventDefault(); setZoom(-0.1); }
  else if (e.key === '0') { e.preventDefault(); setZoom(0, true); }
});
setInterval(() => { document.querySelectorAll('.clock').forEach((c) => { c.textContent = clockText(); }); }, 15000);

// ---------- boot ----------
document.querySelectorAll('.nav').forEach((b) => b.onclick = () => { if (b.dataset.view === state.view) return; if (!leaveOk()) return; formDirty = false; state.view = b.dataset.view; render(); });
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && !$('#modal-root').innerHTML) { e.preventDefault(); if (!leaveOk()) return; formDirty = false; state.view = 'open'; state.openSel = 'new'; render(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && state.view === 'orders') { e.preventDefault(); $('#q').focus(); }
});
(async () => {
  state.data = await window.api.load();
  applyDisplay();
  setTimeout(() => loadWeather(), 500);
  setInterval(() => loadWeather(), 30 * 60 * 1000);
  setTimeout(() => refreshRbFile(), 1500);
  setInterval(() => { if (!$('#modal-root').innerHTML && !formDirty) refreshRbFile(); }, 2 * 60 * 1000);
  if (window.api.version) window.api.version().then((v) => { if (v) $('#app-version').textContent = 'Version ' + v; }).catch(() => {});
  $('#save-state').textContent = `${state.data.orders.length} orders loaded`;
  render();
  // Keep a wall display current: re-draw every 5 minutes unless someone is mid-edit or typing.
  setInterval(() => {
    const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (!$('#modal-root').innerHTML && !formDirty && !typing) render();
  }, 5 * 60 * 1000);
})();
