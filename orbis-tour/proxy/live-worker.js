// Orbis Tour — relay для live-турів (Cloudflare Workers + Durable Objects, безкоштовний план).
// Деплой: npx wrangler deploy   →   у редакторі «Тур» → «Live-сервер»: wss://<name>.<you>.workers.dev
// Кімната = код сесії. Сервер нічого не зберігає, лише пересилає повідомлення й рахує учасників.
export class LiveRoom {
  constructor(state) { this.state = state; this.last = null; }
  async fetch(req) {
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    if (this.last) server.send(this.last); // новенький одразу бачить поточну сцену гіда
    this.count();
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > 8192) return;
    let t; try { t = JSON.parse(msg).t; } catch { return; }
    if (!['state', 'chat', 'hello', 'bye'].includes(t)) return;
    if (t === 'state') this.last = msg;
    for (const s of this.state.getWebSockets()) if (s !== ws) { try { s.send(msg); } catch {} }
  }
  webSocketClose() { this.count(); }
  webSocketError() { this.count(); }
  count() {
    const all = this.state.getWebSockets(); const m = JSON.stringify({ t: 'peers', n: all.length });
    for (const s of all) { try { s.send(m); } catch {} }
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const m = url.pathname.match(/^\/room\/([a-z0-9-]{4,40})$/);
    if (!m) return new Response('Orbis live relay OK', { headers: { 'content-type': 'text/plain' } });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const allowed = (env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim());
    const origin = req.headers.get('Origin') || '';
    if (!allowed.includes('*') && !allowed.includes(origin)) return new Response('Forbidden origin', { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  },
};
