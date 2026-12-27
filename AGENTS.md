# Working on Perch

Plain JavaScript and CSS with no bundler and no runtime dependencies. The files in `extension/` are what ships. Node and Playwright are only for tests and scripts.

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Unit, fuzz and project tests, about 1 s, no browser |
| `npm run test:browser` | Builds, then runs Perch on a fake x.com in Chromium, WebKit and Firefox. `PERCH_ENGINES=webkit` picks one |
| `npm run lint` | Mozilla's add-on linter on the Firefox build |
| `npm run check` | All of the above. Run it before you push; CI runs the same |
| `npm run check:live [url]` | Checks the installed Safari extension on the real x.com. Mac only, signed in to X |
| `npm run fuzz` | The fuzz tests with 200,000 cases each, about a minute |
| `npm run bench` | Times the data rewriting |
| `npm run build` | `dist/chrome/`, `dist/firefox/` and a zip of each |
| `npm run install:safari` | Builds the Mac app and installs it in `/Applications` |
| `npm run version:set 1.2.3` | Sets the version in every file that has it |
| `npm run publish:firefox` | Submits the Firefox build to addons.mozilla.org, public |
| `npm run store:images` | Redraws the store screenshots in `store/` |

## How it fits together

| File | Runs in | Job |
| --- | --- | --- |
| `extension/src/perch-core.js` | page and Node | Pure functions: find ads, rank replies. No DOM |
| `extension/src/inject.js` | the page's world | Passes X's data through `perch-core.js` |
| `extension/src/content.js` | the extension's world | Reads settings, sets classes on `<html>`, picks the Following tab, sets icon and title |
| `extension/styles/perch.css` | page | The whole look, scoped to `html.perch-style` |
| `extension/src/defaults.js` | all three, and the popup | Setting names and defaults |
| `extension/popup/` | popup | Settings |
| `Perch/` | Mac and iOS app | A shell Safari needs around the extension. It references `extension/` directly |

**X's data arrives two ways, and both matter.**

1. The first page (opening a link, a reload) is JSON text inside the HTML, which X passes to `JSON.parse`. `inject.js` wraps `JSON.parse` for this.
2. Everything after that comes from GraphQL through `fetch` or `XMLHttpRequest`, which `inject.js` also wraps.

A thread is recognised by the key `threaded_conversation_with_injections_v2`. X orders entries by sort index, not array position, so ranking hands the existing indexes out again in Perch's order.

Settings go from extension storage to `content.js`, and from there to `inject.js` with `postMessage`.

## Rules

- **X must keep working when Perch fails.** Any error in `inject.js` hands over the original response, and `fetch`, `XMLHttpRequest` and `JSON.parse` otherwise behave as the browser made them. `perch-core.js` must not throw on any input; the fuzz tests check that.
- **Select by meaning.** In CSS and `content.js`, use element names, `role`, `aria-label`, `href`, `data-*` and X's `--x-*` variables. X's class names change often.
- **Keep the page fast.** The observer in `content.js` runs all the time while X renders: no style or layout reads there, and no queries over the timeline. A browser test checks the first part. In `inject.js`, check the text before parsing it.
- **Read both key styles.** X has used `entryId` and `entry_id`, `itemContent` and `content`. The helpers at the top of `perch-core.js` read either.
- **No captured data in git.** X's responses hold other people's posts. Tests use made-up data from `test/fixtures.js`.
- **The store builds differ in one default.** `scripts/build.js` turns `perchLogo` off for Chrome and Firefox, because the stores could take a replaced X logo for impersonation. Safari keeps it on.
- A new setting goes in `defaults.js` and `popup.html`; a test fails if they differ.
- After changing `extension/images/icon-64.png`, run `node scripts/embed-icon.js`.
- Read `DESIGN.md` before changing the popup or the app window.

Traps that have cost time before:

- `requestAnimationFrame` callbacks from `content.js` never fire in Safari. Use a timer.
- Chrome injects a file only once per page across both worlds. `scripts/build.js` gives the page its own copy of `defaults.js` for that reason.
- `content.js` calls `apply()` last, after all its `let` state is declared. Calling it earlier throws and stops the whole script.
- Xcode registers every build with Safari, which may then load an old copy. `install:safari` unregisters the others.

## When X changes something

1. Run `npm run check:live` for the home timeline, and again with a thread's address. Each ✖ names what broke. It also lists the replies' likes in order.
2. **Layout:** find the new structure in Web Inspector, fix the selector in `perch.css`, and make `test/browser/x.html` look like the new page.
3. **Ads or sorting:** look for `[perch]` lines in the page's console. "replies NOT sorted" or no line at all means the data changed. Find the response with `conversationthread-` in it (the HTML itself, or a `TweetDetail` request) and compare its keys with `perch-core.js`. Then update `test/fixtures.js` to the new shape.
4. `npm run check`, `npm run install:safari`, and step 1 again.

`Open on Following` can be off in the stored settings, so a home timeline on For you isn't always a bug.

## Release

1. `npm run version:set <version>`, then merge to `main` with CI green.
2. `npm run publish:firefox`. It submits a **public** version to addons.mozilla.org, with the listing text from `store/firefox.json`. It needs `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` in `~/.config/perch/amo.env`. Mozilla takes each version once, so a mistake means a new version. A 403 about the Distribution Agreement means the account owner has to accept new terms on the page it links to; never do that for them. The version isn't used up, so run it again afterwards.
3. Chrome: upload `dist/perch-chrome-<version>.zip` in the developer dashboard. `store/chrome.md` has every answer the forms ask for.
4. Create the GitHub release `v<version>` from `main` with `dist/perch-chrome-<version>.zip` and, once Mozilla has approved it, the signed `.xpi` as `perch-firefox-<version>.xpi`.
5. `npm run install:safari`, then `npm run check:live`.
