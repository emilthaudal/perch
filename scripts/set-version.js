// Sets the version everywhere it is written down.
// Run: npm run version:set 1.2.3
const fs = require('node:fs');
const path = require('node:path');

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('usage: npm run version:set 1.2.3');
  process.exit(1);
}

const root = path.join(__dirname, '..');
function replace(file, pattern, next) {
  const full = path.join(root, file);
  const before = fs.readFileSync(full, 'utf8');
  if (!pattern.test(before)) throw new Error(`no version found in ${file}`);
  fs.writeFileSync(full, before.replace(pattern, next));
  console.log(`${file}: ${version}`);
}

const json = [/"version": "[^"]*"/, `"version": "${version}"`];
replace('extension/manifest.json', ...json);
replace('package.json', ...json);
// The lockfile repeats it: once at the top, once for the root package.
replace('package-lock.json', /("version": ")[^"]*("[^]*?"packages": \{\s*"": \{[^]*?"version": ")[^"]*"/, `$1${version}$2${version}"`);
replace('Perch/Config.xcconfig', /MARKETING_VERSION = .*/, `MARKETING_VERSION = ${version}`);
replace('Perch/Config.xcconfig', /CURRENT_PROJECT_VERSION = .*/, `CURRENT_PROJECT_VERSION = ${version}`);
