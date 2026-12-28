// Collect today's AI news, summarize it, and save data/editions/<date>.json
//   node collector/run.mjs                      full run
//   node collector/run.mjs --gather             only collect; saves work/candidates.json
//   node collector/run.mjs --summaries f.json   use summaries written elsewhere, with the same checks
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { collect, gather } from './gather.mjs';
import { summarizeWithAI, checkStory, checkEdition, llmConfig } from './summarize.mjs';

const arg = n => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1] ?? true; };
const DIR = 'data/editions', WORK = 'work/candidates.json';
const date = new Date().toISOString().slice(0, 10);
export const slug = t => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');

export function assemble({ done, edition, model, stats, date, now = new Date() }) {
  // Two write-ups of one event become one story that links to the sources of both.
  for (const [keep, drop] of edition.duplicates) {
    const a = done[keep - 1].src, b = done[drop - 1].src, urls = new Set(a.articles.map(x => x.url));
    done[keep - 1].src = { ...a, mentions: Math.max(a.mentions + b.mentions, 1), articles: [...a.articles, ...b.articles.filter(x => !urls.has(x.url))] };
  }
  const used = new Set(), order = edition.order.map(i => done[i - 1]);
  const ids = new Map(order.map(d => { let id = `${date}-${slug(d.headline)}`; while (used.has(id)) id += '-2'; used.add(id); return [d, id]; }));
  return {
    date, generated_at: now.toISOString(), written_by: model, headline: edition.headline, overview: edition.overview,
    lesson: { title: edition.lesson.title, body: edition.lesson.body, try_it: edition.lesson.try_it, story_id: ids.get(done[edition.lesson.story - 1]) },
    stats: { items_scanned: stats.found, ...stats.counts },
    stories: order.map(d => { const { src, relevant, ...rest } = d; return { id: ids.get(d), date, ...rest, outlets: src.mentions, // Cite only what was actually read.
      sources: (src.articles.filter(a => a.text?.length > 200).length ? src.articles.filter(a => a.text?.length > 200) : src.articles).map(({ title, url, source, published }) => ({ title, url, publisher: source, published })) }; }),
  };
}

async function main() {
  await mkdir(DIR, { recursive: true }); await mkdir('work', { recursive: true });
  const files = (await readdir(DIR)).filter(f => f.endsWith('.json') && f < date + '.json').sort().slice(-7);
  const previous = (await Promise.all(files.map(async f => JSON.parse(await readFile(`${DIR}/${f}`, 'utf8')).stories))).flat();
  const handwritten = arg('--summaries');
  let found;
  if (handwritten) found = JSON.parse(await readFile(WORK, 'utf8'));
  else {
    if (!arg('--gather')) llmConfig(); // fail early if nothing can write the summaries
    const collected = arg('--reuse') ? JSON.parse(await readFile('work/items.json', 'utf8')) : await collect({ previous });
    await writeFile('work/items.json', JSON.stringify(collected)); // handy for tuning: rerun with --gather --reuse
    found = await gather({ collected });
    await writeFile(WORK, JSON.stringify(found, null, 1));
  }
  console.log(`Found ${found.stats.found} items ${JSON.stringify(found.stats.counts)}; kept ${found.stories.length} stories`);
  for (const p of found.stats.problems) console.log('  source problem:', p);
  if (arg('--gather')) return;
  let result;
  if (handwritten) {
    const j = JSON.parse(await readFile(handwritten, 'utf8'));
    const done = j.stories.map(({ index, merge = [], ...x }) => {
      const all = [index, ...merge].map(i => found.stories[i]), src = { mentions: Math.max(...all.map(a => a.mentions)), articles: all.flatMap(a => a.articles) };
      try { return { ...checkStory({ relevant: true, ...x }, src.articles), src }; }
      catch (e) { throw new Error(`Story ${index}: ${e.message}`); } });
    result = { done, edition: checkEdition(j.edition, done.length), problems: [], model: j.model };
  } else result = await summarizeWithAI(found.stories);
  for (const p of result.problems) console.log('  skipped story:', p);
  await writeFile(`${DIR}/${date}.json`, JSON.stringify(assemble({ ...result, stats: found.stats, date }), null, 1) + '\n');
  console.log(`Saved ${DIR}/${date}.json with ${result.done.length - result.edition.duplicates.length} stories`);
}
if (import.meta.main) main().catch(e => { console.error(e.message); process.exitCode = 1; });
