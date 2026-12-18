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
    title: 'Parts Orders',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
}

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
