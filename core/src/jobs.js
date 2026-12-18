/* RB Service schedule (read from RB's CSV export), the Today jobs strip, weather on jobs, and the customer timeline.
   Loaded before app.js; uses app.js globals at call time. */
'use strict';

// ---------- names ----------
// RB and the parts sheet may write names differently ("Smith, John" vs "John Smith").
function fixName(n) {
  n = String(n || '').trim().replace(/\s+/g, ' ');
  const m = n.match(/^([^,]+),\s*([^,]+)$/);
  return m ? `${m[2]} ${m[1]}` : n;
}
const custKey = (n) => Calc.normName(fixName(n));

// ---------- schedule import ----------
const JOB_FIELDS = [
  ['date', 'Date', /date|day|scheduled|appointment/i],
  ['time', 'Time', /time|arrival|window|start$/i],
  ['customer', 'Customer', /customer|client|account|^name$|full ?name|contact/i],
  ['tech', 'Tech / route', /tech|employee|assigned|route|crew|worker|staff|user/i],
  ['type', 'Job', /service|job|type|work|description|task|title|reason|item/i],
  ['address', 'Address', /address|street|location/i],
  ['city', 'City', /city|town/i],
  ['phone', 'Phone', /phone|mobile|cell/i],
  ['status', 'Status', /status|state|complete/i],
  ['notes', 'Notes', /note|comment|instruction|memo/i],
];
// Guess in this order so "Customer Phone" lands on phone, not customer.
const GUESS_ORDER = ['phone', 'city', 'address', 'date', 'time', 'status', 'notes', 'tech', 'customer', 'type'];

function sniffDelim(text) {
  const head = text.split(/\r?\n/).slice(0, 5).join('\n');
  return (head.match(/\t/g) || []).length > (head.match(/,/g) || []).length ? '\t' : ',';
}
function findHeader(rows) {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const r = rows[i].map((c) => c.trim());
    const filled = r.filter(Boolean).length;
    const hits = r.filter((c) => c && c.length < 40 && JOB_FIELDS.some(([, , re]) => re.test(c))).length;
    if (filled >= 3 && hits >= 2) return i;
  }
  return -1;
}
function guessMap(headers) {
  const map = {}; const used = new Set();
  const first = headers.findIndex((h) => /^first ?name$/i.test(h.trim()));
  const last = headers.findIndex((h) => /^last ?name$/i.test(h.trim()));
  if (first >= 0 && last >= 0) { map.customer = `fl:${first},${last}`; used.add(first); used.add(last); }
  for (const k of GUESS_ORDER) {
    if (map[k] != null) continue;
    const re = JOB_FIELDS.find((f) => f[0] === k)[2];
    const i = headers.findIndex((h, j) => !used.has(j) && h.trim() && re.test(h.trim()));
    if (i >= 0) { map[k] = String(i); used.add(i); }
  }
  return map;
}
function cellFor(r, spec) {
  if (spec == null || spec === '') return '';
  if (String(spec).startsWith('fl:')) { const [a, b] = spec.slice(3).split(',').map(Number); return `${(r[a] || '').trim()} ${(r[b] || '').trim()}`.trim(); }
  return (r[Number(spec)] || '').trim();
}
const MONTH_IX = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function parseJobDate(v) {
  v = String(v || '').trim(); if (!v) return '';
  let m = v.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = v.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = v.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTH_IX[m[1].toLowerCase()]) return `${m[3]}-${String(MONTH_IX[m[1].toLowerCase()]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return '';
}
function parseJobTime(v) {
  v = String(v || '');
  let m = v.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])\.?m?\.?/i) || v.match(/\b(\d{1,2})()\s*([ap])\.?m\.?\b/i);
  if (m) { let h = Number(m[1]) % 12; if (/p/i.test(m[3])) h += 12; return `${String(h).padStart(2, '0')}:${m[2] || '00'}`; }
  m = v.match(/(?:^|[T\s])([01]?\d|2[0-3]):([0-5]\d)/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}
const timeLbl = (t) => { if (!t) return ''; const [h, mm] = t.split(':').map(Number); return `${h % 12 || 12}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };

function rowsToJobs(rows, hi, map) {
  const jobs = [];
  for (const r of rows.slice(hi + 1)) {
    if (!r.some((c) => c.trim())) continue;
    const g = (k) => cellFor(r, map[k]);
    const date = parseJobDate(g('date'));
    const customer = fixName(g('customer'));
    if (!date || !customer) continue;
    jobs.push({ date, time: parseJobTime(g('time')) || parseJobTime(g('date')), customer, tech: g('tech'), type: g('type'),
      address: g('address'), city: g('city'), phone: g('phone'), status: g('status'), notes: g('notes') });
  }
  return jobs;
}

