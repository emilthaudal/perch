// Times perch-core.js on a large made-up timeline and thread.
// Run: npm run bench
const core = require('../extension/src/perch-core.js');
const { post, ad, reply, thread, home, FOCAL_ID, AUTHOR_ID } = require('../test/fixtures.js');

const settings = { sortMode: 'likes', bluePenalty: '3', boostFollowing: true, removeAds: true };
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const cases = {
  'home, 400 posts, 1 in 8 an ad': [null, home(many(400, (i) => (i % 8 ? post(`${i}`, 9000 - i) : ad(`${i}`, 9000 - i))))],
  'home, 400 posts, no ads': [null, home(many(400, (i) => post(`${i}`, 9000 - i)))],
  'thread, 400 replies': [
    FOCAL_ID,
    thread([post(FOCAL_ID, 9999, { user: AUTHOR_ID }), ...many(400, (i) => reply(`${i}`, 9000 - i, { likes: (i * 7919) % 500, blue: i % 3 === 0 }))]),
  ],
};

// What inject.js does with one response.
function handle(text, focalId) {
  if (!core.needsTransform(text, settings)) return text;
  const json = JSON.parse(text);
  return core.transform(json, focalId, settings, new Map()) ? JSON.stringify(json) : text;
}

for (const [name, [focalId, json]] of Object.entries(cases)) {
  const text = JSON.stringify(json);
  const times = many(300, () => {
    const start = performance.now();
    handle(text, focalId);
    return performance.now() - start;
  }).sort((a, b) => a - b);
  const kb = Math.round(text.length / 1024);
  console.log(`${name} (${kb} KB): median ${times[150].toFixed(2)} ms, p95 ${times[285].toFixed(2)} ms`);
}
