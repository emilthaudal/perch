// Property tests with random, partly broken responses. X changes its data without
// notice, so perch-core.js must never throw, lose a reply or keep an ad.
//
//   npm run fuzz                               200,000 cases per property
//   PERCH_FUZZ_SEED=123 npm test               repeat a failure (the seed is in its message)
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../extension/src/perch-core.js');
const { FOCAL_ID, AUTHOR_ID, post, ad, reply, thread, home } = require('./fixtures.js');

const RUNS = Number(process.env.PERCH_FUZZ_RUNS) || 3000;
const SEED = Number(process.env.PERCH_FUZZ_SEED) || (Date.now() & 0x7fffffff);

// mulberry32: small, seedable, good enough here.
function randomFrom(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(next() * n);
  return { int, chance: (p) => next() < p, pick: (list) => list[int(list.length)] };
}

function property(name, check) {
  test(name, () => {
    for (let i = 0; i < RUNS; i++) {
      const seed = SEED + i;
      try {
        check(randomFrom(seed));
      } catch (err) {
        err.message = `PERCH_FUZZ_SEED=${seed}: ${err.message}`;
        throw err;
      }
    }
  });
}

const JUNK = [
  null, undefined, true, false, 0, -1, 1.5, NaN, Infinity, 1e999, '', 'x', '12', '-7', '٣', '😀', 'promoted', '__proto__',
  [], {}, [null], [[]], { items: null }, { entries: {} }, { content: null }, { entry_id: 5 }, { entryId: 'promoted-tweet-1' },
];
const settingsOf = (r) => ({
  sortMode: r.pick(['likes', 'engagement', 'off', undefined, 'nonsense']),
  bluePenalty: r.pick(['1', '3', '10', 'bottom', '0', '-4', 'x', null]),
  boostFollowing: r.chance(0.5),
  removeAds: r.chance(0.8),
});

function replies(r, n) {
  return Array.from({ length: n }, (_, i) =>
    reply(`r${i}`, 5000 - i, {
      user: r.chance(0.1) ? AUTHOR_ID : `u${i}`,
      blue: r.chance(0.4),
      following: r.chance(0.2),
      likes: r.int(200),
    }),
  );
}

// Overwrites random fields anywhere in the tree with junk, or deletes them.
function corrupt(r, json, times) {
  for (let t = 0; t < times; t++) {
    let node = json;
    for (let depth = r.int(14); depth >= 0; depth--) {
      const keys = Object.keys(node);
      if (keys.length === 0) break;
      const key = r.pick(keys);
      if (depth > 0 && node[key] && typeof node[key] === 'object') {
        node = node[key];
      } else {
        if (r.chance(0.3)) delete node[key];
        else node[key] = structuredClone(r.pick(JUNK));
        break;
      }
    }
  }
  return json;
}

const entriesOf = (json) => json.data.threaded_conversation_with_injections_v2.instructions[0].entries;

property('broken responses never throw, and stay serialisable', (r) => {
  const entries = [post(FOCAL_ID, 9999, { user: AUTHOR_ID }), ...replies(r, r.int(12)), ad('a', 100)];
  const json = corrupt(r, r.chance(0.7) ? thread(entries) : home(entries), 1 + r.int(12));
  const stats = {};
  const changed = core.transform(json, r.pick([FOCAL_ID, null, undefined, 5]), settingsOf(r), new Map(), stats);
  assert.equal(typeof changed, 'boolean');
  JSON.stringify(json);
});

