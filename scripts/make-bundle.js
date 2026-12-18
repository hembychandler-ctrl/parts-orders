// Builds dist/app-bundle.json (the code in core/) to attach to a GitHub release.
// Usage: node scripts/make-bundle.js   (version comes from package.json; tag the release v<version>)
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
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'app-bundle.json'), JSON.stringify({ version, files }));
console.log(`dist/app-bundle.json: v${version}, ${Object.keys(files).length} files`);
