// Builds release/app-bundle.json + release/version.json from core/. Pushing them to main publishes the update.
// Usage: bump version in package.json, then: node scripts/make-bundle.js
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const core = path.join(root, 'core');
const version = require('../package.json').version;
const files = {};
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else files[path.relative(core, p).split(path.sep).join('/')] = fs.readFileSync(p).toString('base64');
  }
})(core);
fs.mkdirSync(path.join(root, 'release'), { recursive: true });
fs.writeFileSync(path.join(root, 'release', 'app-bundle.json'), JSON.stringify({ version, files }));
fs.writeFileSync(path.join(root, 'release', 'version.json'), JSON.stringify({ version }) + '\n');
console.log(`release/: v${version}, ${Object.keys(files).length} files. Commit and push to publish.`);
