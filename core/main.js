const { app, BrowserWindow, ipcMain, dialog, shell, Menu, screen } = require('electron');
const path = require('path');
const fs = require('fs');

const DEFAULT_SETTINGS = {
  markup: 1.85,
  markupTiers: [
    { upTo: 20, type: 'x', value: 2.5 },
    { upTo: 300, type: 'x', value: 1.85 },
    { upTo: null, type: 'x', value: 1.6 },
  ],
  markupVersion: 2,
  depositPct: 0.5,
  staleDays: 14,
  showProfit: true,
  theme: 'light',
  zoom: 1,
  weather: { lat: 38.3173, lon: -88.9031, label: 'Mount Vernon, IL' },
  profitPin: '',
  distributors: ['Action', 'Horizon', 'SCP', 'Watkins', 'Other'],
  staff: ['Chandler', 'Crystal', 'Heather'],
  shipTo: ['In-store', 'Pick-up', 'Customer address'],
  statuses: ['Ordered', 'Arrived', 'Called customer', 'On-hold', 'Sold', 'Installed', 'Declined'],
};

const dataDir = () => app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'parts-orders.json');
const backupDir = () => path.join(dataDir(), 'backups');

function loadData() {
  let data;
  if (fs.existsSync(dataFile())) {
    data = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
  } else {
    const seed = path.join(app.getAppPath(), 'seed', 'orders.json');
    data = { orders: fs.existsSync(seed) ? JSON.parse(fs.readFileSync(seed, 'utf8')) : [], settings: {} };
    writeData(data);
  }
  const saved = data.settings || {};
  // One-time switch to the tiered markup Chandler picked (Dec 2026).
  if ((saved.markupVersion || 1) < 2) { delete saved.markupTiers; delete saved.markup; saved.markupVersion = 2; }
  data.settings = { ...DEFAULT_SETTINGS, ...saved };
  return data;
}

function writeData(data) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = dataFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, dataFile());
  // One backup per day, keep the last 30.
  fs.mkdirSync(backupDir(), { recursive: true });
  const today = new Date().toISOString().slice(0, 10);
  fs.copyFileSync(dataFile(), path.join(backupDir(), `parts-orders-${today}.json`));
  const old = fs.readdirSync(backupDir()).filter((f) => f.endsWith('.json')).sort().slice(0, -30);
  for (const f of old) fs.unlinkSync(path.join(backupDir(), f));
}

// ---------- window: remembers which monitor, size and full screen ----------
const winFile = () => path.join(dataDir(), 'window.json');
function readWinState() { try { return JSON.parse(fs.readFileSync(winFile(), 'utf8')); } catch { return null; } }
let winSaveTimer;
function saveWinState(win) {
  clearTimeout(winSaveTimer);
  winSaveTimer = setTimeout(() => {
    if (win.isDestroyed()) return;
    const full = win.isFullScreen();
    const bounds = full || win.isMaximized() ? (readWinState() || {}).bounds || win.getNormalBounds() : win.getBounds();
    const display = screen.getDisplayMatching(win.getBounds());
    try { fs.writeFileSync(winFile(), JSON.stringify({ bounds, displayId: display.id, fullscreen: full, maximized: win.isMaximized() })); } catch {}
  }, 400);
}
function createWindow() {
  const st = readWinState();
  const displays = screen.getAllDisplays();
  const onScreen = st && st.bounds && displays.some((d) => {
    const a = d.workArea, b = st.bounds;
    return b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y;
  });
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 650,
    ...(onScreen ? st.bounds : {}),
    title: 'Coordination Hub', backgroundColor: '#12242c', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => {
    if (onScreen && st.maximized) win.maximize();
    win.show();
    if (onScreen && st.fullscreen) win.setFullScreen(true);
  });
  for (const ev of ['move', 'resize', 'enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize']) win.on(ev, () => saveWinState(win));
  // F11 toggles full screen
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}
ipcMain.handle('win:displays', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const cur = screen.getDisplayMatching(win.getBounds()).id;
  const prim = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({ id: d.id, label: `${d.label || 'Monitor ' + (i + 1)} (${d.size.width}×${d.size.height})${d.id === prim ? ', main' : ''}`, current: d.id === cur }));
});
ipcMain.handle('win:moveTo', (e, id) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const d = screen.getAllDisplays().find((x) => x.id === id); if (!d) return false;
  const wasFull = win.isFullScreen();
  const go = () => { win.setBounds({ ...d.workArea }); if (wasFull) win.setFullScreen(true); };
  if (wasFull) { win.once('leave-full-screen', () => setTimeout(go, 50)); win.setFullScreen(false); } else go();
  return true;
});
ipcMain.handle('win:fullscreen', (e, on) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  win.setFullScreen(on == null ? !win.isFullScreen() : !!on);
  return win.isFullScreen();
});
ipcMain.handle('win:isFullscreen', (e) => BrowserWindow.fromWebContents(e.sender).isFullScreen());
ipcMain.handle('win:zoom', (e, f) => { const wc = e.sender; if (f) wc.setZoomFactor(Math.min(2, Math.max(0.7, f))); return wc.getZoomFactor(); });


