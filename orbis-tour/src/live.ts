/** Live-тур з гідом: один транспорт на вибір —
 *  ws    — свій Cloudflare Worker (proxy/live-worker.js), працює через інтернет;
 *  room  — capability «room» у артефакті claude.ai;
 *  local — BroadcastChannel (вкладки одного браузера; для тесту й демо). */
export type LiveMsg =
  | { t: 'state'; scene: string; yaw: number; pitch: number; fov: number; modal: string | null; guide: string; seq: number }
  | { t: 'chat'; name: string; text: string; role: 'guide' | 'viewer' }
  | { t: 'hello'; role: 'guide' | 'viewer' }
  | { t: 'bye' };
export type Transport = 'ws' | 'room' | 'local';

export interface LiveChannel {
  transport: Transport;
  send(m: LiveMsg): void;
  close(): void;
}

const CODE_RE = /^[a-z0-9-]{4,40}$/;
export const newCode = () => Math.random().toString(36).slice(2, 8);
export const validCode = (c: string) => CODE_RE.test(c);

export async function openLive(code: string, opts: { server?: string; onMsg: (m: LiveMsg) => void; onPeers: (n: number) => void; onState?: (ok: boolean) => void }): Promise<LiveChannel> {
  const safe = (fn: () => void) => { try { fn(); } catch { /* ігноруємо биті повідомлення */ } };
  const parse = (d: unknown): LiveMsg | null => {
    const m = (typeof d === 'string' ? JSON.parse(d) : d) as any;
    if (!m || typeof m.t !== 'string') return null;
    if (m.t === 'chat') return { t: 'chat', name: String(m.name ?? '').slice(0, 40), text: String(m.text ?? '').slice(0, 500), role: m.role === 'guide' ? 'guide' : 'viewer' };
    if (m.t === 'state') return { t: 'state', scene: String(m.scene), yaw: +m.yaw || 0, pitch: +m.pitch || 0, fov: +m.fov || 75, modal: m.modal ? String(m.modal) : null, guide: String(m.guide ?? '').slice(0, 40), seq: +m.seq || 0 };
    if (m.t === 'hello' || m.t === 'bye') return m;
    return null;
  };

  // 1) свій сервер
  if (opts.server) {
    const base = opts.server.replace(/\/$/, '').replace(/^http/, 'ws');
    const ws = new WebSocket(`${base}/room/${code}`);
    let closed = false;
    ws.onmessage = (e) => safe(() => {
      const raw = JSON.parse(e.data);
      if (raw?.t === 'peers') return opts.onPeers(+raw.n || 0);
      const m = parse(raw); if (m) opts.onMsg(m);
    });
    ws.onopen = () => opts.onState?.(true);
    ws.onclose = () => { if (!closed) opts.onState?.(false); };
    await new Promise<void>((res, rej) => { ws.addEventListener('open', () => res(), { once: true }); ws.addEventListener('error', () => rej(new Error('ws')), { once: true }); });
    return { transport: 'ws', send: (m) => ws.readyState === 1 && ws.send(JSON.stringify(m)), close: () => { closed = true; ws.close(); } };
  }

  // 2) артефакт claude.ai
  const use = (window as any).claude?.use;
  if (use) {
    const room = await Promise.race([use('room'), new Promise((r) => setTimeout(() => r(null), 2500))]).catch(() => null) as any;
    if (room) {
      try {
        const r = await room.join(`orbis-${code}`);
        r.on('live', (msg: any) => safe(() => { if (msg.sameTab) return; const m = parse(msg.data); if (m) opts.onMsg(m); }));
        r.onPeers((c: any) => opts.onPeers(c.peers.length));
        opts.onState?.(true);
        return { transport: 'room', send: (m) => { r.emit('live', m).catch(() => {}); }, close: () => { r.leave().catch(() => {}); } };
      } catch { /* падаємо на local */ }
    }
  }

  // 3) локально
  const bc = new BroadcastChannel(`orbis-live-${code}`);
  const peers = new Map<string, number>(); const me = Math.random().toString(36).slice(2);
  const ping = () => bc.postMessage({ t: 'ping', id: me });
  const count = () => { const now = Date.now(); for (const [k, v] of peers) if (now - v > 6000) peers.delete(k); opts.onPeers(peers.size + 1); };
  bc.onmessage = (e) => safe(() => {
    if (e.data?.t === 'ping') { peers.set(String(e.data.id), Date.now()); count(); return; }
    if (e.data?.t === 'leave') { peers.delete(String(e.data.id)); count(); return; }
    const m = parse(e.data); if (m) opts.onMsg(m);
  });
  const iv = setInterval(() => { ping(); count(); }, 2000); ping(); count();
  opts.onState?.(true);
  return { transport: 'local', send: (m) => bc.postMessage(m), close: () => { clearInterval(iv); bc.postMessage({ t: 'leave', id: me }); bc.close(); } };
}
