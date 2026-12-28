// A small, stateless MCP server over Streamable HTTP. It is written by hand because the official library
// used 4 to 9 ms per request in local tests, close to the 10 ms limit on Cloudflare's free plan. This uses 1 to 3 ms.
// The tests check it with the official MCP client, in the 2026-07-28 protocol and the older handshake protocol.
import { store, NotFound, BadInput } from './store.js';

const MODERN = '2026-07-28';
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const PV = 'io.modelcontextprotocol/protocolVersion';
const INFO = { name: 'chips', title: 'CHIPS: daily AI news', version: '1.0.0' };
const INSTRUCTIONS = 'Daily news about artificial intelligence. Start with get_briefing for today, or search_stories for something specific. Summaries are AI-written from the linked sources. Cite the source links when you use them.';

const date = { type: 'string', pattern: '^\\d{4}-\\d\\d-\\d\\d$', description: 'Date as YYYY-MM-DD' };
const text = (maxLength, description) => ({ type: 'string', maxLength, ...(description && { description }) });
const count = (maximum, dflt) => ({ type: 'integer', minimum: 1, maximum, default: dflt });
const tool = (name, title, description, properties, run, required = []) => ({ run, spec: { name, title, description,
  inputSchema: { type: 'object', properties, ...(required.length && { required }), additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } } });
const TOOLS = [
  tool('get_briefing', 'Get a daily AI briefing', 'The daily briefing on artificial intelligence: overview, a highlight per story, and a short lesson. Leave out date for the latest one. Set detail to "full" for complete summaries, key points and source details.',
    { date, detail: { type: 'string', enum: ['highlights', 'full'], default: 'highlights' } },
    async (s, { date, detail }) => {
      const e = await s.edition(date);
      return detail === 'full' ? e : { ...e, stories: e.stories.map(x => ({ id: x.id, topic: x.topic, headline: x.headline, highlight: x.highlight, sources: x.sources.map(y => y.url) })) };
    }),
  tool('search_stories', 'Search AI news', 'Search past AI news stories by words, topic or date range. Without dates it covers the two most recent months. Follow up with get_story for the full summary.',
    { query: { ...text(200, 'Words that must all appear'), default: '' }, topic: text(40, 'A topic id from list_topics'), from: date, to: date, limit: count(50, 10) },
    (s, { query, ...o }) => s.search({ q: query, ...o })),
  tool('get_story', 'Get one story', 'The full summary, key points, plain-English explanation, terms and source links for one story.',
    { id: text(120, 'Story id from get_briefing or search_stories') }, (s, { id }) => s.story(id), ['id']),
  tool('explain_term', 'Explain an AI term', 'A beginner-friendly definition of an AI term, with stories that used it.',
    { term: text(80) }, async (s, { term }) => { const t = term.trim() && await s.term(term); if (!t) throw new NotFound(`"${term}" is not in the glossary yet.`); return t; }, ['term']),
  tool('list_topics', 'List topics', 'The topics used to sort stories.', {}, async s => ({ topics: await s.topics() })),
  tool('list_editions', 'List past briefings', 'Dates and headlines of past briefings, newest first.',
    { limit: count(100, 30) }, async (s, { limit }) => ({ editions: (await s.editions()).slice(0, limit) })),
];

/** Checks arguments against the small part of JSON Schema used above, and fills in defaults. */
function readArgs({ properties, required = [] }, given) {
  if (given === null || typeof given !== 'object' || Array.isArray(given)) throw new BadInput('arguments must be an object');
  const out = {};
  for (const k of Object.keys(given)) if (!Object.hasOwn(properties, k)) throw new BadInput(`Unknown argument "${k}"`);
  for (const [k, p] of Object.entries(properties)) {
    const v = given[k] ?? p.default;
    if (v === undefined) { if (required.includes(k)) throw new BadInput(`${k} is required`); continue; }
    if (p.type === 'integer' ? !Number.isInteger(v) || v < p.minimum || v > p.maximum : typeof v !== 'string') throw new BadInput(p.type === 'integer' ? `${k} must be a whole number from ${p.minimum} to ${p.maximum}` : `${k} must be text`);
    if (p.maxLength && v.length > p.maxLength) throw new BadInput(`${k} must be ${p.maxLength} characters or fewer`);
    if (p.enum && !p.enum.includes(v)) throw new BadInput(`${k} must be one of: ${p.enum.join(', ')}`);
    if (p.pattern && !new RegExp(p.pattern).test(v)) throw new BadInput(`${k} must look like 2026-12-27`);
    out[k] = v;
  }
  return out;
}

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const error = (id, code, message, status = 200, data) => reply({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data && { data }) } }, status);

