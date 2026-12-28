import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http';
import { parseFeed, cluster, rank, choose, owner, outlets, cleanUrl, isAI } from '../collector/gather.mjs';
import { robotsAllows, plain, articleText } from '../collector/net.mjs';
import { longestCopy, checkEdition, checkStory, parseJson, llmConfig, summarizeWithAI } from '../collector/summarize.mjs';
import { assemble, slug } from '../collector/run.mjs';
import { tokens, esc } from '../collector/build.mjs';

const item = (title, source, text = '', extra = {}) => ({ title, source, text, url: `https://${source}/${encodeURIComponent(title)}`, time: Date.now(), weight: 1, ...extra });
const good = { relevant: true, topic: 'policy', headline: 'A clear headline about chips', highlight: 'One sentence that says the most important thing about this.', summary: Array(3).fill('A paragraph written in fresh words that is long enough to pass the length check easily.'), key_points: ['First short fact', 'Second short fact'], why_it_matters: 'It matters because it changes what people can do.', plain_english: 'It is like a library that writes down who borrows each of its books.', terms: [] };

test('reads RSS and Atom, including CDATA, entities and alternate links', () => {
  const [r] = parseFeed('<rss><channel><item><title><![CDATA[AI &amp; you]]></title><link>https://a.com/1</link><description>&lt;p&gt;Hi&lt;/p&gt;</description><pubDate>Sun, 27 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>');
  assert.deepEqual([r.title, r.url, r.text], ['AI & you', 'https://a.com/1', 'Hi']);
  const [a] = parseFeed('<feed><entry><title type="html">T</title><link rel="self" href="https://x/self"/><link rel="alternate" href="https://x/post"/><updated>2026-12-27T00:00:00Z</updated></entry></feed>');
  assert.equal(a.url, 'https://x/post');
});
test('only web links are kept, without tracking codes', () => {
  assert.equal(cleanUrl('https://a.com/x?utm_source=rss&id=4#top'), 'https://a.com/x?id=4');
  assert.equal(cleanUrl('javascript:alert(1)'), null);
});
test('recognizes AI stories without matching ordinary words', () => {
  assert.ok(isAI('New AI rules')); assert.ok(isAI('OpenAI ships a tool')); assert.ok(!isAI('He said the chair was paid for in Mumbai'));
});
test('follows robots.txt', () => {
  const t = 'User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: ChipsBot\nDisallow: /no$\nDisallow: /*.pdf';
  assert.ok(robotsAllows(t, '/private')); assert.ok(!robotsAllows(t, '/no')); assert.ok(robotsAllows(t, '/nope')); assert.ok(!robotsAllows(t, '/a/b.pdf'));
  const g = 'User-agent: *\nDisallow: /private\nAllow: /private/ok'; assert.ok(!robotsAllows(g, '/private/x')); assert.ok(robotsAllows(g, '/private/ok/1'));
});
test('strips markup and scripts from articles', () => {
  assert.equal(plain('<b>a</b><script>x()</script> &#39;b&#39;'), "a 'b'");
  const p = 'This paragraph is long enough to count as part of the article. '.repeat(8);
  assert.ok(!articleText(`<nav><p>${'menu '.repeat(20)}</p></nav><article><p>${p}</p></article>`).includes('menu'));
});
test('groups reports of one event and keeps different events apart', () => {
  const g = cluster([
    item('Trump says he will not veto bill to toughen controls on AI chip exports', 'a.com'), item('Trump wont sign chips export control bill', 'b.com'),
    item('Trump says he wont sign chips export control bill but it can become law', 'c.com'),
    item("Anthropic Employee: Claude 'Should Be Allowed to Kill in Some Circumstances'", 'd.com'), item('Trump to allow China AI chip export bill to become law', 'e.com'),
    item('Google restricts cryptography prompts in Gemini', 'f.com')]);
  assert.equal(g.find(x => x.items.some(i => i.source === 'd.com')).items.length, 1);
  assert.equal(g.find(x => x.items.some(i => i.source === 'f.com')).items.length, 1);
  assert.ok(g.find(x => x.items.some(i => i.source === 'c.com')).items.length >= 2);
});
test('sister sites count as one outlet', () => {
  assert.equal(owner('khow.iheart.com'), 'iheart.com'); assert.equal(owner('news.bbc.co.uk'), 'bbc.co.uk'); assert.equal(owner('The Guardian'), 'The Guardian');
  assert.equal(outlets([{ source: 'a.iheart.com' }, { source: 'b.iheart.com' }, { source: 'cnn.com' }]), 2);
});
test('no single source takes over', () => {
  const ranked = rank(cluster(['Alpha robots walk', 'Beta drug trial', 'Gamma court ruling', 'Delta chip plant', 'Epsilon school test'].map(t => item(t, 'same.com'))), Date.now());
  assert.equal(choose(ranked, 20).length, 3);
});
test('spots copied passages', () => {
  assert.equal(longestCopy('He said the quick brown fox jumped', 'Yes, the quick brown fox ran'), 4);
  const words = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen';
  assert.throws(() => checkStory({ ...good, highlight: words }, [{ text: words }]), /own words/); assert.ok(checkStory(good, [{ text: words }]));
});
test('repairs the editor’s ordering and follows duplicate chains', () => {
  const lesson = { title: 'What is a token?', body: Array(2).fill('A paragraph that is long enough to pass the length check for lessons here.'), try_it: 'Count the words in a sentence you wrote.', story: 3 };
  const v = checkEdition({ headline: 'A headline that is long enough', overview: 'An overview sentence that is long enough to pass the check, with a little more text to spare.', order: [4, 4, 99, 1], duplicates: [[2, 3], [1, 2], [9, 1]], lesson }, 4);
  assert.deepEqual(v.order, [4, 1]); assert.deepEqual(v.duplicates, [[1, 3], [1, 2]]); assert.equal(v.lesson.story, 1);
});
test('reads JSON from chatty replies', () => { assert.deepEqual(parseJson('<think>{no}</think>Sure!\n```json\n{"a":1}\n```'), { a: 1 }); });
test('explains what to set when no AI service is configured', () => { assert.throws(() => llmConfig({}), /CLOUDFLARE_ACCOUNT_ID/); });

