// Checks that files which must agree with each other do.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('extension/manifest.json'));

test('the version is the same everywhere (npm run version:set)', () => {
  const config = read('Perch/Config.xcconfig');
  const lock = JSON.parse(read('package-lock.json'));
  assert.deepEqual(
    {
      package: JSON.parse(read('package.json')).version,
      lock: lock.version,
      lockRoot: lock.packages[''].version,
      app: /MARKETING_VERSION = (.*)/.exec(config)[1],
      build: /CURRENT_PROJECT_VERSION = (.*)/.exec(config)[1],
    },
    { package: manifest.version, lock: manifest.version, lockRoot: manifest.version, app: manifest.version, build: manifest.version },
  );
});

test('the Xcode project leaves version and signing team to the xcconfig files', () => {
  assert.doesNotMatch(read('Perch/Perch.xcodeproj/project.pbxproj'), /MARKETING_VERSION|CURRENT_PROJECT_VERSION|DEVELOPMENT_TEAM/);
});

test('every file the manifest names exists', () => {
  const files = [
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    manifest.action.default_popup,
    ...manifest.content_scripts.flatMap((cs) => [...cs.js, ...(cs.css ?? [])]),
    ...manifest.web_accessible_resources.flatMap((r) => r.resources),
  ];
  for (const file of files) assert.ok(fs.existsSync(path.join(root, 'extension', file)), file);
});

test('the popup has a control for every setting, offering its default', () => {
  require('../extension/src/defaults.js');
  const html = read('extension/popup/popup.html');
  const names = [...html.matchAll(/ name="(\w+)"/g)].map((m) => m[1]).filter((n) => n !== 'viewport');
  assert.deepEqual(names.sort(), Object.keys(globalThis.PERCH_DEFAULTS).sort());
  for (const value of Object.values(globalThis.PERCH_DEFAULTS)) {
    if (typeof value === 'string') assert.ok(html.includes(`<option value="${value}">`), value);
  }
});

test('icon-data.js matches the 64px icon (scripts/embed-icon.js)', () => {
  const png = fs.readFileSync(path.join(root, 'extension/images/icon-64.png')).toString('base64');
  assert.ok(read('extension/src/icon-data.js').includes(png));
});