async function callTool(id, params, env, finish) {
  const t = TOOLS.find(t => t.spec.name === params.name);
  if (!t) return error(id, -32602, `Tool ${params.name} not found`);
  try {
    const data = await t.run(store(env), readArgs(t.spec.inputSchema, params.arguments ?? {}));
    return finish({ content: [{ type: 'text', text: JSON.stringify(data) }] });
  } catch (e) {
    if (e instanceof NotFound || e instanceof BadInput) return finish({ content: [{ type: 'text', text: e.message }], isError: true });
    console.error(e); return error(id, -32603, 'Something went wrong while reading the briefing.');
  }
}

export async function handleMcp(request, env) {
  if (request.method !== 'POST') return error(null, -32000, 'Method not allowed.', 405);
  const raw = await request.text();
  if (raw.length > 65536) return error(null, -32600, 'The request is too large.', 413);
  let msg; try { msg = JSON.parse(raw); } catch { return error(null, -32700, 'Parse error: Invalid JSON', 400); }
  if (Array.isArray(msg)) return error(null, -32600, 'Send one message at a time; batches are not supported.', 400);
  if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') return error(null, -32600, 'Invalid request', 400);
  const { id, method } = msg, params = msg.params ?? {}, header = n => request.headers.get(n);
  if (id === undefined) return new Response(null, { status: 202 }); // a notification needs no answer

  const version = params._meta?.[PV];
  if (version !== undefined) {
    // 2026-07-28: every request names its version, and the headers must repeat what the body says.
    const mismatch = why => error(id, -32020, `Bad Request: the request headers and body disagree: ${why}`, 400);
    if (header('mcp-protocol-version') !== version) return mismatch(`the body names protocol version ${version} but the MCP-Protocol-Version header is ${header('mcp-protocol-version') ?? 'absent'}`);
    if (version !== MODERN) return error(id, -32022, `Unsupported protocol version: ${version}`, 400, { supported: [MODERN], requested: version });
    if (header('mcp-method') !== method) return mismatch(`the body names method ${method} but the Mcp-Method header is ${header('mcp-method') ?? 'absent'}`);
    if (method === 'tools/call' && header('mcp-name') !== params.name) return mismatch(`the body names ${params.name} but the Mcp-Name header is ${header('mcp-name') ?? 'absent'}`);
    const finish = result => reply({ jsonrpc: '2.0', id, result: { ...result, resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': INFO } } });
    const cache = { ttlMs: 300000, cacheScope: 'public' };
    switch (method) {
      case 'server/discover': return finish({ supportedVersions: [MODERN], capabilities: { tools: {} }, instructions: INSTRUCTIONS, ...cache });
      case 'tools/list': return finish({ tools: TOOLS.map(t => t.spec), ...cache });
      case 'tools/call': return callTool(id, params, env, finish);
      default: return error(id, -32601, 'Method not found', 404);
    }
  }

  const finish = result => reply({ jsonrpc: '2.0', id, result });
  if (method === 'initialize') return finish({ protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: INFO, instructions: INSTRUCTIONS });
  const asked = header('mcp-protocol-version');
  if (asked && !LEGACY.includes(asked)) return error(id, -32000, `Bad Request: Unsupported protocol version: ${asked} (supported versions: ${[MODERN, ...LEGACY].join(', ')})`, 400);
  switch (method) {
    case 'ping': return finish({});
    case 'tools/list': return finish({ tools: TOOLS.map(t => t.spec) });
    case 'tools/call': return callTool(id, params, env, finish);
    default: return error(id, -32601, 'Method not found');
  }
}
