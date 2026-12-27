// Isolated-world content script: reads settings from extension storage, hands them
// to the page script, and does the page tweaks CSS can't express on its own.
(function () {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const DEFAULTS = globalThis.PERCH_DEFAULTS;
  const root = document.documentElement;
  let settings = { ...DEFAULTS };

  // The manifest asks for the page scripts in the MAIN world, and inject.js marks
  // <html> when it runs. Safari versions that ignore "world" run it here instead,
  // where it can't see X's fetch and leaves __perchInstalled in this world. Adding the
  // files as page <script> tags covers that; inject.js exits if already installed.
  if (root.dataset.perchPage === undefined || globalThis.__perchInstalled) {
    for (const file of ['src/defaults.js', 'src/perch-core.js', 'src/inject.js']) {
      const script = document.createElement('script');
      script.src = api.runtime.getURL(file);
      script.async = false;
      script.onload = () => script.remove();
      (document.head || root).appendChild(script);
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source === window && event.data?.source === 'perch-ready') {
      window.postMessage({ source: 'perch-settings', settings }, location.origin);
    }
  });

  function apply(stored) {
    settings = { ...DEFAULTS, ...stored };
    root.classList.toggle('perch-style', Boolean(settings.styling));
    root.classList.toggle('perch-hide-composer', Boolean(settings.hideComposer));
    root.classList.toggle('perch-brand', showLogo());
    window.postMessage({ source: 'perch-settings', settings }, location.origin);
    if (showLogo()) brandHead();
    else unbrandHead();
    schedule();
  }

  // ---------- Following tab ----------

  // Matching by data-pinned-timeline (or position, as a fallback) rather than
  // label keeps it working in every UI language. X can re-select "For you" after
  // Perch switched, while it loads, so keep checking for a few seconds after
  // arriving, then leave the tabs alone. A click by the user ends it at once.
  const TAB_RETRY_MS = 500;
  const TAB_WATCH_MS = 5000;
  const TAB_GIVE_UP_MS = 10000;
  const tab = { since: 0, lastClick: 0, done: false };

  function pickFollowingTab() {
    if (location.pathname !== '/home') {
      tab.since = 0;
      tab.done = false;
      return;
    }
    if (!settings.followingTab || tab.done) return;

    const now = Date.now();
    tab.since ||= now;
    if (now - tab.since > TAB_GIVE_UP_MS) {
      tab.done = true;
      console.info('[perch] could not switch to Following; tabs found:', describeTabs());
      return;
    }

    const tabs = document.querySelectorAll('[role="tablist"] [role="tab"]');
    const following =
      document.querySelector('[role="tablist"] [role="tab"][data-pinned-timeline="following"]') ??
      (tabs.length >= 2 ? tabs[1] : null);
    const selected = following?.getAttribute('aria-selected') === 'true';
    if (selected && now - tab.since > TAB_WATCH_MS) {
      tab.done = true;
      console.info('[perch] on Following');
      return;
    }
    if (following && !selected && now - tab.lastClick >= TAB_RETRY_MS) {
      tab.lastClick = now;
      following.click();
    }
    setTimeout(schedule, TAB_RETRY_MS);
  }

  document.addEventListener(
    'click',
    (event) => {
      if (event.isTrusted && event.target.closest?.('[role="tab"]')) tab.done = true;
    },
    true,
  );

  function describeTabs() {
    return [...document.querySelectorAll('[role="tab"]')].map(
      (t) => `${t.tagName.toLowerCase()} "${t.textContent.trim()}" selected=${t.getAttribute('aria-selected')}`,
    );
  }

  // ---------- Perch icon as favicon and logo ----------

  // A data: URL (from icon-data.js) works as a favicon and in CSS without the page
  // loading anything from the extension.
  const iconDataUrl = globalThis.PERCH_ICON;

  // perch.css needs the icon as a CSS variable. It lives in Perch's own <style>
  // element, because X rewrites the inline style on <html>, which would wipe it.
  const logoStyle = document.createElement('style');
  logoStyle.id = 'perch-logo';
  logoStyle.textContent = `:root { --perch-logo: url("${iconDataUrl}"); }`;

  const showLogo = () => Boolean(settings.styling && settings.perchLogo);

  // What Perch replaced, so turning the setting off puts it back: icon links with X's
  // address (null for a link Perch added), and the mask-icon links it removed.
  const replacedIcons = new Map();
  const removedMasks = new Set();

  function replaceFavicon() {
    // Safari can show the monochrome SVG mask-icon instead; ours is a PNG, so drop it.
    for (const link of document.head.querySelectorAll('link[rel="mask-icon"]')) {
      removedMasks.add(link);
      link.remove();
    }
    const links = document.head.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]');
    for (const link of links) {
      if (link.href === iconDataUrl) continue;
      replacedIcons.set(link, link.href);
      link.href = iconDataUrl;
    }
    if (links.length === 0) {
      const link = document.createElement('link');
      link.rel = 'icon';
      link.href = iconDataUrl;
      replacedIcons.set(link, null);
      document.head.appendChild(link);
    }
  }

  // "Home / X" → "Home · Perch".
  function retitle() {
    const title = document.title;
    if (title.endsWith(' / X')) document.title = `${title.slice(0, -4)} · Perch`;
    else if (title === 'X') document.title = 'Perch';
  }

  // X rewrites the icon (to show a notification dot) and the title (on every
  // navigation). This runs from an observer on <head>, before the browser paints, so
  // neither flashes. Both functions write only when something differs, which is what
  // stops the observer from triggering itself forever.
  function brandHead() {
    if (!showLogo() || !document.head) return;
    replaceFavicon();
    retitle();
    if (!logoStyle.isConnected) document.head.appendChild(logoStyle);
  }

  function unbrandHead() {
    for (const [link, href] of replacedIcons) {
      if (href === null) link.remove();
      else link.href = href;
    }
    replacedIcons.clear();
    if (document.head) document.head.append(...removedMasks);
    removedMasks.clear();
    const title = document.title;
    if (title.endsWith(' · Perch')) document.title = `${title.slice(0, -8)} / X`;
    else if (title === 'Perch') document.title = 'X';
  }

  // ---------- Loop ----------

  // A short timer, not requestAnimationFrame: rAF callbacks scheduled from this
  // content script never fired in Safari, which left every tweak below dead.
  const TICK_DELAY_MS = 60;
  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      try {
        tick();
        delete root.dataset.perchError;
      } catch (err) {
        // Visible from the page and Web Inspector, since the isolated world's
        // console is easy to miss.
        root.dataset.perchError = String(err);
        console.warn('[perch] tick failed', err);
      }
    }, TICK_DELAY_MS);
  }

  // Runs up to 16 times a second while X renders, so it must stay nearly free: no
  // layout or style reads and no queries over the timeline.
  function tick() {
    root.classList.toggle('perch-home', location.pathname === '/home');
    pickFollowingTab();
  }

  // ---------- Start ----------

  // This runs last on purpose: apply() uses `let` state declared above, and calling
  // it earlier throws and kills the whole script.
  apply({});
  const load = () =>
    api.storage.local.get(null).then(apply, (err) => console.warn('[perch] could not read settings', err));
  load();
  api.storage.onChanged.addListener((_changes, area) => {
    if (area === 'local') load();
  });

  // <head> doesn't exist yet at document_start. Catch it as the parser adds it, so
  // X's icon links are swapped before Safari picks a tab icon.
  function whenPresent(name, then) {
    if (document[name]) {
      then(document[name]);
      return;
    }
    const waiting = new MutationObserver(() => {
      if (!document[name]) return;
      waiting.disconnect();
      then(document[name]);
    });
    waiting.observe(root, { childList: true });
  }

  whenPresent('head', (head) => {
    brandHead();
    // characterData catches X rewriting the <title> text in place.
    new MutationObserver(brandHead).observe(head, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['href'],
    });
  });

  // X navigates without loading a page, so new content is the sign of a new route.
  whenPresent('body', (body) => {
    new MutationObserver(schedule).observe(body, { childList: true, subtree: true });
    schedule();
  });
})();
