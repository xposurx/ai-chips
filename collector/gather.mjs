import { XMLParser } from 'fast-xml-parser';
import { FEEDS, SEARCHES } from './sources.mjs';
import { get, pool, plain, sleep, mayFetch, articleText } from './net.mjs';
import { guessTopic } from './topics.mjs';

const AI = /\b(A\.?I\.?|AIs|artificial intelligence|machine learning|deep learning|neural net\w*|LLMs?|language models?|chatbots?|generative|OpenAI|ChatGPT|Anthropic|Claude|Gemini|Copilot|DeepMind|DeepSeek|Qwen|Llama|Mistral|Hugging Face|humanoids?|robotaxis?|deepfakes?)\b/;
export const isAI = s => AI.test(s);
// Stock tips, sponsored posts and deal pages are noise in a news briefing.
const NOISE = /\b(stocks? to buy|price target|should you buy|better buy|motley fool|zacks|market size|CAGR|coupon|promo code|best deals|sponsored|horoscope|letters$|opinion:|op-ed|review:|gift guide|shares (sold|bought) by|webinar)\b/i;

// Search results from sites that mostly repost, or that have a poor record for accuracy.
const SKIP_SITES = /(^|\.)(zerohedge\.com|naturalnews\.com|infowars\.com|msn\.com|openpr\.com|globenewswire\.com|prnewswire\.com|businesswire\.com|einpresswire\.com|benzinga\.com|fool\.com)$/i;

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', processEntities: false, htmlEntities: false });
const arr = x => x == null ? [] : Array.isArray(x) ? x : [x];
const str = x => x == null ? '' : typeof x === 'object' ? String(x['#text'] ?? x.__cdata ?? '') : String(x);

export function parseFeed(text) {
  const d = xml.parse(text);
  const items = arr(d.rss?.channel?.item ?? d['rdf:RDF']?.item ?? d.feed?.entry);
  return items.map(i => {
    const links = arr(i.link);
    const link = d.feed ? (links.find(l => (l['@rel'] ?? 'alternate') === 'alternate') ?? links[0])?.['@href'] : str(links[0]);
    return {
      title: plain(str(i.title)), url: plain(link ?? str(i.guid)),
      published: str(i.pubDate ?? i.published ?? i.updated ?? i['dc:date']),
      text: plain(str(i['content:encoded'] ?? i.content ?? i.description ?? i.summary)).slice(0, 9000),
    };
  });
}

export const cleanUrl = u => {
  try { const x = new URL(u); if (!/^https?:$/.test(x.protocol)) return null;
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|ref$|fbclid|gclid|cmp$|mc_)/i.test(k)) x.searchParams.delete(k);
    x.hash = ''; return x.href; } catch { return null; }
};

async function fromFeeds(log) {
  return (await pool(FEEDS, 10, async f => {
    try {
      const items = parseFeed(await get(f.url));
      if (!items.length) throw new Error('no items found');
      return items.filter(i => f.ai || isAI(i.title + ' ' + i.text.slice(0, 400)))
        .map(i => ({ ...i, source: f.name, weight: f.weight, primary: !!f.primary }));
    } catch (e) { log.push(`${f.name}: ${e.message}`); return []; }
  })).flat();
}

