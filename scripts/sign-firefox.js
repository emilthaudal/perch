// Builds, then has Mozilla sign dist/firefox as an unlisted add-on.
// Needs WEB_EXT_API_KEY and WEB_EXT_API_SECRET in ~/.config/perch/amo.env.
// Mozilla signs each version once, so bump the version first.
// Run: npm run sign:firefox
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
process.loadEnvFile(path.join(os.homedir(), '.config/perch/amo.env'));
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit' });

run('node', ['scripts/build.js']);
try {
  run('npx', [
    '--yes', 'web-ext@10', 'sign',
    '--source-dir', 'dist/firefox',
    '--artifacts-dir', 'dist/signed',
    '--channel', 'unlisted',
  ]);
} catch {
  console.error('Not signed; Mozilla’s reason is above.');
  process.exit(1);
}