// ---------- weather (National Weather Service, free US government data; Census geocoder for addresses) ----------
const NWS_HEADERS = { 'User-Agent': 'CoordinationHub desktop app (pool and spa service)', Accept: 'application/geo+json' };
async function getJSON(url, headers = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, { headers, signal: ctl.signal });
    if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}
const pointCache = new Map();
ipcMain.handle('weather:get', async (_e, { lat, lon }) => {
  const key = `${Number(lat).toFixed(4)},${Number(lon).toFixed(4)}`;
  let p = pointCache.get(key);
  if (!p) {
    const j = await getJSON(`https://api.weather.gov/points/${key}`, NWS_HEADERS);
    const rl = j.properties.relativeLocation && j.properties.relativeLocation.properties;
    p = { forecast: j.properties.forecast, hourly: j.properties.forecastHourly, place: rl ? `${rl.city}, ${rl.state}` : '' };
    pointCache.set(key, p);
  }
  const [f, h, a] = await Promise.all([
    getJSON(p.forecast, NWS_HEADERS),
    getJSON(p.hourly, NWS_HEADERS),
    getJSON(`https://api.weather.gov/alerts/active?point=${key}`, NWS_HEADERS).catch(() => ({ features: [] })),
  ]);
  const per = (x) => ({ name: x.name, start: x.startTime, day: x.isDaytime, temp: x.temperature,
    pop: x.probabilityOfPrecipitation ? x.probabilityOfPrecipitation.value : null, wind: x.windSpeed || '', windDir: x.windDirection || '',
    short: x.shortForecast || '', detail: x.detailedForecast || '' });
  return {
    place: p.place,
    updated: f.properties.updateTime || f.properties.updated || f.properties.generatedAt || '',
    periods: (f.properties.periods || []).map(per),
    hourly: (h.properties.periods || []).slice(0, 72).map(per),
    alerts: (a.features || []).map((x) => ({ event: x.properties.event, headline: x.properties.headline, severity: x.properties.severity,
      ends: x.properties.ends || x.properties.expires, desc: x.properties.description, instruction: x.properties.instruction })),
  };
});
ipcMain.handle('weather:geocode', async (_e, q) => {
  const j = await getJSON(`https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(q)}&benchmark=Public_AR_Current&format=json`);
  return ((j.result && j.result.addressMatches) || []).slice(0, 5).map((m) => ({ label: m.matchedAddress, lat: m.coordinates.y, lon: m.coordinates.x }));
});

ipcMain.handle('data:load', () => loadData());
ipcMain.handle('app:version', () => global.partsOrdersVersion || '');
ipcMain.handle('data:save', (_e, data) => { writeData(data); return true; });
ipcMain.handle('data:openFolder', () => shell.openPath(dataDir()));

ipcMain.handle('file:saveText', async (e, { defaultName, text, filters }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, text);
  return r.filePath;
});
ipcMain.handle('file:openText', async (e, { filters }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
  if (r.canceled || !r.filePaths.length) return null;
  return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8'), mtime: fs.statSync(r.filePaths[0]).mtimeMs };
});
// Re-reading a schedule export the user already picked. Only plain text exports.
const okText = (p) => typeof p === 'string' && /\.(csv|tsv|txt)$/i.test(p);
ipcMain.handle('file:readText', (_e, p) => (okText(p) ? { path: p, text: fs.readFileSync(p, 'utf8'), mtime: fs.statSync(p).mtimeMs } : null));
ipcMain.handle('file:statText', (_e, p) => (okText(p) && fs.existsSync(p) ? { mtime: fs.statSync(p).mtimeMs } : null));
ipcMain.handle('print', (e) => {
  BrowserWindow.fromWebContents(e.sender).webContents.print({ printBackground: true });
});

app.whenReady().then(() => {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
