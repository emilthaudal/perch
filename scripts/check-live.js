// Checks the installed Safari extension against the real x.com, because X changes its
// page and data without notice and the tests only know a fake one.
// Opens its own Safari window, reads structure and counts (never post text), then
// closes it. You must be signed in to X, and Safari needs Settings → Developer →
// "Allow JavaScript from Apple Events".
//
//   npm run check:live                                     the home timeline
//   npm run check:live https://x.com/someone/status/123    a thread
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const url = process.argv[2] ?? 'https://x.com/home';
if (!/^https:\/\/x\.com\/[\w/]*$/.test(url)) {
  console.error('usage: npm run check:live [https://x.com/…]');
  process.exit(1);
}
const { version } = require(path.join(__dirname, '../package.json'));
const osa = (script, ...args) => execFileSync('osascript', ['-', ...args], { input: script, encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Runs in the page.
function probe() {
  const all = (selector) => [...document.querySelectorAll(selector)];
  const shown = (selector) => all(selector).filter((el) => el.getClientRects().length > 0).length;
  const html = document.documentElement;
  const main = document.querySelector('main')?.getBoundingClientRect();
  const chrome = document.querySelector('[data-top-chrome]');
  const text = document.querySelector('article [lang]');
  const isAd = (el) => [...el.querySelectorAll('span, div')].some((s) => s.textContent === 'Ad');
  const styled = html.classList.contains('perch-style');
  const wide = innerWidth >= 1000;
  // [what, passed, detail]. A selector that finds nothing means X renamed something.
  const checks = [
    ['page script runs', Boolean(window.__perchInstalled)],
    ['content script has no error', !html.dataset.perchError, html.dataset.perchError],
    ['styling is on', styled],
    ['posts are found', all('main article').length > 0, all('main article').length],
    ['no ads', !all('main article').some(isAd), all('main article').filter(isAd).length],
    ['title and icon follow the logo setting', [document.title.endsWith('Perch'), all('link[rel~="icon"]').every((l) => l.href.startsWith('data:'))].every((on) => on === html.classList.contains('perch-brand'))],
    ['navigation is found', all('nav[aria-label="Primary"]').length === 1],
    ['logo is found', all('a[aria-label="X"][href="/home"]').length > 0],
    ['sidebar is found and hidden', all('div:has(> main) > aside').length === 1 && shown('aside') === 0],
    ['column is centred', !wide || (main && Math.abs(main.x + main.width / 2 - html.clientWidth / 2) <= 1), main && [main.x, main.width, html.clientWidth]],
    ['header is found and solid', chrome && !getComputedStyle(chrome, '::before').backgroundColor.includes('rgba')],
    ['Perch’s font reaches posts', text && !getComputedStyle(text).fontFamily.includes('TwitterChirp')],
    ['Grok and bookmark buttons are hidden', shown('article button[aria-label*="Grok"], article button[aria-label="Explain this post"], article [data-engagement-action="bookmark"] button') === 0],
    ['action rows are found', all('article [data-engagement-action="bookmark"]').length > 0],
  ];
  // Order and likes of the replies, to compare with Perch's ranking by eye.
  const likes = (article) =>
    [...article.querySelectorAll('button')].map((b) => /^([\d.,KM]+) like/i.exec(b.getAttribute('aria-label') ?? '')?.[1]).find(Boolean) ?? '0';
  const replies = all('main li[data-key^="conversationthread-"]')
    .filter((li) => li.querySelector('article'))
    .sort((a, b) => a.dataset.index - b.dataset.index)
    .map((li) => li.querySelector('article'))
    .map((article) => likes(article) + (article.querySelector('svg[aria-label="Verified account"]') ? ' (blue)' : ''));
  return JSON.stringify({ checks, replies });
}

(async () => {
  const id = osa(
    `on run argv
      tell application "Safari"
        make new document with properties {URL:item 1 of argv}
        return id of window 1
      end tell
    end run`,
    url,
  );
  try {
    await sleep(10_000);
    const out = osa(
      `on run argv
        tell application "Safari" to return do JavaScript (item 2 of argv) in current tab of window id ((item 1 of argv) as integer)
      end run`,
      id,
      `(${probe})()`,
    );
    const { checks, replies } = JSON.parse(out);
    console.log(`Perch ${version} in this repo, on ${url}`);
    for (const [what, passed, detail] of checks) {
      console.log(`${passed ? '✔' : '✖'} ${what}${!passed && detail != null ? ` (${detail})` : ''}`);
      if (!passed) process.exitCode = 1;
    }
    if (replies.length > 0) console.log(`replies, by likes: ${replies.join(', ')}`);
  } finally {
    osa(
      `on run argv
        tell application "Safari" to close window id ((item 1 of argv) as integer)
      end run`,
      id,
    );
  }
})();
