import type { Project, Tour } from './types';

let W = 3072, H = 1536; const TAU = Math.PI * 2;
import { bakeTiles } from './tiles';
// безшовний «шум» із цілих гармонік — краї панорами збігаються
function ridge(x: number, seed: number, harm: [number, number][]) {
  let v = 0; for (const [f, a] of harm) v += Math.sin((x / W) * TAU * f + seed * f * 1.7) * a; return v;
}
function canvas() { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')!] as const; }
function sky(g: CanvasRenderingContext2D, stops: [number, string][]) {
  const gr = g.createLinearGradient(0, 0, 0, H * 0.5); for (const [o, c] of stops) gr.addColorStop(o, c);
  g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.5);
}
function mountains(g: CanvasRenderingContext2D, base: number, amp: number, seed: number, color: string, snow?: string) {
  g.fillStyle = color; g.beginPath(); g.moveTo(0, H);
  const pts: [number, number][] = [];
  for (let x = 0; x <= W; x += 6) {
    const y = base - amp * (0.55 + 0.45 * ridge(x, seed, [[2, 0.5], [5, 0.3], [11, 0.15], [23, 0.07]]));
    pts.push([x, y]); g.lineTo(x, y);
  }
  g.lineTo(W, H); g.closePath(); g.fill();
  if (snow) {
    g.fillStyle = snow;
    for (const [x, y] of pts) if (base - y > amp * 0.82) g.fillRect(x, y, 6, (base - y - amp * 0.82) * 0.6 + 2);
  }
}
function sun(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: string) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r * 6); gr.addColorStop(0, c); gr.addColorStop(0.15, c); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(x - r * 6, y - r * 6, r * 12, r * 12);
}
function water(g: CanvasRenderingContext2D, top: number, bottom: number, c1: string, c2: string, sunX: number) {
  const gr = g.createLinearGradient(0, top, 0, bottom); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
  g.fillStyle = gr; g.fillRect(0, top, W, bottom - top);
  for (let i = 0; i < 900; i++) {
    const y = top + Math.pow(Math.random(), 1.6) * (bottom - top), x = Math.random() * W, l = 10 + (y - top) * 0.25;
    const nearSun = Math.abs(((x - sunX + W * 1.5) % W) - W / 2) < 60 + (y - top) * 0.4;
    g.fillStyle = nearSun ? 'rgba(255,220,160,.55)' : 'rgba(255,255,255,.07)'; g.fillRect(x, y, l, 1.5);
  }
}

function lake() {
  const [c, g] = canvas(); const hz = H * 0.53, sx = W * 0.62;
  sky(g, [[0, '#1b2a4a'], [0.55, '#5b6fa0'], [0.85, '#e9a77f'], [1, '#f6cf9c']]);
  sun(g, sx, hz - 40, 22, 'rgba(255,236,200,1)');
  mountains(g, hz, 230, 1.3, '#6b6f93', '#e8e6f3');
  mountains(g, hz, 120, 4.1, '#4c4f71');
  water(g, hz, H * 0.78, '#7d7fa6', '#263252', sx);
  // набережна
  const gr = g.createLinearGradient(0, H * 0.78, 0, H); gr.addColorStop(0, '#8c7b6b'); gr.addColorStop(1, '#3a312b');
  g.fillStyle = gr; g.fillRect(0, H * 0.78, W, H * 0.22);
  g.fillStyle = '#2b2622'; g.fillRect(0, H * 0.765, W, 10);
  for (let x = 0; x < W; x += 48) { g.fillRect(x, H * 0.72, 5, H * 0.05); }
  g.fillRect(0, H * 0.72, W, 5);
  for (let x = 120; x < W; x += 512) { g.fillStyle = '#1d1a17'; g.fillRect(x, H * 0.5, 8, H * 0.27); g.fillStyle = '#ffe9b0'; g.beginPath(); g.arc(x + 4, H * 0.5, 12, 0, TAU); g.fill(); }
  return c.toDataURL('image/jpeg', 0.86);
}

