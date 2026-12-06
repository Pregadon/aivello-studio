/**
 * StoryForge proxy — Cloudflare Worker (безкоштовний план вистачає).
 * Ключі живуть ТІЛЬКИ тут, у secrets воркера, і ніколи не потрапляють у браузер.
 *
 * Маршрути:
 *   POST /openrouter/chat/completions  -> https://openrouter.ai/api/v1/chat/completions (+ Bearer OPENROUTER_KEY)
 *   POST /video                        -> VIDEO_ENDPOINT (+ Bearer VIDEO_KEY)
 *   GET  /video/:id                    -> VIDEO_ENDPOINT/:id (статус асинхронного рендеру)
 *   GET  /extract?url=...              -> серверний fetch сторінки + витяг тексту (без CORS)
 *
 * Secrets / vars (wrangler secret put ...):
 *   OPENROUTER_KEY, VIDEO_KEY, VIDEO_ENDPOINT, ALLOWED_ORIGIN (напр. https://studio.aivello.ch),
 *   MAX_TOKENS_CAP (опц., напр. 6000) — жорстка стеля на max_tokens, щоб обмежити витрати.
 *   RATE_LIMIT_PER_MIN (опц., 20) — запитів на IP за хвилину.
 */
const RL = new Map();

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGIN || '';
    const cors = {
      'Access-Control-Allow-Origin': allowed || '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Title, HTTP-Referer',
      Vary: 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (allowed && origin !== allowed) return json({ error: 'origin not allowed' }, 403, cors);

    // Rate-limit: N запитів на IP за хвилину (best-effort, в межах одного isolate).
    // Для жорсткого ліміту додайте Cloudflare Rate Limiting rule на маршрут воркера.
    const ip = req.headers.get('CF-Connecting-IP') || 'anon';
    const limit = Number(env.RATE_LIMIT_PER_MIN || 20);
    const now = Date.now();
    const hits = (RL.get(ip) || []).filter((t) => now - t < 60000);
    if (hits.length >= limit) return json({ error: 'rate limit, try again in a minute' }, 429, cors);
    hits.push(now);
    RL.set(ip, hits);
    if (RL.size > 5000) RL.clear();

    const url = new URL(req.url);
    try {
      if (url.pathname === '/openrouter/chat/completions' && req.method === 'POST') {
        const body = await req.json();
        const cap = Number(env.MAX_TOKENS_CAP || 6000);
        body.max_tokens = Math.min(Number(body.max_tokens || cap), cap);
        const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.OPENROUTER_KEY}`,
            'HTTP-Referer': allowed || 'https://storyforge.local',
            'X-Title': 'StoryForge Studio',
          },
          body: JSON.stringify(body),
        });
        return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
      }

      if (url.pathname === '/video' && req.method === 'POST') {
        const r = await fetch(env.VIDEO_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.VIDEO_KEY}` },
          body: await req.text(),
        });
        return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
      }

      if (url.pathname.startsWith('/video/') && req.method === 'GET') {
        const id = url.pathname.slice('/video/'.length);
        const r = await fetch(`${env.VIDEO_ENDPOINT.replace(/\/$/, '')}/${id}`, {
          headers: { Authorization: `Bearer ${env.VIDEO_KEY}` },
        });
        return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
      }

      if (url.pathname === '/extract' && req.method === 'GET') {
        const target = url.searchParams.get('url');
        if (!target || !/^https?:\/\//.test(target)) return json({ error: 'bad url' }, 400, cors);
        const r = await fetch(target, { headers: { 'User-Agent': 'Mozilla/5.0 StoryForgeReader/1.0' } });
        const html = await r.text();
        return json(extract(html), r.ok ? 200 : r.status, cors);
      }

      return json({ error: 'not found' }, 404, cors);
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 500, cors);
    }
  },
};

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

// Легкий екстрактор без залежностей: title + текст абзаців <p>/<h2>/<li>.
function extract(html) {
  const title = (html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) ||
    html.match(/<title[^>]*>([^<]+)/i) || [])[1] || '';
  const body = html
    .replace(/<(script|style|noscript|nav|header|footer|aside|form|svg)[\s\S]*?<\/\1>/gi, ' ');
  const blocks = [...body.matchAll(/<(p|h2|h3|li)[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((m) => decode(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
    .filter((t) => t.split(' ').length > 6);
  return { title: decode(title).trim(), text: blocks.join('\n\n').slice(0, 40000) };
}

function decode(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
}
