// Runs against the Worker code in this folder, or a live site:  BASE_URL=https://… node --test tests/server.test.mjs
import test, { before } from 'node:test'; import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises'; import { existsSync } from 'node:fs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import worker from '../src/worker.js';

const LIVE = process.env.BASE_URL, BASE = LIVE ?? 'https://site.test';
const types = { json: 'application/json', xml: 'application/xml', txt: 'text/plain' };
const env = { ASSETS: { async fetch(r) {
  const p = 'dist' + decodeURIComponent(new URL(r.url ?? r).pathname);
  return existsSync(p) && !p.endsWith('/') ? new Response(await readFile(p), { headers: { 'content-type': types[p.split('.').pop()] ?? 'text/html' } }) : new Response('no', { status: 404 });
} } };
const call = (u, init) => { const r = new Request(new URL(u, BASE), init); return LIVE ? fetch(r) : worker.fetch(r, env); };
const get = async (u, status = 200) => { const r = await call(u); assert.equal(r.status, status, u); return r.json(); };
let latest; before(async () => { latest = await get('/api/v1/latest'); });

test('latest, by date, and by story agree', async () => {
  assert.ok(latest.stories.length >= 5);
  assert.equal((await get('/api/v1/editions/' + latest.date)).headline, latest.headline);
  const s = latest.stories[0]; assert.deepEqual(await get('/api/v1/stories/' + s.id), s);
});
test('every story has web sources and every id is unique', () => {
  for (const s of latest.stories) { assert.ok(s.sources.length); for (const x of s.sources) assert.match(x.url, /^https?:\/\//); }
  assert.equal(new Set(latest.stories.map(s => s.id)).size, latest.stories.length);
});
test('search filters and pages', async () => {
  const all = await get('/api/v1/stories?limit=100'); assert.ok(all.total >= latest.stories.length);
  const t = await get('/api/v1/stories?topic=policy'); assert.ok(t.stories.every(s => s.topic === 'policy'));
  assert.equal((await get('/api/v1/stories?limit=1&offset=1')).stories[0].id, all.stories[1].id);
  assert.equal((await get('/api/v1/stories?q=zzzznothing')).total, 0);
  assert.equal((await get('/api/v1/stories?to=2000-01-01')).total, 0);
});
test('the rest of the API answers', async () => {
  for (const p of ['', 'editions', 'topics', 'glossary', 'lessons', 'status', 'glossary/token', 'glossary/large%20language%20model']) await get('/api/v1/' + p);
});
test('bad requests get clear errors', async () => {
  for (const [u, s] of [['stories?limit=0', 400], ['stories?limit=abc', 400], ['stories?topic=nope', 400], ['stories?from=yesterday', 400], ['editions/2001-01-01', 404], ['editions/..%2F..%2Fx', 400], ['stories/x', 400], ['nope', 404], ['glossary/qqqq', 404], ['%E0%A4%A', 400]])
    assert.ok((await get('/api/v1/' + u, s)).error.message.length > 10, u);
  assert.equal((await call('/api/v1/latest', { method: 'POST' })).status, 405);
});
test('browsers on other sites may read the API', async () => {
  assert.equal((await call('/api/v1/topics')).headers.get('access-control-allow-origin'), '*');
  assert.equal((await call('/mcp', { method: 'OPTIONS' })).status, 204);
});
test('feeds carry full links', async () => {
  for (const p of ['/feed.xml', '/feed.json', '/llms.txt', '/openapi.json', '/sitemap.xml']) { const t = await (await call(p)).text(); assert.ok(!t.includes('__ORIGIN__'), p); assert.ok(t.includes(new URL(BASE).origin), p); }
});
for (const [name, versionNegotiation] of [['older protocol', { mode: 'legacy' }], ['2026-07-28 protocol', { mode: { pin: '2026-07-28' } }]])
  test(`MCP with the ${name}`, async () => {
    const c = new Client({ name: 'test', version: '1' }, { versionNegotiation });
    await c.connect(new StreamableHTTPClientTransport(new URL('/mcp', BASE), LIVE ? {} : { fetch: (u, i) => call(u, i) }));
    const use = async (name, args = {}) => { const r = await c.callTool({ name, arguments: args }); return r.isError ? { failed: r.content[0].text } : JSON.parse(r.content[0].text); };
    assert.deepEqual((await c.listTools()).tools.map(t => t.name).sort(), ['explain_term', 'get_briefing', 'get_story', 'list_editions', 'list_topics', 'search_stories']);
    const b = await use('get_briefing'); assert.equal(b.date, latest.date); assert.equal(b.stories[0].summary, undefined);
    assert.ok((await use('get_briefing', { detail: 'full' })).stories[0].summary.length);
    assert.equal((await use('get_story', { id: b.stories[0].id })).id, b.stories[0].id);
    assert.ok((await use('search_stories', { topic: b.stories[0].topic })).total >= 1);
    assert.match((await use('explain_term', { term: 'token' })).definition, /text/);
    assert.ok((await use('list_topics')).topics.length === 10); assert.ok((await use('list_editions')).editions.length);
    assert.match((await use('get_story', { id: '2001-01-01-x' })).failed, /no briefing/i);
    await c.close();
  });
test('MCP protocol errors match the specification', async () => {
  const send = async (body, headers = {}) => { const r = await call('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }); const t = await r.text(); return [r.status, t && (JSON.parse(t).error?.code ?? JSON.parse(t).result)]; };
  const q = (method, params) => ({ jsonrpc: '2.0', id: 7, method, params }), M = '2026-07-28', meta = v => ({ _meta: { 'io.modelcontextprotocol/protocolVersion': v } });
  const h = (v, m, n) => ({ 'mcp-protocol-version': v, 'mcp-method': m, ...(n && { 'mcp-name': n }) });
  assert.deepEqual(await send(q('tools/list', meta('2099-01-01')), h('2099-01-01', 'tools/list')), [400, -32022]);
  assert.deepEqual(await send(q('tools/list', meta(M)), h(M, 'tools/call')), [400, -32020]);
  assert.deepEqual(await send(q('tools/list', meta(M))), [400, -32020]);
  assert.deepEqual(await send(q('tools/call', { name: 'list_topics', ...meta(M) }), h(M, 'tools/call')), [400, -32020]);
  assert.deepEqual(await send(q('foo', meta(M)), h(M, 'foo')), [404, -32601]);
  assert.deepEqual(await send(q('foo')), [200, -32601]); assert.deepEqual(await send('{'), [400, -32700]); assert.deepEqual(await send('[]'), [400, -32600]); assert.deepEqual(await send('null'), [400, -32600]);
  assert.deepEqual(await send(q('tools/list', {}), { 'mcp-protocol-version': '1900-01-01' }), [400, -32000]);
  assert.deepEqual(await send({ jsonrpc: '2.0', method: 'notifications/initialized' }), [202, '']);
  assert.equal((await send(q('initialize', { protocolVersion: '1999-01-01' })))[1].protocolVersion, '2025-11-25');
  for (const args of [{ date: 'x' }, { detail: 'all' }, { extra: 1 }, { date: 5 }, []]) assert.equal((await send(q('tools/call', { name: 'get_briefing', arguments: args })))[1].isError, true, JSON.stringify(args));
  assert.equal((await send(q('tools/call', { name: 'get_story', arguments: {} })))[1].isError, true);
  assert.equal((await call('/mcp')).status, 405); assert.equal((await call('/mcp', { method: 'DELETE' })).status, 405);
  if (!LIVE) assert.equal((await call('/mcp', { method: 'POST', headers: { origin: 'null' }, body: '{}' })).status, 403);
});
