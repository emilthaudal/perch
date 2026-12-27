// Perch in real browsers against a fake x.com. Run: npm run test:browser
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openX } = require('./harness.js');
const { detailUrl, homeUrl } = require('../fixtures.js');

const ENGINES = (process.env.PERCH_ENGINES ?? 'chromium,webkit,firefox').split(',');
const HOME = ['tweet-1', 'tweet-3'];
const THREAD = ['tweet-1000', 'conversationthread-author', 'conversationthread-plain', 'conversationthread-blue'];

// Polls, because content.js works on a short timer.
async function eventually(page, check, arg) {
  await page.waitForFunction(check, arg, { timeout: 5000, polling: 50 });
}

for (const engine of ENGINES) {
  describe(engine, () => {
    let x;
    before(async () => {
      x = await openX(engine);
    });
    after(() => x?.close());

    test('cleans the first page, which X puts in the HTML', { skip: engine === 'firefox' && 'see harness.js' }, async () => {
      assert.deepEqual(await x.page.evaluate(() => firstPage), HOME);
      const page = await x.page.context().newPage();
      await page.goto('https://x.com/someone/status/1000');
      assert.deepEqual(await page.evaluate(() => firstPage), THREAD);
      await page.close();
    });

    test('leaves other JSON alone', async () => {
      const same = await x.page.evaluate(() => {
        const text = '{"a":{"items":[{"entry_id":"promoted-tweet-1"}]},"b":2}';
        return [JSON.stringify(JSON.parse(text)) === text, JSON.parse('{"b":2}', (k, v) => (k ? v * 2 : v)).b, JSON.parse(5)];
      });
      assert.deepEqual(same, [true, 4, 5]);
      await assert.rejects(x.page.evaluate(() => JSON.parse('{"data":{')));
    });

    test('removes ads and sorts replies through fetch', async () => {
      const feed = await x.page.evaluate((url) => viaFetch(url), homeUrl);
      assert.deepEqual(feed, { url: homeUrl, status: 200, ids: HOME });
      assert.deepEqual((await x.page.evaluate((url) => viaFetch(url), detailUrl)).ids, THREAD);
    });

    test('handles Request and URL objects', async () => {
      assert.deepEqual((await x.page.evaluate((url) => viaFetch(url, new Request(url)), homeUrl)).ids, HOME);
      assert.deepEqual((await x.page.evaluate((url) => viaFetch(url, new URL(url)), homeUrl)).ids, HOME);
    });

    for (const type of ['', 'text', 'json']) {
      test(`rewrites XMLHttpRequest once, responseType "${type}"`, async () => {
        assert.deepEqual(await x.page.evaluate(([url, t]) => viaXhr(url, t), [homeUrl, type]), { ids: HOME, stable: true });
        assert.deepEqual((await x.page.evaluate(([url, t]) => viaXhr(url, t), [detailUrl, type])).ids, THREAD);
      });
    }

    test('hands broken JSON over untouched', async () => {
      const text = await x.page.evaluate(async () => (await fetch('/i/api/graphql/a/Broken')).text());
      assert.equal(text, '{"promoted');
    });

    test('keeps the browser’s own behaviour at the edges', async () => {
      const result = await x.page.evaluate(async () => {
        const deep = '{"data":{"entries":[{"entry_id":"promoted-1"}],"d":' + '['.repeat(60_000) + ']'.repeat(60_000) + '}}';
        const threw = (f) => {
          try {
            f();
            return false;
          } catch (err) {
            return err instanceof TypeError;
          }
        };
        const xhr = new XMLHttpRequest();
        xhr.open('GET', `data:application/json,${deep}#/graphql/a/Deep`);
        const length = await new Promise((done) => {
          xhr.onload = () => done(xhr.responseText.length);
          xhr.onerror = () => done('error');
          xhr.send();
        });
        return {
          openNeedsUrl: threw(() => new XMLHttpRequest().open('GET')),
          deepIsReadable: length > 100_000,
          oddInput: (await fetch({ url: Object.create(null), toString: () => '/i/api/graphql/a/Broken' })).status,
        };
      });
      assert.deepEqual(result, { openNeedsUrl: true, deepIsReadable: true, oddInput: 200 });
    });

    test('switches to Following, until the user picks a tab', async () => {
      const selected = () => document.querySelector('[aria-selected="true"]').dataset.pinnedTimeline;
      await eventually(x.page, () => document.querySelector('[aria-selected="true"]').dataset.pinnedTimeline === 'following');
      await x.page.click('[data-pinned-timeline="for-you"]');
      await x.page.waitForTimeout(1200);
      assert.equal(await x.page.evaluate(selected), 'for-you');
    });

    test('puts Perch’s logo in the title and favicon, and keeps doing it', async () => {
      // Off by default in the store builds, so Chromium starts without it.
      if (engine === 'chromium') {
        assert.equal(await x.page.title(), 'Home / X');
        await x.setSettings({ perchLogo: true });
      }
      const branded = (title) =>
        document.title === title &&
        !document.querySelector('link[rel="mask-icon"]') &&
        [...document.querySelectorAll('link[rel~="icon"]')].every((l) => l.href.startsWith('data:image/png'));
      await eventually(x.page, branded, 'Home · Perch');
      await x.page.evaluate(() => {
        document.title = '(3) Notifications / X';
        // The last one is X's; Perch may have added its own before it.
        [...document.querySelectorAll('link[rel~="icon"]')].at(-1).href = '/x-dot.ico';
      });
      await eventually(x.page, branded, '(3) Notifications · Perch');
    });

    test('gives X its logo back when the setting goes off', async () => {
      await x.setSettings({ perchLogo: false });
      await eventually(x.page, () => document.title === '(3) Notifications / X');
      const links = await x.page.evaluate(() => ({
        icons: [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.getAttribute('href').replace(location.origin, '')),
        masks: document.querySelectorAll('link[rel="mask-icon"]').length,
        logo: getComputedStyle(document.querySelector('a[aria-label="X"] svg')).visibility,
      }));
      assert.deepEqual(links, { icons: ['/x-dot.ico'], masks: 1, logo: 'visible' });
    });

    test('makes the header solid in the theme’s colour', async () => {
      const header = () => {
        const style = getComputedStyle(document.querySelector('[data-top-chrome]'), '::before');
        return [style.backgroundColor, style.backdropFilter];
      };
      assert.deepEqual(await x.page.evaluate(header), ['rgb(255, 255, 255)', 'none']);
      await x.page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
      assert.deepEqual(await x.page.evaluate(header), ['rgb(0, 0, 0)', 'none']);
    });

    test('hides clutter and centres the column', async () => {
      await x.page.evaluate(() => addPosts(['1', '2']));
      for (const selector of ['aside', 'nav a[href="/i/grok"]', '[data-media-upload-dropzone]', 'button[aria-label="Explain this post"] >> nth=0', 'button[aria-label="Bookmark"] >> nth=1']) {
        assert.equal(await x.page.locator(selector).isVisible(), false, selector);
      }
      // One post has counts and one doesn't; X marks up the two action rows differently.
      const rows = await x.page.evaluate(() => [...document.querySelectorAll('.actions')].map((row) => getComputedStyle(row).opacity));
      assert.deepEqual(rows, ['0.55', '0.55']);
      const font = await x.page.evaluate(() => getComputedStyle(document.querySelector('article [lang]')).fontFamily);
      assert.match(font, /^-apple-system/);
      const box = await x.page.locator('main').boundingBox();
      assert.equal(box.width, 680);
      const width = await x.page.evaluate(() => document.documentElement.clientWidth);
      assert.ok(Math.abs(box.x + box.width / 2 - width / 2) <= 1, 'column is in the middle');
    });

    // Chromium runs content.js in its own world, where the test can't count calls.
    if (engine !== 'chromium') {
      test('reads no computed styles while posts load', async () => {
        const reads = await x.page.evaluate(async () => {
          const original = window.getComputedStyle;
          let count = 0;
          window.getComputedStyle = (...args) => (count++, original(...args));
          for (let i = 0; i < 10; i++) {
            addPosts([`more-${i}`]);
            await new Promise((done) => setTimeout(done, 80));
          }
          window.getComputedStyle = original;
          return count;
        });
        assert.equal(reads, 0);
      });
    }

    test('applies setting changes without a reload', async () => {
      await x.setSettings({ styling: false, removeAds: false, sortMode: 'off' });
      await eventually(x.page, () => !document.documentElement.classList.contains('perch-style'));
      assert.equal(await x.page.locator('aside').isVisible(), true);
      assert.equal((await x.page.evaluate((url) => viaFetch(url), homeUrl)).ids.length, 3);
      assert.equal((await x.page.evaluate((url) => viaFetch(url), detailUrl)).ids[1], 'conversationthread-blue');
    });

    test('raises no errors', async () => {
      assert.deepEqual(x.errors, []);
      assert.equal(await x.page.evaluate(() => document.documentElement.dataset.perchError), undefined);
    });
  });
}
