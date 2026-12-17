/**
 * Витягування тексту статті з URL. Ланцюжок спроб:
 *  1) ваш proxy (/extract?url=) — найнадійніше, без CORS;
 *  2) публічний reader-endpoint (r.jina.ai) — безкоштовний з лімітами, CORS дозволений;
 *  3) прямий fetch + DOMParser — працює лише для сайтів, які дозволяють CORS.
 * Якщо все впало — UI показує поле ручної вставки тексту.
 */

export interface Extracted {
  title: string;
  text: string;
  via: string;
}

const MIN_CHARS = 200;

function cleanText(t: string) {
  return t
    .replace(/\r/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // markdown images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // markdown links -> text
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function htmlToText(html: string): Extracted {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,nav,header,footer,aside,form,iframe,svg,figure').forEach((n) => n.remove());
  const root = doc.querySelector('article') ?? doc.querySelector('main') ?? doc.body;
  const paras = [...root.querySelectorAll('p,h2,h3,li')]
    .map((p) => p.textContent?.trim() ?? '')
    .filter((t) => t.split(/\s+/).length > 6);
  const title = doc.querySelector('meta[property="og:title"]')?.getAttribute('content') ?? doc.title ?? '';
  return { title: title.trim(), text: cleanText(paras.join('\n\n')), via: 'direct' };
}

async function withTimeout(p: (s: AbortSignal) => Promise<Response>, ms: number) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await p(ctl.signal);
  } finally {
    clearTimeout(t);
  }
}

export async function extractArticle(url: string, proxyUrl: string): Promise<Extracted> {
  const u = new URL(url); // кидає помилку на невалідний URL
  const errors: string[] = [];

  if (proxyUrl) {
    try {
      const r = await withTimeout((s) => fetch(`${proxyUrl.replace(/\/$/, '')}/extract?url=${encodeURIComponent(u.href)}`, { signal: s }), 15000);
      if (r.ok) {
        const j = await r.json();
        if ((j.text ?? '').length > MIN_CHARS) return { title: j.title ?? '', text: cleanText(j.text), via: 'proxy' };
      }
      errors.push(`proxy ${r.status}`);
    } catch (e) {
      errors.push(`proxy: ${(e as Error).message}`);
    }
  }

  try {
    const r = await withTimeout((s) => fetch(`https://r.jina.ai/${u.href}`, { signal: s, headers: { Accept: 'text/plain' } }), 20000);
    if (r.ok) {
      const raw = await r.text();
      const title = raw.match(/^Title:\s*(.+)$/m)?.[1] ?? '';
      const body = raw.split(/Markdown Content:\s*/)[1] ?? raw;
      const text = cleanText(body);
      if (text.length > MIN_CHARS) return { title, text, via: 'reader (r.jina.ai)' };
    }
    errors.push(`reader ${r.status}`);
  } catch (e) {
    errors.push(`reader: ${(e as Error).message}`);
  }

  try {
    const r = await withTimeout((s) => fetch(u.href, { signal: s }), 10000);
    if (r.ok) {
      const ex = htmlToText(await r.text());
      if (ex.text.length > MIN_CHARS) return ex;
    }
    errors.push(`direct ${r.status}`);
  } catch (e) {
    errors.push(`direct: blocked by CORS or network`);
  }

  throw new Error(`Could not extract the page (${errors.join('; ')}). Paste the article text manually below.`);
}
