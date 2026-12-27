// Fake X responses, in the snake_case shape used since November 2026.
// Never paste a captured response here: it holds other people's posts.

const FOCAL_ID = '1000';
const AUTHOR_ID = 'author';
const detailUrl = `https://x.com/i/api/graphql/abc123/TweetDetail?variables=${encodeURIComponent(
  JSON.stringify({ focal_tweet_id: FOCAL_ID }),
)}`;
const homeUrl = 'https://x.com/i/api/graphql/abc123/HomeTimeline?variables=%7B%7D';

function tweet(id, { user = `u${id}`, blue = false, following = false, likes = 0 } = {}) {
  return {
    tweet_results: {
      result: {
        __typename: 'Tweet',
        rest_id: id,
        core: {
          user_results: {
            result: { rest_id: user, verification: { is_blue_verified: blue }, relationship_perspectives: { following } },
          },
        },
        counts: { favorite_count: likes, reply_count: 0, retweet_count: 0, quote_count: 0 },
        details: { full_text: `Post ${id} `.repeat(20) },
        entity_set: { hashtags: [], urls: [{ url: 'https://t.co/x', indices: [0, 9] }], user_mentions: [] },
      },
    },
  };
}

const post = (id, sortIndex, options) => ({
  entry_id: `tweet-${id}`,
  sort_index: String(sortIndex),
  content: { __typename: 'TimelineTimelineItem', content: tweet(id, options) },
});

const ad = (id, sortIndex) => ({
  entry_id: `promoted-tweet-${id}`,
  sort_index: String(sortIndex),
  content: { __typename: 'TimelineTimelineItem', content: { promoted_metadata: {}, ...tweet(id) } },
});

const reply = (id, sortIndex, options) => ({
  entry_id: `conversationthread-${id}`,
  sort_index: String(sortIndex),
  content: {
    __typename: 'TimelineTimelineModule',
    items: [{ entry_id: `conversationthread-${id}-tweet-${id}`, item: { content: tweet(id, options) } }],
  },
});

const instructions = (entries) => [{ __typename: 'TimelineAddEntries', entries }];
const thread = (entries) => ({
  data: { threaded_conversation_with_injections_v2: { instructions: instructions(entries) } },
});
const home = (entries) => ({ data: { home: { home_timeline_urt: { instructions: instructions(entries) } } } });

module.exports = { FOCAL_ID, AUTHOR_ID, detailUrl, homeUrl, tweet, post, ad, reply, thread, home };