async function loadRbFile(path) {
  const f = path ? await window.api.readText(path).catch(() => null) : await window.api.openText({ filters: [{ name: 'CSV / TSV', extensions: ['csv', 'tsv', 'txt'] }] });
  if (!f) { if (path) toast('Could not read the schedule file. Load it again.'); return; }
  scheduleImport(f.text, f.path, f.mtime);
}

function scheduleImport(text, filePath, mtime, quiet) {
  const rows = parseDelimited(text.replace(/^\uFEFF/, ''), sniffDelim(text));
  const hi = findHeader(rows);
  if (hi < 0) { if (!quiet) alert('Could not find a header row in that file. It should have column names like Date, Customer and Tech.'); return; }
  const headers = rows[hi].map((h) => h.trim());
  const sig = headers.join('|').toLowerCase();
  const saved = S().rbMap && S().rbMap.sig === sig ? S().rbMap.map : null;
  const commit = (map) => {
    const jobs = rowsToJobs(rows, hi, map);
    if (!jobs.length) { if (!quiet) alert('No rows had both a date and a customer. Check the Date and Customer columns.'); return false; }
    const dates = jobs.map((j) => j.date).sort();
    const from = dates[0], to = dates[dates.length - 1];
    // Replace what the file covers; keep older days so the customer timeline keeps its history.
    const keep = (state.data.jobs || []).filter((j) => j.date < from || j.date > to);
    jobs.forEach((j, i) => { j.id = `j-${j.date}-${i}`; });
    state.data.jobs = [...keep, ...jobs].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    state.data.rbFile = { path: filePath || '', mtime: mtime || 0, loadedAt: new Date().toISOString(), from, to, count: jobs.length };
    S().rbMap = { sig, map };
    persist(); render();
    toast(`Loaded ${jobs.length} jobs, ${fmtDate(from)}${to !== from ? ' to ' + fmtDate(to) : ''}`);
    return true;
  };
  if (saved && quiet) { commit(saved); return; }
  scheduleMapDialog(rows, hi, headers, saved || guessMap(headers), commit);
}

function scheduleMapDialog(rows, hi, headers, map, commit) {
  const root = $('#modal-root');
  const opts = (k) => {
    const v = map[k] ?? '';
    const fl = String(v).startsWith('fl:') ? `<option value="${esc(v)}" selected>First + last name</option>` : '';
    return `<option value="">(none)</option>${fl}${headers.map((h, i) => h ? `<option value="${i}" ${String(v) === String(i) ? 'selected' : ''}>${esc(h)}</option>` : '').join('')}`;
  };
  const draw = () => {
    const jobs = rowsToJobs(rows, hi, map);
    $('#rb-prev').innerHTML = jobs.length ? `<div class="muted small" style="margin-bottom:6px">${jobs.length} jobs found. First few:</div>
      <div class="table-wrap"><table><thead><tr><th>Date</th><th>Time</th><th>Customer</th><th>Tech</th><th>Job</th></tr></thead><tbody>
      ${jobs.slice(0, 5).map((j) => `<tr><td>${fmtDate(j.date)}</td><td>${timeLbl(j.time)}</td><td>${esc(j.customer)}</td><td>${esc(j.tech)}</td><td>${esc(j.type)}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="warn">No rows have both a date and a customer yet. Pick those two columns.</div>';
  };
  root.innerHTML = `<div class="modal-bg"><div class="modal" style="max-width:760px">
    <div class="modal-head"><h1>Load RB schedule</h1><button class="icon-btn" id="rb-x" title="Close">✕</button></div>
    <p class="muted" style="margin-top:0">Match RB's columns to what the app needs. It remembers this for next time.</p>
    <div class="form">${JOB_FIELDS.map(([k, l]) => `<label>${l}<select data-k="${k}">${opts(k)}</select></label>`).join('')}</div>
    <div id="rb-prev" style="margin-top:14px"></div>
    <div class="modal-actions"><span></span><button class="btn primary" id="rb-ok">Load schedule</button></div></div></div>`;
  root.querySelectorAll('select[data-k]').forEach((s) => s.onchange = () => { map[s.dataset.k] = s.value; draw(); });
  const close = () => { root.innerHTML = ''; };
  $('#rb-x').onclick = close;
  $('.modal-bg').onclick = (e) => { if (e.target.classList.contains('modal-bg')) close(); };
  $('#rb-ok').onclick = () => { if (commit({ ...map })) close(); };
  draw();
}

