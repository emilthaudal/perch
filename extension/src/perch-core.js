// Pure functions that rewrite X's GraphQL responses before the page renders them.
// Loaded into the page (MAIN world) and required by the Node tests.
(function (root) {
  'use strict';

  const GRAPHQL_OP = /\/graphql\/[^/]+\/([A-Za-z0-9_]+)/;

  // Only a post with its replies has this key, whatever X calls the request.
  const THREAD_KEY = 'threaded_conversation_with_injections_v2';

  function operationName(url) {
    const m = GRAPHQL_OP.exec(String(url || ''));
    return m ? m[1] : null;
  }

  function focalIdFromUrl(url) {
    try {
      const vars = new URL(url, 'https://x.com').searchParams.get('variables');
      if (!vars) return null;
      const parsed = JSON.parse(vars);
      return parsed.focalTweetId ?? parsed.focal_tweet_id ?? null;
    } catch {
      return null;
    }
  }

  // X's responses used camelCase keys (entryId, sortIndex, itemContent) until a
  // November 2026 redesign moved to snake_case (entry_id, sort_index, and the
  // item's content under `content`). These helpers read either shape.
  function idOf(entry) {
    return entry?.entryId ?? entry?.entry_id;
  }

  function sortIndexOf(entry) {
    return entry?.sortIndex ?? entry?.sort_index;
  }

  function setSortIndex(entry, value) {
    if ('sort_index' in entry && !('sortIndex' in entry)) entry.sort_index = value;
    else entry.sortIndex = value;
  }

  // The item payload of an entry (content.itemContent / content.content) or of a
  // module item (item.itemContent / item.content).
  function itemContentOf(holder) {
    if (!holder) return undefined;
    if (holder.itemContent) return holder.itemContent;
    const inner = holder.content;
    return inner && typeof inner === 'object' && !Array.isArray(inner) && !inner.items ? inner : undefined;
  }

  function unwrapTweet(result) {
    return result && result.__typename === 'TweetWithVisibilityResults' ? result.tweet : result;
  }

  function isMarkedPromoted(entry) {
    if (!entry || typeof entry !== 'object') return false;
    const id = idOf(entry);
    if (typeof id === 'string' && /(^|-)promoted-/.test(id)) return true;
    const itemContent = itemContentOf(entry.content) ?? itemContentOf(entry.item);
    return Boolean(itemContent?.promotedMetadata || itemContent?.promoted_metadata);
  }

  function isPromoted(entry) {
    if (isMarkedPromoted(entry)) return true;
    // X injects ads into threads as reply modules that hold only a promoted tweet.
    // Dropping just the tweet would leave an empty module behind, so drop the module.
    const items = entry?.content?.items;
    return Array.isArray(items) && items.length > 0 && items.every(isMarkedPromoted);
  }

  const LIST_KEYS = ['entries', 'items', 'moduleItems', 'module_items'];

  // Subtrees that never hold a timeline. Posts and profiles are most of a response,
  // so skipping them is most of the speed.
  const SKIP_KEYS = new Set(['tweet_results', 'user_results']);

  // Removes promoted entries anywhere in the response. Returns how many it removed.
  // Walks with its own stack, so a deeply nested response can't overflow the call stack.
  function stripAds(json) {
    let removed = 0;
    const stack = [json];
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) {
        for (const child of node) stack.push(child);
        continue;
      }
      for (const key of LIST_KEYS) {
        const list = node[key];
        if (!Array.isArray(list)) continue;
        const kept = list.filter((e) => !isPromoted(e));
        if (kept.length === list.length) continue;
        removed += list.length - kept.length;
        node[key] = kept;
      }
      for (const key of Object.keys(node)) {
        if (!SKIP_KEYS.has(key)) stack.push(node[key]);
      }
    }
    return removed;
  }

  function firstTweetOfModule(entry) {
    return unwrapTweet(itemContentOf(entry?.content?.items?.[0]?.item)?.tweet_results?.result);
  }

  function authorOf(tweet) {
    return tweet?.core?.user_results?.result ?? null;
  }

  // Counts arrive as numbers, but a string or a missing field must not turn a sum
  // into text or a sort into NaN.
  function count(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  // Higher tier always wins; score breaks ties inside a tier.
  function rankReply(entry, settings, focalAuthorId) {
    const tweet = firstTweetOfModule(entry);
    if (!tweet) return { tier: 2, score: 0 };

    const user = authorOf(tweet);
    const following = Boolean(user?.relationship_perspectives?.following ?? user?.legacy?.following);
    const blue = Boolean(user?.is_blue_verified ?? user?.verification?.is_blue_verified);
    const counts = tweet.counts ?? tweet.legacy ?? {};
    
    let score = count(counts.favorite_count);
    if (settings.sortMode === 'engagement') {
      score += 2 * count(counts.reply_count) + count(counts.retweet_count) + count(counts.quote_count);
    }

    if (user?.rest_id && user.rest_id === focalAuthorId) return { tier: 4, score };
    if (following && settings.boostFollowing) return { tier: 3, score };
    if (blue && !following) {
      if (settings.bluePenalty === 'bottom') return { tier: 1, score };
      score /= count(settings.bluePenalty) || 1;
    }
    return { tier: 2, score };
  }

  function toBigInt(value) {
    try {
      return BigInt(value);
    } catch {
      return null;
    }
  }

  // X's client orders timeline entries by sortIndex, not by array position, so we
  // hand the existing sortIndex values out again in our order and also reorder the array.
  function sortReplyEntries(entries, settings, focalAuthorId) {
    const positions = [];
    entries.forEach((e, i) => {
      const id = idOf(e);
      if (typeof id === 'string' && id.startsWith('conversationthread-')) positions.push(i);
    });
    if (positions.length < 2) return false;

    const modules = positions.map((i) => entries[i]);
    const indexes = modules.map((m) => ({ raw: sortIndexOf(m), n: toBigInt(sortIndexOf(m)) }));
    // Handing out an index we can't order would scramble the thread; keep X's order.
    if (indexes.some(({ n }) => n === null)) return false;
    indexes.sort((a, b) => (a.n > b.n ? -1 : a.n < b.n ? 1 : 0));

    const ranked = modules
      .map((m, i) => ({ m, i, r: rankReply(m, settings, focalAuthorId) }))
      .sort((a, b) => b.r.tier - a.r.tier || b.r.score - a.r.score || a.i - b.i);

    ranked.forEach(({ m }, k) => {
      setSortIndex(m, indexes[k].raw);
      entries[positions[k]] = m;
    });
    return true;
  }

  // focalAuthors caches focal tweet id -> author id, because "load more replies"
  // pages don't include the focal tweet.
  function sortReplies(json, focalId, settings, focalAuthors) {
    const instructions = json?.data?.[THREAD_KEY]?.instructions;
    if (!Array.isArray(instructions)) return false;

    const addEntries = instructions.filter(
      (i) => (i?.type ?? i?.__typename) === 'TimelineAddEntries' && Array.isArray(i.entries),
    );
    for (const instr of addEntries) {
      const focal = instr.entries.find((e) => idOf(e) === `tweet-${focalId}`);
      const id = authorOf(unwrapTweet(itemContentOf(focal?.content)?.tweet_results?.result))?.rest_id;
      if (id && focalId) focalAuthors.set(focalId, id);
    }
    const focalAuthorId = focalAuthors.get(focalId) ?? null;

    let changed = false;
    for (const instr of addEntries) {
      changed = sortReplyEntries(instr.entries, settings, focalAuthorId) || changed;
    }
    return changed;
  }

  // Cheap check on the raw text, so most responses are never parsed twice. Every
  // way isPromoted() recognises an ad has "promoted" in it.
  function needsTransform(text, settings) {
    return (
      (settings.sortMode !== 'off' && text.includes(`"${THREAD_KEY}"`)) ||
      (Boolean(settings.removeAds) && text.includes('promoted'))
    );
  }

  // The post a page or a request is about, or null.
  function focalIdFromPath(pathname) {
    return /\/status\/(\d+)/.exec(pathname)?.[1] ?? null;
  }

  // Mutates json in place. Returns true when anything changed; fills `stats` for logging.
  function transform(json, focalId, settings, focalAuthors, stats = {}) {
    stats.isThread = Boolean(json?.data?.[THREAD_KEY]);
    stats.adsRemoved = settings.removeAds ? stripAds(json) : 0;
    stats.repliesSorted = settings.sortMode !== 'off' && sortReplies(json, focalId, settings, focalAuthors);
    return stats.adsRemoved > 0 || stats.repliesSorted;
  }

  const api = { operationName, focalIdFromUrl, focalIdFromPath, stripAds, rankReply, sortReplies, needsTransform, transform };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PerchCore = api;
})(globalThis);
