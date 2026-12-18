// Parts Orders launcher.
// Picks the newest copy of the app (the one that shipped, or one downloaded from GitHub),
// checking GitHub (release/ folder of the repo) for a newer version first. Your data is never touched by updates.
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const REPO = 'hembychandler-ctrl/parts-orders';
const BUNDLED = path.join(__dirname, 'core');
const updatesDir = () => path.join(app.getPath('userData'), 'updates');

const parseV = (v) => String(v || '0').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = parseV(a), y = parseV(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
const bundledVersion = () => { try { return require('./package.json').version; } catch { return '0.0.0'; } };

function installedUpdates() {
  try {
    return fs.readdirSync(updatesDir())
      .filter((d) => /^\d+\.\d+\.\d+$/.test(d) && fs.existsSync(path.join(updatesDir(), d, 'main.js')))
      .sort((a, b) => (newer(a, b) ? -1 : 1));
  } catch { return []; }
}

async function fetchWithTimeout(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'parts-orders-updater', } }); }
  finally { clearTimeout(t); }
}

// The repo's release/ folder holds the published version: version.json (tiny, checked on every open)
// and app-bundle.json (the app code, downloaded only when the version is newer).
const RAW = `https://raw.githubusercontent.com/${REPO}/main/release/`;
async function checkForUpdate(current) {
  const res = await fetchWithTimeout(RAW + 'version.json?t=' + Date.now(), 3000);
  if (!res.ok) return null;
  const v = String((await res.json()).version || '');
  if (!/^\d+\.\d+\.\d+$/.test(v) || !newer(v, current)) return null;
  const br = await fetchWithTimeout(RAW + 'app-bundle.json?t=' + Date.now(), 15000);
  if (!br.ok) return null;
  const bundle = await br.json();
  if (bundle.version !== v || !bundle.files || !bundle.files['main.js']) return null;
  const tmp = path.join(updatesDir(), v + '.tmp');
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const [rel2, b64] of Object.entries(bundle.files)) {
    const dest = path.resolve(tmp, rel2);
    if (!dest.startsWith(path.resolve(tmp) + path.sep)) throw new Error('bad path in update');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
  }
  const final = path.join(updatesDir(), v);
  fs.rmSync(final, { recursive: true, force: true });
  fs.renameSync(tmp, final);
  return v;
}

function cleanup(keep) {
  for (const d of installedUpdates().slice(keep)) fs.rmSync(path.join(updatesDir(), d), { recursive: true, force: true });
}

function start(dir, version) {
  global.partsOrdersVersion = version;
  require(path.join(dir, 'main.js'));
}

(async () => {
  let version = bundledVersion();
  let dir = BUNDLED;
  const best = installedUpdates()[0];
  if (best && newer(best, version)) { version = best; dir = path.join(updatesDir(), best); }
  if (!process.env.PARTS_ORDERS_NO_UPDATE) {
    try { const got = await checkForUpdate(version); if (got) { version = got; dir = path.join(updatesDir(), got); } }
    catch (e) { /* offline or GitHub unreachable: run what we have */ }
  }
  try { cleanup(2); } catch {}
  try { start(dir, version); }
  catch (e) { if (dir !== BUNDLED) start(BUNDLED, bundledVersion()); else throw e; }
})();
