// Turns data/ into the finished website and data files in dist/.
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encode, decode, countTokens } from 'gpt-tokenizer';
import { TOPICS } from './topics.mjs';

const OUT = process.env.OUT_DIR || 'dist', DATA = process.env.DATA_DIR || 'data', NAME = 'CHIPS';
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const link = u => /^https?:\/\//i.test(u) ? esc(u) : '#';
const put = async (p, body) => { const f = `${OUT}/${p}`; await mkdir(dirname(f), { recursive: true }); await writeFile(f, typeof body === 'string' ? body : JSON.stringify(body)); };
const day = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const topic = Object.fromEntries(TOPICS.map((t, i) => [t.id, { ...t, n: i }]));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const JSON_LD = o => JSON.stringify(o).replace(/</g, '\\u003c');

function page({ title, description, path, body, current, type = 'website', ld }) {
  const nav = [['/', 'Today'], ['/learn/', 'Learn'], ['/archive/', 'Archive and search'], ['/developers/', 'API and MCP']];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${NAME}">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#111a33" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="alternate" type="application/rss+xml" title="${NAME}" href="/feed.xml">
<link rel="preload" href="/font.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<script src="/app.js" defer></script>${ld ? `\n<script type="application/ld+json">${JSON_LD(ld)}</script>` : ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site"><a class="brand" href="/">${NAME}</a>
<nav aria-label="Main">${nav.map(([h, t]) => `<a href="${h}"${current === h ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav></header>
<main id="main">
${body}
</main>
<footer class="site"><p>AI writes these summaries from the linked sources, and it can make mistakes. Open the source before you rely on a detail.</p>
<p><a href="/feed.xml">RSS feed</a> <a href="/developers/">API and MCP server</a> <a href="/learn/">Glossary</a></p></footer>
</body>
</html>
`;
}

/** Splits text the way a GPT model does. Characters that span two tokens are kept together. */
export function tokens(text) {
  const out = []; let hold = [];
  for (const id of encode(text)) { hold.push(id); const t = decode(hold); if (!t.includes('\uFFFD')) { out.push(t); hold = []; } }
  if (hold.length) out.push(decode(hold));
  return out;
}
const tokenized = text => `<span class="sr">${esc(text)}</span><span aria-hidden="true">${tokens(text).map((t, i) => {
  const lead = t.match(/^\s*/)[0]; return `${lead ? ' ' : ''}<span class="tok h${i % 5}" style="--i:${i}">${esc(t.slice(lead.length))}</span>`; }).join('')}</span>`;

const chip = id => `<span class="topic t${topic[id].n}">${esc(topic[id].name)}</span>`;
const storyText = s => [s.headline, s.highlight, ...s.summary, ...s.key_points, s.why_it_matters, s.plain_english].join('\n');

const detail = s => `
<div class="prose">${s.summary.map(p => `<p>${esc(p)}</p>`).join('')}</div>
<h4>Key points</h4><ul>${s.key_points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
<h4>Why it matters</h4><p>${esc(s.why_it_matters)}</p>
<h4>In simple terms</h4><p>${esc(s.plain_english)}</p>
${s.terms.length ? `<h4>Words to know</h4><dl>${s.terms.map(t => `<dt>${esc(t.term)}</dt><dd>${esc(t.definition)}</dd>`).join('')}</dl>` : ''}`;
const sources = s => `<h4>Sources</h4><ul class="sources">${s.sources.map(x => `<li><a href="${link(x.url)}" rel="noopener">${esc(x.title)}</a> <span class="quiet">${esc(x.publisher)}</span></li>`).join('')}</ul>`;

const row = (s, i) => `
<article class="story${i ? '' : ' lead'}" id="s-${esc(s.id)}" data-topic="${s.topic}">
${chip(s.topic)}
<div>
<h3><a href="/story/${esc(s.id)}/">${esc(s.headline)}</a></h3>
<p class="highlight">${esc(s.highlight)}</p>
<p class="simple">${esc(s.plain_english)}</p>
<p class="from">From ${[...new Map(s.sources.map(x => [x.publisher, x])).values()].slice(0, 3).map(x => `<a href="${link(x.url)}" rel="noopener">${esc(x.publisher)}</a>`).join(', ')}</p>
<details><summary>Read the full summary</summary><div class="detail">${detail(s)}${sources(s)}<p><button type="button" class="js" data-share="/story/${esc(s.id)}/">Share this story</button></p></div></details>
</div>
</article>`;

const lessonBlock = (l, h = 'h2') => `<${h}>${esc(l.title)}</${h}>${l.body.map(p => `<p>${esc(p)}</p>`).join('')}<p class="try"><strong>Try it.</strong> ${esc(l.try_it)}</p>${l.story_id ? `<p><a href="/story/${esc(l.story_id)}/">See the story this explains</a></p>` : ''}`;

function editionPage(e, path) {
  const byTopic = TOPICS.map((t, n) => { const ss = e.stories.filter(s => s.topic === t.id); return { ...t, n, count: ss.length, tokens: ss.reduce((a, s) => a + countTokens(storyText(s)), 0) }; }).filter(t => t.count).sort((a, b) => b.tokens - a.tokens);
  const total = byTopic.reduce((a, t) => a + t.tokens, 0);
  const minutes = Math.max(1, Math.round(e.stories.map(storyText).join(' ').split(/\s+/).length / 230));
  return page({
    title: path === '/' ? `${NAME}: AI news, explained daily` : `${e.headline} (${day(e.date)})`, description: e.overview, path, current: path === '/' ? '/' : '/archive/',
    ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: e.headline, datePublished: e.generated_at, description: e.overview },
    body: `
<section class="hero">
<p class="date"><time datetime="${e.date}">${day(e.date)}</time></p>
<h1>${tokenized(e.headline)}</h1>
<p class="overview">${esc(e.overview)}</p>
<p class="actions js"><button type="button" class="primary" id="simple" aria-pressed="false">Explain it simply</button> <button type="button" id="copy">Copy briefing for email or chat</button></p>
</section>
<section class="window" aria-labelledby="mix">
<h2 id="mix">What fills today’s window</h2>
<div class="bar">${byTopic.map(t => `<button type="button" class="t${t.n}" data-filter="${t.id}" aria-pressed="false" style="flex-grow:${t.tokens}" title="${esc(t.name)}: ${plural(t.count, 'story').replace('storys', 'stories')}"><span>${esc(t.name)}</span> <span class="n">${t.count}</span></button>`).join('')}</div>
<p class="quiet">${total.toLocaleString('en-US')} tokens, about ${minutes} minutes to read in full. A token is the piece of text an AI model reads; the colored blocks in the headline above are real ones. <span class="js">Select a topic to filter the stories.</span></p>
</section>
<div class="columns">
<section aria-labelledby="stories"><h2 id="stories">${e.stories.length} stories</h2><p class="js" id="filter-status" role="status"></p>
${e.stories.map(row).join('')}
</section>
<aside class="lesson">${lessonBlock(e.lesson)}<p><a href="/learn/">More lessons and the glossary</a></p></aside>
</div>` });
}

const storyPage = s => page({ title: s.headline, description: s.highlight, path: `/story/${s.id}/`, type: 'article',
  ld: { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: s.headline, description: s.highlight, datePublished: s.date, isBasedOn: s.sources.map(x => x.url) },
  body: `<article class="single"><p>${chip(s.topic)} <a class="date" href="/editions/${s.date}/">${day(s.date)}</a></p><h1>${esc(s.headline)}</h1><p class="overview">${esc(s.highlight)}</p>
${detail(s).replaceAll('h4>', 'h2>')}${sources(s).replaceAll('h4>', 'h2>')}<p><button type="button" class="js" data-share="/story/${esc(s.id)}/">Share this story</button></p></article>` });

export async function build() {
  const files = (await readdir(`${DATA}/editions`)).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort().reverse();
  if (!files.length) throw new Error('There are no editions yet. Run: npm run collect');
  const editions = await Promise.all(files.map(async f => JSON.parse(await readFile(`${DATA}/editions/${f}`, 'utf8'))));
  await rm(OUT, { recursive: true, force: true }); await mkdir(OUT, { recursive: true });
  await cp('site', OUT, { recursive: true });
  await cp('node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2', `${OUT}/font.woff2`);

  // Glossary: hand-written basics first, then words picked up from the news.
  const gloss = new Map(JSON.parse(await readFile(`${DATA}/glossary-core.json`, 'utf8')).map(t => [t.term.toLowerCase(), { ...t, stories: [] }]));
  for (const e of editions) for (const s of e.stories) for (const t of s.terms) {
    const k = t.term.toLowerCase(); if (!gloss.has(k)) gloss.set(k, { ...t, stories: [] });
    if (gloss.get(k).stories.length < 10) gloss.get(k).stories.push({ id: s.id, headline: s.headline });
  }
  const glossary = [...gloss.values()].sort((a, b) => a.term.localeCompare(b.term, 'en', { sensitivity: 'base' }));
  const lessons = editions.map(e => ({ date: e.date, ...e.lesson }));
  const list = editions.map(e => ({ date: e.date, headline: e.headline, overview: e.overview, stories: e.stories.length }));
  const months = [...new Set(files.map(f => f.slice(0, 7)))];
  const brief = s => ({ id: s.id, date: s.date, topic: s.topic, headline: s.headline, highlight: s.highlight, publishers: [...new Set(s.sources.map(x => x.publisher))], terms: s.terms.map(t => t.term) });

  await Promise.all([
    put('data/latest.json', editions[0]), put('data/editions.json', list), put('data/months.json', months), put('data/glossary.json', glossary), put('data/lessons.json', lessons),
    put('data/topics.json', TOPICS.map(({ id, name, hint }) => ({ id, name, covers: hint }))),
    ...months.map(m => put(`data/index/${m}.json`, editions.filter(e => e.date.startsWith(m)).flatMap(e => e.stories.map(brief)))),
    ...editions.flatMap(e => [put(`data/editions/${e.date}.json`, e), put(`editions/${e.date}/index.html`, editionPage(e, `/editions/${e.date}/`))]),
    // Story pages for about two years. The free plan holds 20,000 files; older stories stay in the archive pages and the API.
    ...editions.flatMap(e => e.stories).slice(0, 15000).map(s => put(`story/${s.id}/index.html`, storyPage(s))),
    put('index.html', editionPage(editions[0], '/')),
  ]);

  await put('learn/index.html', page({ title: `Learn AI: ${NAME}`, description: 'Short lessons and a plain-English glossary of artificial intelligence.', path: '/learn/', current: '/learn/', body: `
<section class="hero small"><h1>Learn the ideas behind the news</h1><p class="overview">Each briefing teaches one idea, tied to a real story from that day. The glossary grows as new words appear in the news.</p></section>
<div class="learn"><section aria-labelledby="lessons"><h2 id="lessons">Lessons</h2>${lessons.map((l, i) => `<details class="lesson-item"${i ? '' : ' open'}><summary>${esc(l.title)}</summary><div>${lessonBlock(l).replace(/^<h2>.*?<\/h2>/, '')}</div></details>`).join('')}</section>
<section aria-labelledby="glossary"><h2 id="glossary">Glossary</h2><p class="js"><label for="gq">Find a word</label><input id="gq" type="search" autocomplete="off"></p><dl class="glossary">${glossary.map(t => `<div><dt>${esc(t.term)}</dt><dd>${esc(t.definition)}${t.stories.length ? ` <a href="/story/${esc(t.stories[0].id)}/">In the news</a>` : ''}</dd></div>`).join('')}</dl><p id="gnone" role="status"></p></section></div>` }));

  await put('archive/index.html', page({ title: `Archive and search: ${NAME}`, description: 'Search every AI story we have covered.', path: '/archive/', current: '/archive/', body: `
<section class="hero small"><h1>Search past AI news</h1>
<form id="search" class="js" role="search"><p class="grow"><label for="q">Words</label><input id="q" name="q" type="search" autocomplete="off"></p><p><label for="topic">Topic</label><select id="topic" name="topic"><option value="">All topics</option>${TOPICS.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></p><p><label for="month">Month</label><select id="month" name="month"><option value="">All months</option>${months.map(m => `<option value="${m}">${new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</option>`).join('')}</select></p></form></section>
<p id="search-status" role="status"></p><div id="results"></div>
<section aria-labelledby="past"><h2 id="past">Daily briefings</h2><ul class="past">${list.map(e => `<li><a href="/editions/${e.date}/">${esc(e.headline)}</a><span class="quiet">${day(e.date)}, ${e.stories} stories</span></li>`).join('')}</ul></section>` }));

  const code = s => `<pre tabindex="0"><code>${esc(s)}</code></pre>`;
  const ends = [['/api/v1/latest', 'The newest briefing, in full'], ['/api/v1/editions', 'Every briefing, newest first'], ['/api/v1/editions/{date}', 'One briefing, by date'], ['/api/v1/stories?q=&topic=&from=&to=&limit=&offset=', 'Search stories. Covers the two newest months, or three months from the from date'], ['/api/v1/stories/{id}', 'One story, in full'], ['/api/v1/topics', 'Topic ids and names'], ['/api/v1/glossary', 'Every glossary term'], ['/api/v1/glossary/{term}', 'One term'], ['/api/v1/lessons', 'Every daily lesson'], ['/api/v1/status', 'How fresh the data is']];
  await put('developers/index.html', page({ title: `API and MCP server: ${NAME}`, description: 'Free structured feeds of daily AI news: JSON API, MCP server and RSS.', path: '/developers/', current: '/developers/', body: `
<section class="hero small"><h1>Use this news in your own tools</h1><p class="overview">Everything on this site is also available as structured data. It is free and needs no account or key. New data arrives once a day.</p></section>
<div class="docs">
<section id="mcp"><h2>Connect an AI assistant (MCP)</h2><p>The MCP server lets assistants such as Claude read the briefing and search past stories. Add this address as a custom connector:</p>${code('__HERE__/mcp')}
<p>In Claude Code, run:</p>${code('claude mcp add --transport http chips __HERE__/mcp')}
<p>It offers these tools:</p><dl><dt>get_briefing</dt><dd>Today’s briefing, or any past date</dd><dt>search_stories</dt><dd>Search by words, topic or dates</dd><dt>get_story</dt><dd>One story with its sources</dd><dt>explain_term</dt><dd>A beginner’s definition of an AI term</dd><dt>list_topics</dt><dd>The topics stories are sorted into</dd><dt>list_editions</dt><dd>Dates of past briefings</dd></dl></section>
<section id="api"><h2>JSON API</h2><p>Send a GET request. Any website may call it from the browser.</p>${code('curl "__HERE__/api/v1/stories?q=chips&topic=policy"')}
<div class="scroll"><table><thead><tr><th scope="col">Address</th><th scope="col">Returns</th></tr></thead><tbody>${ends.map(([a, b]) => `<tr><td><code>${esc(a)}</code></td><td>${esc(b)}</td></tr>`).join('')}</tbody></table></div>
<p>The full description is in <a href="/openapi.json">openapi.json</a>.</p></section>
<section id="feeds"><h2>Feeds</h2><ul><li><a href="/feed.xml">RSS feed</a> for news readers, Slack and email tools</li><li><a href="/feed.json">JSON feed</a></li><li><a href="/llms.txt">llms.txt</a> for AI crawlers</li></ul></section>
<section><h2>Fair use</h2><p>Please link to the original sources when you reuse a summary. Save results for a few minutes rather than asking for the same data repeatedly.</p></section>
</div>` }));
  await put('404.html', page({ title: `Page not found: ${NAME}`, description: 'This page does not exist.', path: '/404', body: '<section class="hero small"><h1>There is no page at this address</h1><p class="overview">The link may be old or mistyped. <a href="/">Read today’s briefing</a> or <a href="/archive/">search past stories</a>.</p></section>' }));

  const recent = editions.flatMap(e => e.stories.map(s => ({ ...s, at: e.generated_at }))).slice(0, 60);
  await put('feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${NAME}</title><link>__ORIGIN__/</link><description>Daily AI news, summarized and explained</description><language>en</language><atom:link href="__ORIGIN__/feed.xml" rel="self" type="application/rss+xml"/><lastBuildDate>${new Date(editions[0].generated_at).toUTCString()}</lastBuildDate>${recent.map(s => `<item><title>${esc(s.headline)}</title><link>__ORIGIN__/story/${s.id}/</link><guid isPermaLink="false">${s.id}</guid><pubDate>${new Date(s.at).toUTCString()}</pubDate><category>${esc(topic[s.topic].name)}</category><description>${esc(`<p>${esc(s.highlight)}</p><p>${esc(s.why_it_matters)}</p><p>Source: ${s.sources.map(x => `<a href="${link(x.url)}">${esc(x.publisher)}</a>`).join(', ')}</p>`)}</description></item>`).join('')}</channel></rss>`);
  await put('feed.json', { version: 'https://jsonfeed.org/version/1.1', title: NAME, home_page_url: '__ORIGIN__/', feed_url: '__ORIGIN__/feed.json', items: recent.map(s => ({ id: s.id, url: `__ORIGIN__/story/${s.id}/`, external_url: s.sources[0].url, title: s.headline, summary: s.highlight, content_text: s.summary.join('\n\n'), date_published: s.at, tags: [s.topic] })) });
  await put('llms.txt', `# ${NAME}\n\n> A daily briefing on artificial intelligence. AI-written summaries with links to the original sources.\n\n- [Latest briefing as JSON](__ORIGIN__/api/v1/latest)\n- [API description](__ORIGIN__/openapi.json)\n- MCP server (Streamable HTTP, no key): __ORIGIN__/mcp\n- [Glossary and lessons](__ORIGIN__/learn/)\n\n## ${day(editions[0].date)}\n\n${editions[0].overview}\n\n${editions[0].stories.map(s => `- [${s.headline}](__ORIGIN__/story/${s.id}/): ${s.highlight}`).join('\n')}\n`);
  await put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/learn/', '/archive/', '/developers/', ...list.map(e => `/editions/${e.date}/`), ...recent.map(s => `/story/${s.id}/`)].map(p => `<url><loc>__ORIGIN__${p}</loc></url>`).join('')}</urlset>`);

  const S = { type: 'string' }, A = items => ({ type: 'array', items }), ref = n => ({ $ref: `#/components/schemas/${n}` }), O = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
  const op = (summary, schema, parameters = []) => ({ get: { summary, parameters, responses: { 200: { description: 'OK', content: { 'application/json': { schema } } }, ...(parameters.length && { 400: { description: 'Bad input', content: { 'application/json': { schema: ref('Error') } } }, 404: { description: 'Not found', content: { 'application/json': { schema: ref('Error') } } } }) } } });
  const par = (name, where, schema = S, description) => ({ name, in: where, required: where === 'path', schema, ...(description && { description }) });
  const dateS = { type: 'string', format: 'date' }, int = (minimum, maximum, dflt) => ({ type: 'integer', minimum, maximum, default: dflt }), topicS = { type: 'string', enum: TOPICS.map(t => t.id) };
  await put('openapi.json', { openapi: '3.1.0', info: { title: `${NAME} API`, version: '1.0.0', description: 'Daily AI news as structured data. Free, read-only, no key needed.' }, servers: [{ url: '__ORIGIN__/api/v1' }],
    paths: { '/latest': op('Newest briefing', ref('Edition')), '/editions': op('All briefings', O({ editions: A(ref('EditionInfo')) })), '/editions/{date}': op('One briefing', ref('Edition'), [par('date', 'path', dateS)]),
      '/stories': op('Search stories', O({ total: { type: 'integer' }, offset: { type: 'integer' }, limit: { type: 'integer' }, months_searched: A(S), stories: A(ref('StoryInfo')) }), [par('q', 'query', S, 'Words that must all appear'), par('topic', 'query', topicS), par('from', 'query', dateS), par('to', 'query', dateS), par('limit', 'query', int(1, 100, 20)), par('offset', 'query', int(0, 10000, 0))]),
      '/stories/{id}': op('One story', ref('Story'), [par('id', 'path')]), '/topics': op('Topics', O({ topics: A(O({ id: S, name: S, covers: S })) })), '/glossary': op('All terms', O({ terms: A(ref('Term')) })), '/glossary/{term}': op('One term', ref('Term'), [par('term', 'path')]),
      '/lessons': op('All lessons', O({ lessons: A(ref('Lesson')) })), '/status': op('Data freshness', O({ latest_date: dateS, generated_at: S, stories: { type: 'integer' }, hours_old: { type: 'integer' } })) },
    components: { schemas: { Error: O({ error: O({ status: { type: 'integer' }, message: S }) }), Source: O({ title: S, url: { type: 'string', format: 'uri' }, publisher: S, published: { type: 'string', format: 'date-time' } }),
      Story: O({ id: S, date: dateS, topic: topicS, headline: S, highlight: S, summary: A(S), key_points: A(S), why_it_matters: S, plain_english: S, terms: A(O({ term: S, definition: S })), outlets: { type: 'integer', description: 'How many outlets we saw reporting it' }, sources: A(ref('Source')) }),
      StoryInfo: O({ id: S, date: dateS, topic: topicS, headline: S, highlight: S, publishers: A(S), terms: A(S) }), EditionInfo: O({ date: dateS, headline: S, overview: S, stories: { type: 'integer' } }), Lesson: O({ title: S, body: A(S), try_it: S, story_id: S, date: dateS }, ['title', 'body', 'try_it']),
      Term: O({ term: S, definition: S, stories: A(O({ id: S, headline: S })) }), Edition: O({ date: dateS, generated_at: S, written_by: S, headline: S, overview: S, lesson: ref('Lesson'), stats: { type: 'object' }, stories: A(ref('Story')) }) } } });
  console.log(`Built ${editions.length} edition(s), ${editions.reduce((n, e) => n + e.stories.length, 0)} stories, ${glossary.length} glossary terms into ${OUT}/`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) build().catch(e => { console.error(e.message); process.exitCode = 1; });