function terrace() {
  W = 8192; H = 4096;
  const [c, g] = canvas(); const hz = H * 0.5;
  sky(g, [[0, '#2f7fd1'], [0.7, '#8cc3ef'], [1, '#d9eefb']]);
  sun(g, W * 0.15, H * 0.18, 26, 'rgba(255,255,240,1)');
  for (let i = 0; i < 26; i++) { const x = Math.random() * W, y = H * (0.08 + Math.random() * 0.25); g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(x, y, 80 + Math.random() * 120, 18 + Math.random() * 14, 0, 0, TAU); g.fill(); }
  mountains(g, hz, 200, 2.2, '#7d93b8', '#f4f7fb');
  water(g, hz, H * 0.58, '#5f8fbf', '#3c6d9e', W * 0.15);
  // виноградники Лаво
  mountains(g, H * 0.62, 70, 6.6, '#5c8a3a');
  for (let r = 0; r < 34; r++) {
    const y0 = H * 0.6 + r * r * 0.55 + r * 4;
    g.strokeStyle = r % 2 ? '#3f6b26' : '#6e9e45'; g.lineWidth = 2 + r * 0.45; g.beginPath();
    for (let x = 0; x <= W; x += 16) g.lineTo(x, y0 + ridge(x, r * 0.3, [[3, 6], [7, 3]]));
    g.stroke();
  }
  // кам'яна тераса
  g.fillStyle = '#b8a48a'; g.fillRect(0, H * 0.86, W, H * 0.14);
  g.fillStyle = '#8f7c64'; for (let x = 0; x < W; x += 96) g.fillRect(x, H * 0.86, 3, H * 0.14);
  // дрібні деталі, які видно лише на 8K-зумі: виноградні грона й таблички
  for (let k = 0; k < 2600; k++) { const x = Math.random() * W, y = H * (0.64 + Math.random() * 0.2); g.fillStyle = Math.random() < 0.5 ? '#4b2a5c' : '#6b3b7a'; g.beginPath(); g.arc(x, y, 2 + Math.random() * 3, 0, TAU); g.fill(); }
  g.fillStyle = '#fff'; g.font = 'bold 22px sans-serif'; for (let x = 300; x < W; x += 1400) g.fillText('Lavaux AOC · Grand Cru', x, H * 0.84);
  const out = c; W = 3072; H = 1536; return out;
}

function lounge() {
  const [c, g] = canvas(); const top = H * 0.32, bot = H * 0.7;
  g.fillStyle = '#efe9e1'; g.fillRect(0, 0, W, top);
  for (let i = 0; i < 4; i++) { g.fillStyle = 'rgba(255,246,220,.9)'; g.beginPath(); g.arc(W * (0.125 + i * 0.25), H * 0.12, 26, 0, TAU); g.fill(); }
  const walls = ['#d9cbb8', '#cdbda7', '#d9cbb8', '#cdbda7'];
  walls.forEach((w, i) => { g.fillStyle = w; g.fillRect(i * W / 4, top, W / 4, bot - top); });
  g.fillStyle = '#9c8a73'; for (let i = 0; i < 4; i++) g.fillRect(i * W / 4 - 3, top, 6, bot - top);
  // панорамні вікна на озеро (стіни 1 і 2)
  for (const i of [0, 1]) {
    const x = i * W / 4 + 70, w = W / 4 - 140, y = top + 30, h = bot - top - 90;
    const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#9cc6ea'); gr.addColorStop(0.55, '#d8e9f5'); gr.addColorStop(0.56, '#6f97bf'); gr.addColorStop(1, '#3d6690');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = '#7f8fae'; g.beginPath(); g.moveTo(x, y + h * 0.56);
    for (let k = 0; k <= w; k += 8) g.lineTo(x + k, y + h * 0.56 - 40 - 30 * Math.sin(k / 37 + i) - 20 * Math.sin(k / 13)); g.lineTo(x + w, y + h * 0.56); g.fill();
    g.strokeStyle = '#3b3128'; g.lineWidth = 10; g.strokeRect(x, y, w, h); g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); g.stroke();
  }
  // двері (стіна 3), картина (стіна 4)
  g.fillStyle = '#6d5440'; g.fillRect(W * 0.5 + 300, top + 20, 180, bot - top - 20); g.fillStyle = '#e2c27a'; g.beginPath(); g.arc(W * 0.5 + 455, (top + bot) / 2 + 30, 8, 0, TAU); g.fill();
  g.fillStyle = '#2d3e50'; g.fillRect(W * 0.75 + 220, top + 60, 330, 220); g.fillStyle = '#e07a5f'; g.beginPath(); g.arc(W * 0.75 + 385, top + 170, 60, 0, TAU); g.fill();
  // дерев'яна підлога
  g.fillStyle = '#8b6a4a'; g.fillRect(0, bot, W, H - bot);
  for (let y = bot; y < H; y += 22) { g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, y, W, 2); }
  for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(60,40,20,.15)'; g.fillRect(Math.random() * W, bot + Math.random() * (H - bot), 2, 20); }
  // диван
  g.fillStyle = '#3e5c76'; g.fillRect(W * 0.3, bot - 40, 520, 90); g.fillRect(W * 0.3, bot - 110, 520, 80);
  return c.toDataURL('image/jpeg', 0.86);
}

function thumb(src: string) {
  return new Promise<string>((res) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = 320; c.height = 160; c.getContext('2d')!.drawImage(im, 0, 0, 320, 160); res(c.toDataURL('image/jpeg', 0.78)); }; im.src = src; });
}

