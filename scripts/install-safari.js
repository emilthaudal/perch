// Builds the Mac app in Release and installs it as /Applications/Perch.app, where
// Safari finds the extension inside it.
// Run: npm run install:safari
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const APP_ID = 'dev.emilthaudal.perch';
const installed = '/Applications/Perch.app';
const derived = path.join(root, 'build/DerivedData');
const built = path.join(derived, 'Build/Products/Release/Perch.app');
const LSREGISTER =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const plist = (app, key) => run('plutil', ['-extract', key, 'raw', path.join(app, 'Contents/Info.plist')]).trim();

// Signing needs a team. Take it from the Apple Development certificate, once.
const localConfig = path.join(root, 'Perch/Local.xcconfig');
if (!fs.existsSync(localConfig)) {
  const pem = run('security', ['find-certificate', '-c', 'Apple Development', '-p']);
  const subject = execFileSync('openssl', ['x509', '-noout', '-subject'], { input: pem, encoding: 'utf8' });
  const team = /OU\s*=\s*([A-Z0-9]{10})/.exec(subject)?.[1];
  if (!team) throw new Error('No Apple Development certificate. Add your Apple ID in Xcode → Settings → Accounts.');
  fs.writeFileSync(localConfig, `DEVELOPMENT_TEAM = ${team}\n`);
}

if (fs.existsSync(installed) && plist(installed, 'CFBundleIdentifier') !== APP_ID) {
  throw new Error(`${installed} is a different app; not replacing it`);
}

console.log('building…');
try {
  run('xcodebuild', [
    '-project', 'Perch/Perch.xcodeproj', '-scheme', 'Perch (macOS)', '-configuration', 'Release',
    '-destination', 'generic/platform=macOS', '-derivedDataPath', derived, '-quiet', 'build',
  ]);
} catch (err) {
  console.error(`${err.stdout}\n${err.stderr}`);
  process.exit(1);
}

fs.rmSync(installed, { recursive: true, force: true });
run('ditto', [built, installed]);

// Xcode registers every copy it builds. Safari must see only the installed one, or
// it may load an old build.
const copies = run('pluginkit', ['-mAvvv', '-i', `${APP_ID}.Extension`])
  .split('\n')
  .map((line) => /Path = (.*\/Perch\.app)\/Contents\/PlugIns\//.exec(line)?.[1])
  .filter((app) => app && app !== installed);
for (const app of new Set([built, ...copies])) {
  try {
    run(LSREGISTER, ['-u', app]);
  } catch {
    // It wasn't registered.
  }
}
run(LSREGISTER, ['-f', installed]);
run('pluginkit', ['-a', path.join(installed, 'Contents/PlugIns/Perch Extension.appex')]);

console.log(`installed ${installed}, version ${plist(installed, 'CFBundleShortVersionString')}`);
console.log('Open it to see whether the extension is on. Reload open x.com tabs.');
