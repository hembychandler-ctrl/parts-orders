const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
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

function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 1000, minHeight: 650,
    title: 'Coordination Hub',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}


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
    hourly: (h.properties.periods || []).slice(0, 24).map(per),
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
  return { path: r.filePaths[0], text: fs.readFileSync(r.filePaths[0], 'utf8') };
});
ipcMain.handle('print', (e) => {
  BrowserWindow.fromWebContents(e.sender).webContents.print({ printBackground: true });
});

app.whenReady().then(() => {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
