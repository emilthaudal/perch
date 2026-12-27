# Perch

A browser extension for a calmer X, in Safari (Mac and iPhone), Chrome and Firefox:

- **Replies ranked by likes.** The author's own replies come first, then people you follow, then everyone else by likes. Replies from blue checks need 3× the likes to rank the same; you can change that.
- **No ads.** They are taken out of X's data before the page shows them.
- **Following first** when you open the home timeline.
- **One centred column.** No sidebar, Grok or Premium offers, and quiet blue checks.

Each of these has a switch in the popup. Perch can also put its bird in place of X's logo and tab icon. It collects nothing and talks to no server ([privacy](PRIVACY.md)). It's an independent project, not affiliated with X Corp.

## Install

Downloads are on the [releases page](https://github.com/emilthaudal/perch/releases).

- **Firefox:** drag the `.xpi` into a Firefox window. It's signed by Mozilla.
- **Chrome, Edge, Brave:** unzip the Chrome download, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick the folder.
- **Safari on a Mac:** build it yourself, which needs Xcode with your Apple ID added under Settings → Accounts:
  ```sh
  npm run install:safari
  ```
  This puts Perch in `/Applications`. Open it, choose **Open Safari Settings**, turn on Perch and allow it on x.com. If Perch isn't in the list, turn on **Allow unsigned extensions** under Settings → Developer; Safari forgets that one when it quits.
- **iPhone (paid Apple Developer account):** run the **Perch (iOS)** scheme from `Perch/Perch.xcodeproj` on your phone. Then go to Settings → Apps → Safari → Extensions, turn on Perch and allow it on x.com.

## Develop

You need Node 22 or newer.

```sh
npm install
npx playwright install chromium webkit firefox   # once, for the browser tests
npm run check                                    # everything CI runs
```

[AGENTS.md](AGENTS.md) explains how the code fits together, every command, what to do when X changes something, and how to release. [DESIGN.md](DESIGN.md) covers the look.

## License

[MIT](LICENSE)