function floorplanSvg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560">
<rect width="800" height="560" fill="#f7f4ef"/>
<g fill="none" stroke="#2c3440" stroke-width="10" stroke-linejoin="round">
<rect x="40" y="40" width="440" height="300"/><rect x="480" y="40" width="280" height="300"/>
<path d="M40 340 H760 V520 H40 Z" stroke-dasharray="2 0"/></g>
<g fill="#2c3440" font-family="sans-serif" font-size="26" font-weight="600">
<text x="190" y="270">Lounge</text><text x="560" y="200">Suite</text><text x="360" y="495">Terrasse</text></g>
<rect x="250" y="335" width="120" height="12" fill="#f7f4ef"/><rect x="474" y="150" width="12" height="90" fill="#f7f4ef"/>
<path d="M40 540 H760" stroke="#5b8fc7" stroke-width="18"/>
<text x="400" y="553" fill="#fff" font-family="sans-serif" font-size="14" text-anchor="middle">LAC LÉMAN</text>
</svg>`;
  return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
}

export async function makeDemo(): Promise<Project> {
  const big = terrace(); // 8K → multires-тайли (як для справжніх 8K-панорам)
  const bBlob = await new Promise<Blob>((r) => big.toBlob((x) => r(x!), 'image/jpeg', 0.9));
  const prev = document.createElement('canvas'); prev.width = 4096; prev.height = 2048; prev.getContext('2d')!.drawImage(big, 0, 0, 4096, 2048);
  const b = prev.toDataURL('image/jpeg', 0.86);
  let tiles: Awaited<ReturnType<typeof bakeTiles>> | null = null;
  try { tiles = await bakeTiles(bBlob, 'tl_demo'); } catch { tiles = null; }
  const [a, c] = [lake(), lounge()];
  const [ta, tb, tc] = await Promise.all([thumb(a), thumb(b), thumb(c)]);
  const tour: Tour = {
    title: 'Villa Léman — Montreux', brand: '#2bb3a3', start: 's_lake', autoSeconds: 12, rotateSpeed: 4, idleRotate: true,
    webhook: '', trackEvents: false, floorplan: 'a_plan',
    scenes: [
      { id: 's_lake', name: 'Quai de Montreux', image: 'a_lake', thumb: 't_lake', north: 0,
        narration: 'Bienvenue à la Villa Léman. Vous êtes sur le quai de Montreux, face aux Dents du Midi.', pin: { x: 0.5, y: 0.97 }, initial: { yaw: 40, pitch: 0, fov: 80 },
        hotspots: [
          { id: 'h1', kind: 'scene', yaw: -60, pitch: -8, title: 'Terrasse Lavaux', text: '', target: 's_terrace' },
          { id: 'h2', kind: 'info', yaw: 40, pitch: 6, title: 'Lac Léman', text: 'Le plus grand lac alpin d’Europe occidentale. Vue directe sur les Dents du Midi.' },
          { id: 'h3', kind: 'link', yaw: 120, pitch: -2, title: 'Aivello Studio', text: '', url: 'https://aivello.ch' },
        ] },
      { id: 's_terrace', name: 'Terrasse Lavaux', image: 'a_terrace', thumb: 't_terrace', north: 0, tiles: tiles?.meta,
        narration: 'Terrasse panoramique sur les vignobles de Lavaux. Zoomez sur les vignes : la scène est en 8K, chargée par tuiles.', pin: { x: 0.42, y: 0.78 }, initial: { yaw: 10, pitch: -4, fov: 78 },
        hotspots: [
          { id: 'h4', kind: 'scene', yaw: 170, pitch: -6, title: 'Lounge', text: '', target: 's_lounge' },
          { id: 'h5', kind: 'scene', yaw: -100, pitch: -10, title: 'Quai', text: '', target: 's_lake' },
          { id: 'h6', kind: 'info', yaw: 20, pitch: -14, title: 'Vignobles UNESCO', text: 'Terrasses de Lavaux — patrimoine mondial depuis 2007.' },
        ] },
      { id: 's_lounge', name: 'Lounge', image: 'a_lounge', thumb: 't_lounge', north: 0,
        narration: 'Le salon de soixante-quatre mètres carrés, avec baies vitrées sur le lac.', pin: { x: 0.3, y: 0.36 }, initial: { yaw: 45, pitch: 0, fov: 85 },
        hotspots: [
          { id: 'h7', kind: 'scene', yaw: 125, pitch: -8, title: 'Terrasse', text: '', target: 's_terrace' },
          { id: 'h8', kind: 'lead', yaw: 0, pitch: -10, title: 'Réserver une visite', text: 'Laissez vos coordonnées — nous vous rappelons sous 24 h.' },
          { id: 'h9', kind: 'image', yaw: -110, pitch: 4, title: 'Plan de la suite', text: 'Surface 64 m², 2 chambres.', image: 'a_plan' },
        ] },
    ],
  };
  return { version: 1, tour, assets: { a_lake: a, a_terrace: b, a_lounge: c, t_lake: ta, t_terrace: tb, t_lounge: tc, a_plan: floorplanSvg(), ...(tiles?.tiles ?? {}) } };
}
