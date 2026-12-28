// The site works without this file. It adds filtering, search, simple mode, copying and sharing.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
document.documentElement.classList.add('has-js');
const remember = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
const flash = (b, text) => { const old = b.dataset.label ??= b.textContent; b.textContent = text; clearTimeout(b.timer); b.timer = setTimeout(() => { b.textContent = old; }, 2500); };
const copy = async (b, text) => { try { await navigator.clipboard.writeText(text); flash(b, 'Copied'); } catch { prompt('Copy this text:', text); } };
const count = n => n === 1 ? '1 story' : `${n} stories`;

for (const c of $$('pre code')) c.textContent = c.textContent.replaceAll('__HERE__', location.origin);

const simple = $('#simple');
if (simple) {
  const set = on => { document.body.classList.toggle('easy', on); simple.setAttribute('aria-pressed', on); };
  set(remember('simple') === '1');
  simple.addEventListener('click', () => { const on = simple.getAttribute('aria-pressed') !== 'true'; set(on); remember('simple', on ? '1' : '0'); });
}

$('#copy')?.addEventListener('click', e => {
  const easy = document.body.classList.contains('easy');
  const rows = $$('.story').filter(s => !s.hidden).map(s => `${$('h3', s).textContent}\n${$(easy ? '.simple' : '.highlight', s).textContent}\n${$('h3 a', s).href}`);
  copy(e.currentTarget, `AI briefing, ${$('.hero time').textContent}\n${$('.hero h1 .sr').textContent}\n\n${rows.join('\n\n')}`);
});

const filters = $$('[data-filter]');
for (const b of filters) b.addEventListener('click', () => {
  const on = b.getAttribute('aria-pressed') !== 'true';
  for (const f of filters) f.setAttribute('aria-pressed', on && f === b);
  document.body.classList.toggle('has-filter', on);
  let n = 0;
  for (const s of $$('.story')) { s.hidden = on && s.dataset.topic !== b.dataset.filter; if (!s.hidden) n++; }
  $('#filter-status').textContent = on ? `Showing ${count(n)} in ${$('span', b).textContent}. Select it again to see everything.` : '';
});

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-share]'); if (!b) return;
  const url = new URL(b.dataset.share, location.origin).href, title = b.closest('article').querySelector('h1, h3').textContent;
  if (navigator.share) { try { await navigator.share({ title, url }); } catch { /* closed by the reader */ } } else copy(b, `${title}\n${url}`);
});

const gq = $('#gq');
gq?.addEventListener('input', () => {
  const q = gq.value.trim().toLowerCase(); let n = 0;
  for (const d of $$('.glossary > div')) { d.hidden = !d.textContent.toLowerCase().includes(q); if (!d.hidden) n++; }
  $('#gnone').textContent = n ? '' : `No glossary entry mentions “${gq.value.trim()}”. Try a shorter word.`;
});

const form = $('#search');
if (form) {
  // Reads the static data files, so searching does not use up the site's daily request allowance.
  const load = u => load[u] ??= fetch(u).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(e => { delete load[u]; throw e; });
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text) x.textContent = text; return x; };
  let shown = 30, run = 0;
  const search = async () => {
    const id = ++run, f = Object.fromEntries(new FormData(form)), q = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)); history.replaceState(null, '', qs.size ? `?${qs}` : location.pathname);
    const out = $('#results'), status = $('#search-status');
    if (!qs.size) { out.replaceChildren(); status.textContent = ''; return; }
    try {
      const [months, topics] = await Promise.all([load('/data/months.json'), load('/data/topics.json')]);
      const all = (await Promise.all((f.month ? [f.month] : months).map(m => load(`/data/index/${m}.json`)))).flat();
      if (id !== run) return;
      const hits = all.filter(s => (!f.topic || s.topic === f.topic) && q.every(w => `${s.headline} ${s.highlight} ${s.terms.join(' ')} ${s.publishers.join(' ')}`.toLowerCase().includes(w)));
      status.textContent = hits.length ? `${count(hits.length)} found` : 'No stories match. Try fewer words or another topic.';
      out.replaceChildren(...hits.slice(0, shown).map(s => {
        const a = el('article', 'story'), n = topics.findIndex(t => t.id === s.topic), h = el('h3'), l = el('a', '', s.headline);
        l.href = `/story/${s.id}/`; h.append(l);
        a.append(el('span', `topic t${n}`, topics[n]?.name ?? s.topic), h, el('p', '', s.highlight), el('p', 'quiet', `${s.date}, from ${s.publishers.join(', ')}`));
        return a;
      }));
      if (hits.length > shown) { const b = el('button', '', 'Show more stories'); b.type = 'button'; b.id = 'more'; b.onclick = () => { shown += 30; search(); }; out.append(b); }
    } catch { if (id === run) status.textContent = 'The archive did not load. Check your connection, then search again.'; }
  };
  for (const [k, v] of new URLSearchParams(location.search)) if (form.elements[k]) form.elements[k].value = v;
  let wait; form.addEventListener('input', () => { shown = 30; clearTimeout(wait); wait = setTimeout(search, 200); });
  form.addEventListener('submit', e => { e.preventDefault(); search(); });
  search();
}
