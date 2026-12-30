export const uid = (p = '') => p + Math.random().toString(36).slice(2, 9);

export function readAsDataURL(f: Blob) {
  return new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(f); });
}

function canvasFrom(src: CanvasImageSource, w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, h); return c;
}

/** Equirectangular → JPEG у межах maxTexture (обрізаємо до 2:1, якщо пропорції інші). */
export async function processPanorama(file: Blob, maxTex: number) {
  const bmp = await createImageBitmap(file);
  const ratio = bmp.width / bmp.height;
  const warn = Math.abs(ratio - 2) > 0.05;
  const w = Math.min(bmp.width, maxTex, 8192), h = Math.round(w / 2);
  const image = canvasFrom(bmp, w, h).toDataURL('image/jpeg', 0.9);
  const thumb = canvasFrom(bmp, 320, 160).toDataURL('image/jpeg', 0.78);
  const srcWidth = bmp.width; bmp.close();
  return { image, thumb, warn, srcWidth };
}

export async function processImage(file: Blob, max = 1600) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = canvasFrom(bmp, Math.round(bmp.width * k), Math.round(bmp.height * k)); bmp.close();
  return file.type === 'image/png' || file.type === 'image/svg+xml' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88);
}

// У пісочниці claude.ai прямі завантаження заборонені → capability "downloads"; деінде — звичайне <a download>.
const dlCap: Promise<any> | null = (() => { try { return (window as any).claude?.use?.('downloads') ?? null; } catch { return null; } })();
export async function download(name: string, data: string | Blob, type = 'application/octet-stream') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  if (dlCap) {
    const d = await Promise.race([dlCap, new Promise((r) => setTimeout(() => r(undefined), 1500))]).catch(() => null);
    if (d) {
      try { await d.save({ filename: name, data: blob }); return true; }
      catch { try { await d.save({ filename: name, data: await blob.text() }); return true; } catch { return false; } }
    }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}

export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'tour';

export function videoEmbed(url: string): { kind: 'iframe' | 'video'; src: string } {
  const yt = url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
  if (yt) return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1` };
  const vm = url.match(/vimeo\.com\/(\d+)/);
  if (vm) return { kind: 'iframe', src: `https://player.vimeo.com/video/${vm[1]}?autoplay=1` };
  return { kind: 'video', src: url };
}

export function dataUrlToBlob(u: string) { const { bytes, mime } = dataUrlBytes(u); return new Blob([bytes], { type: mime }); }
export function dataUrlBytes(u: string): { bytes: Uint8Array; mime: string } {
  const i = u.indexOf(','); const head = u.slice(5, i); const mime = head.split(';')[0] || 'application/octet-stream';
  if (head.includes(';base64')) { const b = atob(u.slice(i + 1)); const a = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) a[k] = b.charCodeAt(k); return { bytes: a, mime }; }
  return { bytes: new TextEncoder().encode(decodeURIComponent(u.slice(i + 1))), mime };
}
export const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mp4': 'm4a', 'model/gltf-binary': 'glb' };
