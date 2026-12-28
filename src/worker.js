import { store, NotFound, BadInput } from './store.js';
import { handleMcp } from './mcp.js';

// Everything here is public and read-only, so any site may read it.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id, last-event-id', 'access-control-max-age': '86400' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': status === 200 ? 'public, max-age=300' : 'no-store', 'x-content-type-options': 'nosniff' } });
const fail = (status, message) => json({ error: { status, message } }, status);

const whole = (v, name, min, max, dflt) => {
  if (v == null || v === '') return dflt;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new BadInput(`${name} must be a whole number from ${min} to ${max}`);
  return n;
};

async function api(path, params, s) {
  const [root, arg, extra] = path.split('/').map(decodeURIComponent);
  if (extra !== undefined) throw new NotFound('Unknown address. See /developers/ for the list.');
  if (arg === undefined) switch (root) {
    case '': return { name: 'CHIPS API', version: 'v1', docs: '/developers/', openapi: '/openapi.json', mcp: '/mcp' };
    case 'latest': return s.edition();
    case 'editions': return { editions: await s.editions() };
    case 'topics': return { topics: await s.topics() };
    case 'glossary': return { terms: await s.glossary() };
    case 'lessons': return { lessons: await s.lessons() };
    case 'status': { const e = await s.edition(); return { latest_date: e.date, generated_at: e.generated_at, stories: e.stories.length, hours_old: Math.round((Date.now() - Date.parse(e.generated_at)) / 36e5) }; }
    case 'stories': return s.search({ q: (params.get('q') ?? '').slice(0, 200), topic: params.get('topic') || undefined, from: params.get('from') || undefined, to: params.get('to') || undefined,
      limit: whole(params.get('limit'), 'limit', 1, 100, 20), offset: whole(params.get('offset'), 'offset', 0, 10000, 0) });
  } else switch (root) {
    case 'editions': return s.edition(arg);
    case 'stories': return s.story(arg);
    case 'glossary': { const t = await s.term(arg); if (t) return t; throw new NotFound(`"${arg}" is not in the glossary yet.`); }
  }
  throw new NotFound('Unknown address. See /developers/ for the list.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === '/mcp') {
      // Someone opening the address in a browser gets the instructions instead of a protocol error.
      if (request.method === 'GET' && request.headers.get('accept')?.includes('text/html')) return Response.redirect(url.origin + '/developers/#mcp', 302);
      const origin = request.headers.get('origin');
      if (origin && !/^https?:\/\/[^/]+$/.test(origin)) return fail(403, 'Invalid Origin header');
      const r = await handleMcp(request, env), out = new Response(r.body, r);
      for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
      return out;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405, 'This API is read-only. Use GET.');
    if (url.pathname.startsWith('/api/')) {
      try {
        const m = url.pathname.match(/^\/api\/v1(?:\/(.*?))?\/?$/);
        if (!m) throw new NotFound('Addresses start with /api/v1/');
        return json(await api(m[1] ?? '', url.searchParams, store(env)));
      } catch (e) {
        if (e instanceof NotFound) return fail(404, e.message);
        if (e instanceof BadInput) return fail(400, e.message);
        if (e instanceof URIError) return fail(400, 'The address has invalid characters.');
        console.error(e); return fail(500, 'Something went wrong while reading the briefing.');
      }
    }
    // Feeds need full links. The site's address is filled in here, so the project works on any domain.
    const r = await env.ASSETS.fetch(new Request(url, { headers: {} }));
    if (!r.ok) return r;
    const out = new Response((await r.text()).replaceAll('__ORIGIN__', url.origin), { status: 200, headers: { ...CORS, 'content-type': r.headers.get('content-type'), 'cache-control': 'public, max-age=600' } });
    if (url.pathname === '/feed.xml') out.headers.set('content-type', 'application/rss+xml; charset=utf-8');
    return out;
  },
};
