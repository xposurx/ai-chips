// Reads the published JSON files. Shared by the API and the MCP server.
export const DATE = /^\d{4}-\d\d-\d\d$/;
const cache = new Map(); // files only change with a new deploy, which starts fresh Workers

export class NotFound extends Error {}
export class BadInput extends Error {}

export function store(env) {
  const read = async path => {
    if (!cache.has(path)) {
      const r = await env.ASSETS.fetch(new URL('/data/' + path, 'https://assets.local'));
      if (!r.ok) throw new NotFound(`Nothing found at ${path}`);
      if (cache.size > 40) cache.clear();
      cache.set(path, await r.json());
    }
    return cache.get(path);
  };
  const s = {
    editions: () => read('editions.json'),
    topics: () => read('topics.json'),
    glossary: () => read('glossary.json'),
    lessons: () => read('lessons.json'),
    async edition(date) {
      if (date && !DATE.test(date)) throw new BadInput('date must look like 2026-12-27');
      try { return await read(date ? `editions/${date}.json` : 'latest.json'); }
      catch (e) { if (e instanceof NotFound) throw new NotFound(`There is no briefing for ${date ?? 'today'}. List the available dates with editions.`); throw e; }
    },
    async story(id) {
      const date = String(id).slice(0, 10);
      if (!DATE.test(date)) throw new BadInput('A story id starts with its date, like 2026-12-27-some-headline');
      const st = (await s.edition(date)).stories.find(x => x.id === id);
      if (!st) throw new NotFound(`There is no story with the id ${id}`);
      return st;
    },
    async term(q) {
      const k = q.trim().toLowerCase(), all = await s.glossary();
      return all.find(t => t.term.toLowerCase() === k) ?? all.find(t => t.term.toLowerCase().includes(k)) ?? null;
    },
    /** Searches up to 3 months at a time; without dates, the 2 most recent months. */
    async search({ q = '', topic, from, to, limit = 20, offset = 0 }) {
      for (const [k, v] of Object.entries({ from, to })) if (v && !DATE.test(v)) throw new BadInput(`${k} must look like 2026-12-27`);
      if (topic && !(await s.topics()).some(t => t.id === topic)) throw new BadInput(`Unknown topic "${topic}". Use one of: ${(await s.topics()).map(t => t.id).join(', ')}`);
      let months = (await read('months.json')).filter(m => (!from || m >= from.slice(0, 7)) && (!to || m <= to.slice(0, 7)));
      months = months.slice(0, from ? 3 : 2);
      const need = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
      const hits = [];
      for (const m of months) for (const x of await read(`index/${m}.json`)) {
        if ((topic && x.topic !== topic) || (from && x.date < from) || (to && x.date > to)) continue;
        const head = x.headline.toLowerCase(), rest = `${x.highlight} ${x.terms.join(' ')} ${x.publishers.join(' ')}`.toLowerCase();
        let score = 0;
        if (!need.every(w => { const h = head.includes(w), r = rest.includes(w); score += h ? 3 : r ? 1 : 0; return h || r; })) continue;
        hits.push([score, x]);
      }
      hits.sort((a, b) => b[0] - a[0] || b[1].date.localeCompare(a[1].date));
      return { total: hits.length, offset, limit, months_searched: months, stories: hits.slice(offset, offset + limit).map(h => h[1]) };
    },
  };
  return s;
}