// GDELT indexes news sites worldwide, needs no key, and asks for a pause between requests.
// It is often slow, so the whole search has a time budget; whatever has arrived by then is used.
async function fromGdelt(log) {
  const out = [], stop = Date.now() + 1000 * (Number(process.env.SEARCH_SECONDS) || 240);
  let answered = 0, lastError = '';
  for (const q of SEARCHES) {
    const url = 'https://api.gdeltproject.org/api/v2/doc/doc?' + new URLSearchParams({ query: q + ' sourcelang:english', mode: 'artlist', format: 'json', maxrecords: '250', timespan: '36h', sort: 'hybridrel' });
    for (let attempt = 0; attempt < 4; attempt++) {
      const wait = answered || lastError ? 12000 : 0;
      if (Date.now() + wait + 3000 > stop) { log.push(`GDELT: ${answered} of ${SEARCHES.length} searches finished in time${lastError && `; last error: ${lastError}`}`); return out; }
      await sleep(wait);
      try {
        const body = await get(url, { timeout: Math.min(45000, stop - Date.now()) });
        for (const a of JSON.parse(body).articles ?? []) if (isAI(a.title) || /\bchips?\b|\bdata cent(er|re)s?\b/i.test(a.title)) out.push({
          title: plain(a.title).replace(/\s+([,.:;?!%’'])/g, '$1'), url: a.url, text: '', source: a.domain.replace(/^www\./, ''), weight: 0.7,
          published: a.seendate.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z') });
        answered++; break;
      } catch (e) { lastError = e.message; if (attempt === 3) log.push(`GDELT ${q}: ${e.message}`); }
    }
  }
  return out;
}

async function fromHackerNews(since, log) {
  try {
    const q = new URLSearchParams({ tags: 'story', hitsPerPage: '500', numericFilters: `points>60,created_at_i>${Math.floor(since / 1000)}` });
    return JSON.parse(await get('https://hn.algolia.com/api/v1/search_by_date?' + q)).hits
      .filter(h => h.url && isAI(h.title))
      .map(h => ({ title: h.title, url: h.url, text: '', published: h.created_at, points: h.points, weight: 1, source: new URL(h.url).hostname.replace(/^www\./, '') }));
  } catch (e) { log.push(`Hacker News: ${e.message}`); return []; }
}

async function fromPapers(log) {
  try {
    return JSON.parse(await get('https://huggingface.co/api/daily_papers?limit=50'))
      .map(x => ({ title: plain(x.paper.title), url: 'https://arxiv.org/abs/' + x.paper.id, text: plain(x.paper.summary), source: 'arXiv', paper: true,
        published: x.publishedAt ?? x.paper.submittedOnDailyAt, votes: x.paper.upvotes ?? 0, weight: Math.min(3, Math.log2(1 + (x.paper.upvotes ?? 0)) / 2) }))
      .sort((a, b) => b.votes - a.votes).slice(0, 6);
  } catch (e) { log.push(`Papers: ${e.message}`); return []; }
}

// Optional: a free Tavily key adds a general web search.
async function fromTavily(log) {
  const key = process.env.TAVILY_API_KEY; if (!key) return [];
  return (await pool(['latest artificial intelligence news', 'new AI model release', 'AI policy regulation news', 'AI research breakthrough'], 2, async query => {
    try {
      const r = await fetch('https://api.tavily.com/search', { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ query, topic: 'news', days: 2, max_results: 15 }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()).results.map(x => ({ title: plain(x.title), url: x.url, text: plain(x.content), published: x.published_date, source: new URL(x.url).hostname.replace(/^www\./, ''), weight: 1 }));
    } catch (e) { log.push(`Tavily: ${e.message}`); return []; }
  })).flat();
}

const STOP = new Set('the a an and or of to in on for with by from at as is are was be its it this that how why what new says say will can could has have after over into about your you their more than up out not ai artificial intelligence'.split(' '));
export const words = t => new Set(t.toLowerCase().replace(/[’']s\b/g, '').replace(/[^\p{L}\p{N}. ]/gu, ' ').split(/\s+/).map(w => w.replace(/^\.+|\.+$/g, '').replace(/(ing|ed|es|s)$/, '')).filter(w => w.length > 1 && !STOP.has(w)));
export function similar(a, b) {
  let n = 0; for (const w of a) if (b.has(w)) n++;
  return n >= 3 && (n / (a.size + b.size - n) >= 0.4 || (n >= 4 && n / Math.min(a.size, b.size) >= 0.6));
}

/** Group reports of the same event: similar titles, or titles plus opening text that share the same unusual words. */
export function cluster(items) {
  const docs = items.map(it => ({ ...it, w: words(it.title), all: words(it.title + ' ' + it.text.slice(0, 500)) }));
  const df = new Map(); for (const d of docs) for (const w of d.all) df.set(w, (df.get(w) ?? 0) + 1);
  const idf = w => Math.log((docs.length + 1) / (df.get(w) ?? 1));
  // Words in a title count double: they name the event.
  const val = (d, w) => idf(w) * (d.w.has(w) ? 2 : 1);
  for (const d of docs) d.norm = Math.sqrt([...d.all].reduce((n, w) => n + val(d, w) ** 2, 0)) || 1;
  const cosine = (a, b) => { let n = 0; for (const w of a.all) if (b.all.has(w)) n += val(a, w) * val(b, w); return n / (a.norm * b.norm); };
  const groups = [];
  for (const d of docs) {
    // A report must match at least half of a group, so unrelated stories cannot join through one in-between title.
    // With only a headline to go on, the match has to be much closer.
    const same = o => o.url === d.url || similar(o.w, d.w) || cosine(o, d) >= (o.text.length > 150 && d.text.length > 150 ? 0.16 : 0.36);
    let best = null, most = 0;
    for (const g of groups) { const n = g.items.filter(same).length / g.items.length; if (n >= 0.5 && n > most) { best = g; most = n; } }
    if (best) best.items.push(d); else groups.push({ items: [d] });
  }
  return groups;
}

// Stations and local editions of one company count as one outlet: wflafm.iheart.com and khow.iheart.com are both iheart.com.
export const owner = src => { const p = src.split('.'); return !/^[\w-]+(\.[\w-]+)+$/.test(src) ? src : p.slice(p.length > 2 && p.at(-2).length <= 3 ? -3 : -2).join('.'); };
export const outlets = items => new Set(items.map(i => owner(i.source))).size;

export function rank(groups, now) {
  for (const g of groups) {
    const bySource = new Map(); for (const i of g.items) bySource.set(i.source, Math.max(bySource.get(i.source) ?? 0, i.weight));
    const best = Math.max(...bySource.values());
    const age = (now - Math.max(...g.items.map(i => i.time))) / 36e5;
    const points = Math.max(0, ...g.items.map(i => i.points ?? 0));
    g.score = best * 1.5 + 2.2 * Math.log2(Math.min(outlets(g.items), new Set(g.items.map(i => i.title.slice(0, 40).toLowerCase())).size)) + (points ? Math.log2(points / 30) : 0) - age / 24;
    g.items.sort((a, b) => (b.weight - a.weight) || (b.text.length - a.text.length));
    g.topic = guessTopic(g.items.map(i => i.title).join(' ') + ' ' + g.items[0].text.slice(0, 500));
  }
  return groups.sort((a, b) => b.score - a.score);
}

/** Keep the best stories while making sure no topic or source takes over. */
export function choose(ranked, count) {
  const topics = {}, sources = {}, picked = []; let papers = 0;
  for (const g of ranked) {
    const s = g.items[0].source;
    if ((topics[g.topic] ?? 0) >= Math.ceil(count / 4) || (sources[s] ?? 0) >= 3 || (g.items[0].paper && papers >= 3)) continue;
    topics[g.topic] = (topics[g.topic] ?? 0) + 1; sources[s] = (sources[s] ?? 0) + 1; if (g.items[0].paper) papers++;
    picked.push(g); if (picked.length >= count) break;
  }
  return picked;
}

async function readArticles(g) {
  const out = [];
  for (const i of g.items) {
    if (out.length >= 3) break;
    // Skip the same outlet twice and reprints of the same wire story.
    if (out.some(o => owner(o.source) === owner(i.source) || o.title.slice(0, 40) === i.title.slice(0, 40))) continue;
    let text = i.text;
    if (text.length < 1500 && !i.paper) try { if (await mayFetch(i.url)) { const t = articleText(await get(i.url, { timeout: 15000 })); if (t.length > text.length) text = t; } } catch { /* keep the feed text */ }
    if (!text && out.length) continue;
    if (out.some(o => text && o.text.slice(200, 5000).includes(text.slice(300, 380)))) continue;
    out.push({ title: i.title, url: i.url, source: i.source, published: new Date(i.time).toISOString(), text: text.slice(0, 6000) });
  }
  return out.sort((a, b) => (b.text.length > 300) - (a.text.length > 300)); // lead with a source we could read
}

export async function collect({ now = Date.now(), previous = [], hours = 40 } = {}) {
  const log = [], since = now - hours * 36e5;
  const batches = await Promise.all([fromFeeds(log), fromGdelt(log), fromHackerNews(since, log), fromPapers(log), fromTavily(log)]);
  const seenUrls = new Set(previous.flatMap(s => s.sources.map(x => x.url)));
  const seenTitles = previous.flatMap(s => [s.headline, ...s.sources.map(x => x.title)]).map(words);
  const urls = new Set();
  const items = batches.flat().map(i => ({ ...i, url: cleanUrl(i.url), time: Date.parse(i.published) }))
    // Papers are chosen by the community a few days after posting, so they get a longer window.
    .filter(i => i.url && i.title.length > 12 && i.time <= now + 36e5 && i.time >= (i.paper ? now - 7 * 864e5 : since) && !NOISE.test(i.title) && !SKIP_SITES.test(new URL(i.url).hostname))
    .filter(i => !seenUrls.has(i.url) && !seenTitles.some(w => similar(w, words(i.title))))
    .filter(i => !urls.has(i.url) && urls.add(i.url));
  return { items, stats: { found: items.length, counts: { feeds: batches[0].length, webSearch: batches[1].length + batches[4].length, hackerNews: batches[2].length, papers: batches[3].length }, problems: log } };
}

export async function gather(options = {}) {
  const { now = Date.now(), count = 24 } = options;
  const { items, stats } = options.collected ?? await collect(options);
  const picked = choose(rank(cluster(items), now), Math.ceil(count * 1.4));
  const stories = (await pool(picked, 6, async g => ({ score: +g.score.toFixed(2), topicGuess: g.topic, mentions: outlets(g.items), articles: await readArticles(g) })))
    // A detailed summary needs something to summarize. Drop stories where we could only read a headline.
    .filter(s => s.articles.reduce((n, a) => n + a.text.length, 0) >= 500).slice(0, count);
  return { stories, stats };
}