// Re-read the same export if it changed on disk (RB saved over it), so a wall display stays current.
async function refreshRbFile() {
  const f = state.data.rbFile;
  if (!f || !f.path || !window.api.statText) return;
  const st = await window.api.statText(f.path).catch(() => null);
  if (!st || st.mtime === f.mtime) return;
  const r = await window.api.readText(f.path).catch(() => null);
  if (r) scheduleImport(r.text, r.path, r.mtime, true);
}

// ---------- jobs + weather ----------
const jobsOn = (iso) => (state.data.jobs || []).filter((j) => j.date === iso);
const addDays = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const localISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const isDone = (j) => /complete|done|finished|closed/i.test(j.status || '');
function nextJobDay() {
  const t = todayISO();
  const later = (state.data.jobs || []).map((j) => j.date).filter((d) => d > t).sort();
  return later[0] || addDays(t, 1);
}
function dayLabel(iso) {
  const t = todayISO();
  if (iso === t) return 'Today';
  if (iso === addDays(t, 1)) return 'Tomorrow';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}
// Day forecast for a date: the NWS day and night periods.
function wxForDay(iso) {
  if (!wx.data) return null;
  const ps = wx.data.periods.filter((p) => p.start && localISO(new Date(p.start)) === iso);
  if (!ps.length) return null;
  const day = ps.find((p) => p.day), night = ps.find((p) => !p.day);
  return { day, night, p: day || night };
}
// Weather at a job's hour: hourly if we have it, else the day period.
function wxAt(iso, time) {
  if (!wx.data) return null;
  const h = time ? Number(time.slice(0, 2)) : 12;
  const hr = wx.data.hourly.find((x) => { const d = new Date(x.start); return localISO(d) === iso && d.getHours() === h; });
  if (hr) return hr;
  const d = wxForDay(iso);
  return d ? (h >= 18 && d.night) || d.day || d.night : null;
}
function wxFlag(w) {
  if (!w) return '';
  const kind = /thunder/i.test(w.short) ? 'storms' : /snow|sleet|ice/i.test(w.short) ? 'snow' : 'rain';
  if (w.pop != null && w.pop >= 50) return `${w.pop}% ${kind}`;
  if (w.temp <= 32) return `${w.temp}° freezing`;
  if (windMax(w.wind) >= 25) return `wind ${windMax(w.wind)} mph`;
  if (w.temp >= 95) return `${w.temp}° heat`;
  return '';
}