test('full AI path: retries a bad reply, skips off-topic stories, keeps source links from us and not from the model', async () => {
  let calls = 0; const seen = [];
  const server = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c; const { messages } = JSON.parse(b); seen.push(req.headers.authorization); calls++;
    const sys = messages[0].content, user = messages[1].content; let out;
    if (sys.startsWith('You edit')) out = { headline: 'Seven stories make up the news today', overview: 'An overview sentence that is long enough to pass the check, with a little more text to spare.', order: [2, 1], duplicates: [[1, 2]], lesson: { title: 'What is a token?', body: Array(2).fill('A paragraph that is long enough to pass the length check for lessons here.'), try_it: 'Count the words in a sentence you wrote.', story: 2 } };
    else if (user.includes('Title 0') && messages.length === 2) out = { broken: true };
    else out = { ...good, relevant: !user.includes('Title 7'), headline: `Story about ${user.match(/Title \d/)[0]} today`, sources: ['https://evil.example'] };
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const stories = Array.from({ length: 8 }, (_, i) => ({ mentions: 1, articles: [{ title: `Title ${i}`, url: `https://news.example/${i}`, source: 'news.example', published: '2026-12-27T00:00:00Z', text: 'x' }] }));
    const r = await summarizeWithAI(stories, { base: `http://127.0.0.1:${server.address().port}`, key: 'k', model: 'm' });
    assert.equal(r.done.length, 7); assert.equal(calls, 10); assert.equal(seen[0], 'Bearer k');
    const e = assemble({ ...r, stats: { found: 8, counts: {} }, date: '2026-12-27' });
    assert.equal(e.stories.length, 6); assert.equal(e.stories.find(s => s.sources.length === 2)?.sources[1].url, 'https://news.example/1');
    assert.ok(!JSON.stringify(e).includes('evil.example')); assert.ok(e.stories.some(s => s.id === e.lesson.story_id));
  } finally { server.close(); }
});
test('publishes nothing when the AI service is down', async () => {
  const stories = Array.from({ length: 6 }, (_, i) => ({ mentions: 1, articles: [{ title: `T${i}`, text: 'x', url: 'https://a.b', source: 'a', published: '' }] }));
  await assert.rejects(summarizeWithAI(stories, { base: 'http://127.0.0.1:9', model: 'm', retryMs: 1 }), /no edition was published/);
});
test('page helpers are safe and lossless', () => {
  assert.equal(esc('<a href="x">\'&'), '&#60;a href=&#34;x&#34;&#62;&#39;&#38;'); assert.equal(slug('US’s “New” Law: é!'), 'us-s-new-law-e');
  const t = 'Tighter limits on chips, ギュられる and 🙂 too'; assert.equal(tokens(t).join(''), t);
});
