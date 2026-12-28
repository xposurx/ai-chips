const UA = 'ChipsBot/1.0 (daily AI news digest; links back to sources)';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function get(url, { timeout = 20000, max = 4_000_000, headers } = {}) {
  const res = await fetch(url, { headers: { 'user-agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) { await res.body?.cancel(); throw new Error(`HTTP ${res.status}`); }
  const chunks = []; let size = 0;
  for await (const c of res.body) { chunks.push(c); size += c.length; if (size > max) break; }
  return Buffer.concat(chunks).toString('utf8');
}

/** Run fn over items, at most n at once. */
export async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// Minimal robots.txt support: the group for our bot, else the "*" group; longest matching rule wins.
export function robotsAllows(txt, path, agent = 'chipsbot') {
  const groups = []; let cur = null, lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/); if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2];
    if (key === 'user-agent') { if (!lastWasAgent) groups.push(cur = { agents: [], rules: [] }); cur.agents.push(val.toLowerCase()); lastWasAgent = true; }
    else { lastWasAgent = false; if (cur && (key === 'allow' || key === 'disallow') && val) cur.rules.push([key, val]); }
  }
  const mine = groups.filter(g => g.agents.some(a => a !== '*' && a && agent.includes(a)));
  const rules = (mine.length ? mine : groups.filter(g => g.agents.includes('*'))).flatMap(g => g.rules);
  let best = ['allow', ''];
  for (const [k, p] of rules) {
    const re = new RegExp('^' + p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\$(?!$)/g, '\\$'));
    if (re.test(path) && (p.length > best[1].length || (p.length === best[1].length && k === 'allow'))) best = [k, p];
  }
  return best[0] === 'allow';
}
const robotsCache = new Map();
export async function mayFetch(url) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) robotsCache.set(u.origin, get(u.origin + '/robots.txt', { timeout: 8000, max: 500_000 })
    .catch(e => /HTTP 4(?!29)/.test(e.message) ? '' : 'User-agent: *\nDisallow: /'));
  return robotsAllows(await robotsCache.get(u.origin), u.pathname + u.search);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', eacute: 'é' };
export const decode = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});
export const plain = html => decode(decode(String(html ?? '').replace(/<!\[CDATA\[|\]\]>/g, '')).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export function articleText(html) {
  const body = html.replace(/<(script|style|noscript|nav|footer|aside|form|svg)\b[\s\S]*?<\/\1>/gi, ' ');
  const scope = body.match(/<article\b[\s\S]*<\/article>/i)?.[0] ?? body;
  const grab = s => [...s.matchAll(/<(p|li|h2)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => plain(m[2])).filter(t => t.length > 50);
  let ps = grab(scope); if (ps.join('').length < 400) ps = grab(body);
  return [...new Set(ps)].join('\n');
}
