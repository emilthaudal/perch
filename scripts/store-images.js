// Draws the store pictures into store/: screenshots of 1280×800 and the 440×280 tile.
// The popup is the real one; the posts and people are made up.
// Run: npm run store:images
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const popupHtml = fs.readFileSync(path.join(root, 'extension/popup/popup.html'), 'utf8');
const bird = /<svg class="bird"[^]*?<\/svg>/.exec(popupHtml)[0];
const branch = /<svg class="branch"[^]*?<\/svg>/.exec(popupHtml)[0];

const style = `<style>
  * { box-sizing: border-box; margin: 0; }
  body { position: relative; overflow: hidden; height: 100vh; font: 16px/1.45 BlinkMacSystemFont, system-ui, sans-serif; color: #161c24;
    background: linear-gradient(#22303f, #0e141b); }
  h1 { font-size: 44px; line-height: 1.12; font-weight: 600; letter-spacing: -0.02em; color: #f4efe6; }
  h1 span { color: #a9b0b6; }
  .bird, .branch { position: absolute; }
  .panel { position: absolute; background: #fbfaf7; border-radius: 16px; overflow: hidden; }
  .post { display: flex; gap: 12px; padding: 16px 20px; }
  .post + .post { border-top: 1px solid rgb(22 28 36 / 10%); }
  .face { flex: none; width: 40px; height: 40px; border-radius: 50%; }
  .who { font-weight: 600; } .who span, .likes { font-weight: 400; color: #626870; }
  .likes { margin-top: 4px; font-size: 14px; font-variant-numeric: tabular-nums; }
</style>`;

const post = (colour, name, note, text, likes) => `<div class="post"><div class="face" style="background:${colour}"></div>
  <div><p class="who">${name} <span>${note}</span></p><p>${text}</p><p class="likes">♡ ${likes}</p></div></div>`;

const thread = `${style}
  <h1 style="position:absolute;left:72px;top:96px;width:440px">The best replies first. <span>Not the paid ones, and no ads in between.</span></h1>
  ${branch}${bird}
  <style>.branch{left:0;bottom:120px;width:100%;height:36px}.bird{left:180px;bottom:139px;height:128px}</style>
  <div class="panel" style="left:584px;top:64px;width:624px">
    ${post('#c9a26b', 'Maja', 'posted this', 'What is one small thing that made your kitchen better?', '1,204')}
    ${post('#c9a26b', 'Maja', 'author', 'Mine was moving the bin next to the cutting board.', '86')}
    ${post('#7d9a8c', 'Jonas', 'you follow', 'A magnet strip for the knives. The drawer is finally safe.', '41')}
    ${post('#8d86b8', 'Priya', '', 'Clear jars. I stopped buying rice I already had.', '612')}
    ${post('#b87f72', 'Tom', '', 'A lamp under the top cupboards. I use it every day.', '377')}
    ${post('#6f93b0', 'Aiko', 'blue check, counts as 180', 'Sharpening the knives I had instead of buying new ones.', '540')}
  </div>`;

const settings = (popup) => `${style}
  <h1 style="position:absolute;left:72px;top:96px;width:480px">Every part has a switch. <span>Keep what you like and turn off the rest.</span></h1>
  ${branch}${bird}
  <style>.branch{left:0;bottom:120px;width:100%;height:36px}.bird{left:180px;bottom:139px;height:128px}</style>
  <img class="panel" style="left:768px;top:50%;transform:translateY(-50%);height:704px" src="data:image/png;base64,${popup}">`;

const tile = `${style}<h1 style="position:absolute;left:32px;top:32px;font-size:36px">Perch<br><span style="font-size:20px">A calmer X</span></h1>
  ${branch}${bird}<style>.branch{left:0;bottom:36px;width:100%;height:20px}.bird{right:56px;bottom:47px;height:112px}</style>`;

(async () => {
  const out = path.join(root, 'store');
  fs.mkdirSync(out, { recursive: true });

  // Chromium draws the switches as checkboxes, which is what Chrome and Firefox show.
  const browser = await chromium.launch();
  const popupPage = await browser.newPage({ viewport: { width: 320, height: 100 }, deviceScaleFactor: 3 });
  await popupPage.addInitScript((version) => {
    window.browser = {
      runtime: { getManifest: () => ({ version }) },
      storage: { local: { get: async () => ({ perchLogo: false }), set: async () => {} } },
    };
  }, require('../package.json').version);
  await popupPage.goto(`file://${path.join(root, 'extension/popup/popup.html')}`);
  await popupPage.waitForSelector('form[data-ready]');
  const popup = (await popupPage.screenshot({ fullPage: true })).toString('base64');

  const draw = async (name, width, height, html) => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: path.join(out, name) });
    await page.close();
    console.log(`store/${name}`);
  };
  await draw('screenshot-1-replies.png', 1280, 800, thread);
  await draw('screenshot-2-settings.png', 1280, 800, settings(popup));
  await draw('tile.png', 440, 280, tile);
  await browser.close();
})();