property('every reply survives, in ranked order, with X’s own sort indexes', (r) => {
  const before = [post(FOCAL_ID, 9999, { user: AUTHOR_ID }), ...replies(r, 2 + r.int(30)), { entry_id: 'cursor-bottom-1', sort_index: '1' }];
  const ids = before.map((e) => e.entry_id).sort();
  const indexes = before.map((e) => e.sort_index).sort();
  const settings = { ...settingsOf(r), sortMode: r.pick(['likes', 'engagement']) };
  const json = thread(structuredClone(before));
  assert.equal(core.transform(json, FOCAL_ID, settings, new Map()), true);

  const after = entriesOf(json);
  assert.deepEqual(after.map((e) => e.entry_id).sort(), ids);
  assert.deepEqual(after.map((e) => e.sort_index).sort(), indexes);
  assert.equal(after[0].entry_id, `tweet-${FOCAL_ID}`);
  assert.equal(after.at(-1).entry_id, 'cursor-bottom-1');

  const ranks = after.slice(1, -1).map((e) => core.rankReply(e, settings, AUTHOR_ID));
  for (let i = 1; i < ranks.length; i++) {
    const [a, b] = [ranks[i - 1], ranks[i]];
    assert.ok(a.tier > b.tier || (a.tier === b.tier && a.score >= b.score), `reply ${i} is out of order`);
    assert.ok(BigInt(after[i].sort_index) > BigInt(after[i + 1].sort_index));
  }
});

property('sorting twice changes nothing the second time', (r) => {
  const json = thread([post(FOCAL_ID, 9999, { user: AUTHOR_ID }), ...replies(r, 2 + r.int(20))]);
  const settings = settingsOf(r);
  core.transform(json, FOCAL_ID, settings, new Map());
  const once = JSON.stringify(json);
  core.transform(json, FOCAL_ID, settings, new Map());
  assert.equal(JSON.stringify(json), once);
});

property('every ad goes and every post stays', (r) => {
  const entries = Array.from({ length: r.int(40) }, (_, i) => (r.chance(0.3) ? ad(`p${i}`, 900 - i) : post(`p${i}`, 900 - i)));
  const posts = entries.filter((e) => e.entry_id.startsWith('tweet-'));
  const json = home(structuredClone(entries));
  const text = JSON.stringify(json);
  const settings = { removeAds: true, sortMode: 'likes' };
  const stats = {};
  const changed = core.transform(json, null, settings, new Map(), stats);
  assert.equal(stats.adsRemoved, entries.length - posts.length);
  assert.deepEqual(json.data.home.home_timeline_urt.instructions[0].entries, posts);
  // The quick check on the text must never skip a response that has an ad in it.
  if (changed) assert.equal(core.needsTransform(text, settings), true);
});

property('counts sent as text rank like counts sent as numbers', (r) => {
  const asNumbers = thread([post(FOCAL_ID, 9999, { user: AUTHOR_ID }), ...replies(r, 2 + r.int(10))]);
  const asText = structuredClone(asNumbers);
  for (const entry of entriesOf(asText).slice(1)) {
    const { counts } = entry.content.items[0].item.content.tweet_results.result;
    for (const key of Object.keys(counts)) counts[key] = String(counts[key]);
  }
  const settings = { ...settingsOf(r), sortMode: 'engagement' };
  core.transform(asNumbers, FOCAL_ID, settings, new Map());
  core.transform(asText, FOCAL_ID, settings, new Map());
  assert.deepEqual(entriesOf(asText).map((e) => e.entry_id), entriesOf(asNumbers).map((e) => e.entry_id));
});

property('any string is a safe URL', (r) => {
  const parts = ['https://x.com', '/graphql/', '/', '?variables=', '%', '%7B', '{}', 'null', '#', '😀', 'TweetDetail', ' ', '[]', '"a"'];
  const url = Array.from({ length: r.int(10) }, () => r.pick(parts)).join('');
  core.operationName(url);
  core.focalIdFromUrl(url);
  core.focalIdFromPath(url);
});

test('a response nested 200,000 levels deep does not overflow the stack', () => {
  const json = home([ad('a', 1)]);
  let node = json;
  for (let i = 0; i < 200_000; i++) node = node.deeper = {};
  const stats = {};
  core.transform(json, null, { removeAds: true }, new Map(), stats);
  assert.equal(stats.adsRemoved, 1);
});

test('neither do modules nested 50,000 levels deep', () => {
  const entry = {};
  let node = entry;
  for (let i = 0; i < 50_000; i++) {
    const inner = {};
    node.content = { items: [inner] };
    node = inner;
  }
  const stats = {};
  core.transform(home([entry, ad('a', 1)]), null, { removeAds: true }, new Map(), stats);
  assert.equal(stats.adsRemoved, 1);
});
