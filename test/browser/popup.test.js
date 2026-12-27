// The settings popup, in the real Chromium extension. Run: npm run test:browser
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openX } = require('./harness.js');

let x;
let popup;
before(async () => {
  x = await openX('chromium', { stored: { bluePenalty: '10', removeAds: false } });
  popup = x.popup;
  await popup.reload();
  await popup.waitForSelector('form[data-ready]');
});
after(() => x?.close());

const stored = () => popup.evaluate(() => chrome.storage.local.get(null));

test('shows stored values over the defaults', async () => {
  assert.equal(await popup.locator('[name="bluePenalty"]').inputValue(), '10');
  assert.equal(await popup.locator('[name="removeAds"]').isChecked(), false);
  assert.equal(await popup.locator('[name="styling"]').isChecked(), true);
});

test('saves a change, by clicking anywhere on the row', async () => {
  await popup.getByText('Remove ads').click();
  await popup.locator('[name="sortMode"]').selectOption('engagement');
  assert.deepEqual(await stored(), { bluePenalty: '10', removeAds: true, sortMode: 'engagement' });
});

test('disables settings that have no effect', async () => {
  const disabled = (name) => popup.locator(`[name="${name}"]`).isDisabled();
  await popup.locator('[name="sortMode"]').selectOption('off');
  assert.deepEqual([await disabled('bluePenalty'), await disabled('boostFollowing')], [true, true]);
  await popup.locator('[name="styling"]').uncheck();
  assert.equal(await disabled('hideComposer'), true);
  await popup.locator('[name="sortMode"]').selectOption('likes');
  assert.equal(await disabled('bluePenalty'), false);
});

test('fits a 304px popup without scrolling sideways', async () => {
  await popup.setViewportSize({ width: 304, height: 600 });
  assert.equal(await popup.evaluate(() => document.documentElement.scrollWidth), 304);
});