// Open parts orders by customer, for "bring the part" hints.
function openPartsByCustomer() {
  const m = new Map();
  for (const o of openOrdersList()) { const k = custKey(o.customer); if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
  return m;
}

function jobsStrip() {
  const all = state.data.jobs || [];
  const f = state.data.rbFile;
  const load = '<button class="btn small-btn" id="rb-load">Load RB schedule</button>';
  if (!all.length) {
    return `<section class="panel jobs-empty"><div><div class="section-title">Jobs</div>
      <div class="muted small">Export the schedule from RB Service as a CSV file and load it here to see who's out where, with the weather and any parts to bring.</div></div>${load}</section>`;
  }
  const iso = state.jobDay === 'next' ? nextJobDay() : todayISO();
  const jobs = jobsOn(iso);
  const parts = openPartsByCustomer();
  const techs = new Map();
  for (const j of jobs) { const k = j.tech || 'Unassigned'; if (!techs.has(k)) techs.set(k, []); techs.get(k).push(j); }
  const dw = iso === todayISO() ? null : wxForDay(iso); // today's weather is already in the line above
  const stale = f && f.to && f.to < todayISO();
  const dayWx = dw ? `<span class="jobs-wx">${wxIcon(dw.p)}${dw.day ? `<b>${dw.day.temp}°</b>` : ''}${dw.night ? ` <span class="muted">${dw.night.temp}°</span>` : ''}
      <span class="muted">${esc(dw.p.short)}${Math.max(dw.day?.pop || 0, dw.night?.pop || 0) >= 30 ? ` · ${Math.max(dw.day?.pop || 0, dw.night?.pop || 0)}% precip` : ''}</span></span>` : '';
  const loaded = f ? `Loaded ${new Date(f.loadedAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : '';
  return `<section class="panel jobs">
    <div class="jobs-head">
      <div class="section-title">${esc(dayLabel(iso))} <span class="count">${jobs.length} job${jobs.length === 1 ? '' : 's'}</span></div>
      ${dayWx}
      <span class="jobs-tools"><span class="seg"><button class="seg-btn ${state.jobDay !== 'next' ? 'on' : ''}" data-day="today">Today</button><button class="seg-btn ${state.jobDay === 'next' ? 'on' : ''}" data-day="next">Next day</button></span>
      <span class="muted small ${stale ? 'warn' : ''}">${stale ? `Schedule only runs through ${fmtDate(f.to)}` : esc(loaded)}</span>${f && f.path ? '<button class="link" id="rb-reload">Reload</button>' : ''}<button class="link" id="rb-load">Load new…</button></span>
    </div>
    ${jobs.length ? `<div class="tech-cols">${[...techs].map(([t, js]) => `<div class="tech-col">
      <div class="tech-name">${esc(t)} <span class="muted">${js.length}</span></div>
      ${js.map((j) => {
        const flag = wxFlag(wxAt(iso, j.time));
        const op = (parts.get(custKey(j.customer)) || []);
        const ready = op.filter((o) => ['Arrived', 'Called customer'].includes(o.status));
        const waiting = op.filter((o) => !ready.includes(o));
        return `<div class="job ${isDone(j) ? 'done' : ''}" data-cust="${esc(custKey(j.customer))}">
          <div class="job-top"><span class="job-time">${esc(timeLbl(j.time))}</span><b>${esc(Calc.titleCase(j.customer))}</b></div>
          <div class="muted small">${esc([j.type, j.city || (j.address || '').split(',').slice(-2, -1)[0]].filter(Boolean).join(' · '))}</div>
          ${ready.map((o) => `<div class="job-tag go">Bring: ${esc(o.part)}</div>`).join('')}
          ${waiting.map((o) => `<div class="job-tag">Part on order: ${esc(o.part)}</div>`).join('')}
          ${flag ? `<div class="job-tag wxf">${esc(flag)}</div>` : ''}
        </div>`;
      }).join('')}</div>`).join('')}</div>`
    : `<div class="muted small" style="padding:4px 0 2px">No jobs on ${esc(dayLabel(iso).toLowerCase() === 'today' ? 'today' : dayLabel(iso))} in the loaded schedule.</div>`}
  </section>`;
}
function bindJobsStrip(main) {
  main.querySelectorAll('#rb-load').forEach((b) => b.onclick = () => loadRbFile());
  const rl = main.querySelector('#rb-reload'); if (rl) rl.onclick = () => loadRbFile(state.data.rbFile.path);
  main.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { state.jobDay = b.dataset.day; render(); });
  main.querySelectorAll('.job').forEach((el) => el.onclick = () => { state.selCustomer = el.dataset.cust; state.view = 'customers'; render(); });
}

// To-dos that come from the schedule.
function jobTodos() {
  const out = [];
  const parts = openPartsByCustomer();
  for (const j of jobsOn(todayISO()).concat(jobsOn(addDays(todayISO(), 1))).filter((x) => !isDone(x))) {
    const ready = (parts.get(custKey(j.customer)) || []).filter((o) => ['Arrived', 'Called customer'].includes(o.status));
    for (const o of ready) {
      out.push({ o, tone: 'go', title: `Send ${o.part} with ${j.tech || 'the tech'}`,
        sub: `${Calc.titleCase(j.customer)} is on the schedule ${j.date === todayISO() ? 'today' : 'tomorrow'}${j.time ? ' at ' + timeLbl(j.time) : ''}`, btn: 'Open' });
    }
  }
  return out;
}

// ---------- slim weather line for Today ----------
function wxLine() {
  if (!S().weather) return '';
  if (!wx.data) return `<div class="wx-line muted small">${wx.err ? 'Weather unavailable: ' + esc(wx.err) : 'Loading weather…'}</div>`;
  const now = wx.data.hourly[0] || wx.data.periods[0];
  const d = wxForDay(todayISO()) || {};
  const alerts = wx.data.alerts.slice(0, 2);
  const heads = wxHeadsUp().filter((h) => h.tone !== 'alert').slice(0, 2);
  return `<div class="wx-line" id="wx-more" title="Open the forecast">
    ${wxIcon(now)}<b>${now.temp}°</b><span class="muted">${esc(now.short)}</span>
    ${d.day || d.night ? `<span class="muted">·</span><span>${d.day ? `High ${d.day.temp}°` : ''}${d.day && d.night ? ' · ' : ''}${d.night ? `Low ${d.night.temp}°` : ''}</span>` : ''}
    ${alerts.map((a) => `<span class="wx-tag alert">${esc(a.event)}</span>`).join('')}
    ${heads.map((h) => `<span class="wx-tag ${h.tone}">${esc(h.text)}</span>`).join('')}
    <span class="wx-line-more">Forecast →</span></div>`;
}

// ---------- customer timeline ----------
function customerNotes(k) { return ((state.data.customerNotes || {})[k]) || []; }
function timelineEvents(c, k) {
  const ev = [];
  for (const o of c.orders) {
    const src = [o.distributor, o.orderNumber && '#' + o.orderNumber].filter(Boolean).join(' ');
    if (o.dateOrdered) ev.push({ date: o.dateOrdered, kind: 'order', title: `Ordered ${o.part}`, sub: [src, Calc.num(o.price) ? money(o.price) : '', o.status === 'Declined' ? 'declined' : ''].filter(Boolean).join(' · '), id: o.id });
    if (o.dateReceived) ev.push({ date: o.dateReceived, kind: 'arrived', title: `${o.part} arrived`, sub: '', id: o.id });
    if (o.dateDone) ev.push({ date: o.dateDone, kind: 'done', title: o.status === 'Sold' ? `${o.part} picked up` : `${o.part} installed`, sub: o.installedBy ? `by ${o.installedBy}` : '', id: o.id });
  }
  for (const j of c.jobs) ev.push({ date: j.date, time: j.time, kind: 'job', title: j.type || 'Service visit', sub: [j.tech, timeLbl(j.time), j.status].filter(Boolean).join(' · ') });
  customerNotes(k).forEach((n, i) => ev.push({ date: n.date, kind: 'note', title: n.text, sub: n.at ? new Date(n.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '', note: i }));
  return ev.sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
}
const KIND_LBL = { order: 'Part ordered', arrived: 'Part arrived', done: 'Done', job: 'RB job', note: 'Note' };
function timelineHtml(c, k) {
  const t = todayISO();
  const ev = timelineEvents(c, k);
  const up = ev.filter((e) => e.date > t).reverse();
  const past = ev.filter((e) => e.date <= t);
  const row = (e) => `<div class="tl-row ${e.kind}" ${e.id ? `data-oid="${esc(e.id)}"` : ''}>
    <div class="tl-date">${esc(fmtDate(e.date))}</div><span class="tl-dot"></span>
    <div class="tl-body"><div class="tl-title">${esc(e.title)}</div><div class="muted small">${esc(KIND_LBL[e.kind])}${e.sub ? ' · ' + esc(e.sub) : ''}</div></div>
    ${e.note != null ? `<button class="icon-btn tl-del" data-note="${e.note}" title="Delete note">✕</button>` : ''}</div>`;
  return `<div class="panel tl">
    <div class="tl-add"><textarea id="tl-note" rows="2" placeholder="Add a note: a call, a promise, something to remember"></textarea><button class="btn" id="tl-save">Add note</button></div>
    ${up.length ? `<div class="tl-group">Coming up</div>${up.map(row).join('')}` : ''}
    ${past.length ? `<div class="tl-group">History</div>${past.map(row).join('')}` : '<div class="muted small" style="padding:10px 0">Nothing yet.</div>'}
  </div>`;
}
function bindTimeline(main, k) {
  const save = () => {
    const v = $('#tl-note').value.trim(); if (!v) return;
    state.data.customerNotes = state.data.customerNotes || {};
    (state.data.customerNotes[k] = state.data.customerNotes[k] || []).push({ date: todayISO(), at: new Date().toISOString(), text: v });
    persist(); render(); toast('Note added');
  };
  const b = $('#tl-save'); if (!b) return;
  b.onclick = save;
  $('#tl-note').onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || !e.shiftKey)) { e.preventDefault(); save(); } };
  main.querySelectorAll('.tl-del').forEach((x) => x.onclick = (e) => {
    e.stopPropagation(); if (!confirm('Delete this note?')) return;
    state.data.customerNotes[k].splice(Number(x.dataset.note), 1); persist(); render();
  });
  main.querySelectorAll('.tl-row[data-oid]').forEach((el) => el.onclick = () => openOrder(el.dataset.oid));
}
