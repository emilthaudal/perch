// Runs in the page's own JavaScript world at document_start, before X's code, and
// passes X's timeline data through PerchCore.transform. That data arrives two ways:
//   - the first page is inside the HTML, as JSON text that X hands to JSON.parse
//   - everything after that comes from GraphQL, through fetch or XMLHttpRequest
// Whatever goes wrong here, X must still get its original response.
(function () {
  'use strict';
  if (window.__perchInstalled || !window.PerchCore) return;
  window.__perchInstalled = true;
  // Tells content.js that the browser ran this file in the page's world.
  document.documentElement.dataset.perchPage = '';

  const { operationName, focalIdFromUrl, focalIdFromPath, needsTransform, transform } = window.PerchCore;
  const parseJson = JSON.parse;
  let settings = { ...window.PERCH_DEFAULTS };
  const focalAuthors = new Map();

  // The content script can't share variables with this world, so it posts settings.
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'perch-settings') return;
    settings = { ...window.PERCH_DEFAULTS, ...event.data.settings };
  });
  window.postMessage({ source: 'perch-ready' }, location.origin);
  console.info('[perch] active');

  // `name` is only for the console: the GraphQL operation, or "first page".
  function rewriteJson(json, name, focalId) {
    try {
      const stats = {};
      const changed = transform(json, focalId, settings, focalAuthors, stats);
      if (stats.isThread || stats.adsRemoved > 0) {
        const replies = stats.isThread ? `replies ${stats.repliesSorted ? 'sorted' : 'NOT sorted'}, ` : '';
        console.info(`[perch] ${name}: ${replies}${stats.adsRemoved} ads removed`);
      }
      return changed;
    } catch (err) {
      console.warn('[perch] transform failed, showing the original response', err);
      return false;
    }
  }

  // Returns the same string when there is nothing to change. Rewritten text starts with
  // a space, which JSON allows, so the JSON.parse wrapper below doesn't rewrite it a
  // second time without knowing which thread it belongs to.
  function rewriteText(text, url) {
    if (!needsTransform(text, settings)) return text;
    let json;
    try {
      json = parseJson(text);
    } catch {
      return text;
    }
    return rewriteJson(json, operationName(url), focalIdFromUrl(url)) ? ` ${JSON.stringify(json)}` : text;
  }

  // ---------- First page ----------

  // X calls JSON.parse a lot, so everything but a GraphQL response must fall through
  // at once.
  JSON.parse = function (text, reviver) {
    const json = parseJson(text, reviver);
    if (typeof text === 'string' && text.startsWith('{"data":{') && needsTransform(text, settings)) {
      rewriteJson(json, 'first page', focalIdFromPath(location.pathname));
    }
    return json;
  };

  // ---------- fetch ----------

  function requestUrl(input) {
    try {
      return typeof input === 'string' ? input : (input?.url ?? String(input));
    } catch {
      return '';
    }
  }

  async function rewriteResponse(response, url) {
    if (!response.ok || !(response.headers.get('content-type') || '').includes('json')) return response;
    try {
      const text = await response.clone().text();
      const out = rewriteText(text, url);
      if (out === text) return response;
      const rewritten = new Response(out, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
      // A constructed Response has an empty url; callers may read it.
      Object.defineProperty(rewritten, 'url', { value: response.url });
      return rewritten;
    } catch {
      return response;
    }
  }

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const pending = originalFetch.apply(this, args);
    const url = requestUrl(args[0]);
    return operationName(url) ? pending.then((response) => rewriteResponse(response, url)) : pending;
  };

  // ---------- XMLHttpRequest ----------

  // One entry per GraphQL request: { url, done, value }. X reads response and
  // responseText several times, so the rewrite happens once and is kept.
  const tracked = new WeakMap();
  const proto = XMLHttpRequest.prototype;
  const originalOpen = proto.open;
  proto.open = function (method, url, ...rest) {
    const target = requestUrl(url);
    if (operationName(target)) tracked.set(this, { url: target, done: false, value: undefined });
    else tracked.delete(this);
    return originalOpen.call(this, method, url, ...rest);
  };

  for (const prop of ['responseText', 'response']) {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    if (!desc?.get) continue;
    Object.defineProperty(proto, prop, {
      ...desc,
      get() {
        const request = tracked.get(this);
        const isText = this.responseType === '' || this.responseType === 'text';
        const isJson = this.responseType === 'json' && prop === 'response';
        if (!request || this.readyState !== 4 || !(isText || isJson)) return desc.get.call(this);
        if (!request.done) {
          const raw = desc.get.call(this);
          if (isText) request.value = rewriteText(raw, request.url);
          else {
            if (raw) rewriteJson(raw, operationName(request.url), focalIdFromUrl(request.url));
            request.value = raw;
          }
          request.done = true;
        }
        return request.value;
      },
    });
  }
})();
