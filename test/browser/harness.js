// Opens the fake x.com (x.html) with Perch in it.
//   chromium         the real built extension, dist/chrome
//   webkit, firefox  Perch's scripts in the page with a stubbed extension API, because
//                    Playwright can't load extensions there
// The firefox run leaves the page scripts to content.js's <script> tag fallback, for
// Safari versions without "world": "MAIN". They arrive too late for the first page.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const playwright = require('playwright');
const { FOCAL_ID, AUTHOR_ID, post, ad, reply, thread, home } = require('../fixtures.js');

const root = path.join(__dirname, '../..');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };

const responses = {
  HomeTimeline: home([post('1', 50), ad('2', 40), post('3', 30)]),
  TweetDetail: thread([
    post(FOCAL_ID, 9999, { user: AUTHOR_ID }),
    reply('blue', 900, { blue: true, likes: 20 }),
    reply('plain', 800, { likes: 10 }),
    reply('author', 700, { user: AUTHOR_ID }),
    ad('9', 600),
  ]),
};

function stubHead(engine, stored) {
  const pageScripts = engine === 'webkit' ? ['src/defaults.js', 'src/perch-core.js', 'src/inject.js'] : [];
  const src = (file) => `<script src="/__perch/${file}"></script>`;
  return `<script>
    window.__stored = ${JSON.stringify(stored)};
    window.__listeners = [];
    window.browser = {
      runtime: { getURL: (f) => '/__perch/' + f, getManifest: () => ({ version: '1.2.3' }) },
      storage: {
        local: {
          get: async () => ({ ...window.__stored }),
          set: async (values) => { Object.assign(window.__stored, values); window.__listeners.forEach((f) => f({}, 'local')); },
        },
        onChanged: { addListener: (f) => window.__listeners.push(f) },
      },
    };
  </script>
  <link rel="stylesheet" href="/__perch/styles/perch.css">
  ${[...pageScripts, 'src/defaults.js', 'src/icon-data.js', 'src/content.js'].map(src).join('')}`;
}

async function serve(context, head) {
  await context.route(/^https:\/\/x\.com\//, async (route) => {
    const url = new URL(route.request().url());
    const operation = /\/graphql\/[^/]+\/(\w+)/.exec(url.pathname)?.[1];
    if (operation) {
      if (operation === 'Broken') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"promoted' });
      return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', json: responses[operation] });
    }
    if (url.pathname.startsWith('/__perch/')) {
      const file = path.join(root, 'extension', url.pathname.slice('/__perch/'.length));
      return route.fulfill({ contentType: TYPES[path.extname(file)], body: fs.readFileSync(file) });
    }
    if (path.extname(url.pathname)) return route.fulfill({ status: 404, body: '' });
    const first = JSON.stringify(responses[url.pathname.includes('/status/') ? 'TweetDetail' : 'HomeTimeline']);
    const html = fs
      .readFileSync(path.join(__dirname, 'x.html'), 'utf8')
      .replace('<!--PERCH_HEAD-->', () => head)
      .replace('<!--FIRST_PAGE-->', () => first);
    return route.fulfill({ contentType: 'text/html', body: html });
  });
}

// Returns { page, popup (chromium only), setSettings, errors, close }.
async function openX(engine, { stored = {} } = {}) {
  const viewport = { width: 1280, height: 800 };
  const errors = [];
  let context;
  let close;
  let setSettings;
  let popup;

  if (engine === 'chromium') {
    const dir = path.join(root, 'dist/chrome');
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'perch-test-'));
    context = await playwright.chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      viewport,
      args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
    });
    close = async () => {
      await context.close();
      fs.rmSync(profile, { recursive: true, force: true });
    };
    await serve(context, '');
    // Settings can only be written from an extension page. The id is derived from the path.
    popup = await context.newPage();
    await popup.goto('chrome://extensions');
    const id = await popup.evaluate(async () => (await chrome.developerPrivate.getExtensionsInfo())[0].id);
    await popup.goto(`chrome-extension://${id}/popup/popup.html`);
    setSettings = (values) => popup.evaluate((v) => chrome.storage.local.set(v), values);
    if (Object.keys(stored).length > 0) await setSettings(stored);
  } else {
    const browser = await playwright[engine].launch();
    context = await browser.newContext({ viewport });
    close = () => browser.close();
    await serve(context, stubHead(engine, stored));
  }

  const page = await context.newPage();
  setSettings ??= (values) => page.evaluate((v) => window.browser.storage.local.set(v), values);
  page.on('pageerror', (err) => errors.push(err));
  await page.goto('https://x.com/home');
  return { page, popup, setSettings, errors, close };
}

module.exports = { openX };
