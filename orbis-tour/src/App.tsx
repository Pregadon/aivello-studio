import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle, Info, Image as ImageIcon, PlayCircle, ExternalLink, Mail, Plus, Trash2, Star, ChevronUp, ChevronDown,
  Undo2, Redo2, Eye, Pencil, Download, Upload, FileJson, Maximize, Minimize, RotateCw, Smartphone, Glasses, Share2,
  Camera, Map as MapIcon, X, Play, Pause, Layers, Settings, MousePointer2, RefreshCcw, Check, Compass,
  Headphones, Radio, Box, Grid3x3, Archive, Send, Users, Music,
} from 'lucide-react';
import { zipSync } from 'fflate';
import { Dollhouse } from './Dollhouse';
import { bakeTiles } from './tiles';
import { openLive, newCode, validCode, type LiveChannel, type LiveMsg } from './live';
import { PanoViewer, type Marker, type TileSource } from './viewer';
import type { Hotspot, HotspotKind, Project, Scene, Tour } from './types';
import { dict, detectLang, LANGS, type Lang } from './i18n';
import { loadProject, prune, saveProject, validProject } from './store';
import { makeDemo } from './demo';
import { dataUrlBytes, dataUrlToBlob, download, EXT, processImage, processPanorama, readAsDataURL, slug, uid, videoEmbed } from './util';

const KIND_ICON: Record<HotspotKind, typeof Info> = { scene: ArrowUpCircle, info: Info, image: ImageIcon, video: PlayCircle, link: ExternalLink, lead: Mail };
const KINDS: HotspotKind[] = ['scene', 'info', 'image', 'video', 'link', 'lead'];
export const DATA_ID = 'orbis-data';

type Hist = { p: Project; past: Tour[]; future: Tour[] };
type Tab = 'scene' | 'tour' | 'plan' | 'd3';
type Live = { role: 'guide' | 'viewer'; code: string; ch: LiveChannel; peers: number; following: boolean; chat: { name: string; text: string; role: string }[] };
const SPEECH_LANG: Record<Lang, string> = { uk: 'uk-UA', fr: 'fr-CH', en: 'en-GB' };

export default function App({ initial, playOnly, selfHtml }: { initial: Project | null; playOnly: boolean; selfHtml: string }) {
  const [hist, setHist] = useState<Hist | null>(initial ? { p: initial, past: [], future: [] } : null);
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('orbis:lang') as Lang) || detectLang());
  const t = useCallback((k: keyof typeof dict.uk, vars?: Record<string, string | number>) => {
    let s: string = (dict[lang] as any)[k] ?? dict.en[k] ?? k;
    if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, String(b));
    return s;
  }, [lang]);
  useEffect(() => { localStorage.setItem('orbis:lang', lang); document.documentElement.lang = lang; }, [lang]);

  // ---- завантаження: вбудований тур → IndexedDB → демо
  useEffect(() => {
    if (hist) return;
    (async () => { const saved = await loadProject(); const p = saved && validProject(saved) ? saved : await makeDemo(); setHist({ p, past: [], future: [] }); })();
  }, []);

  if (!hist) return <div className="boot"><Compass className="spin" size={34} /> Orbis Tour Studio</div>;
  return <Studio hist={hist} setHist={setHist} playOnly={playOnly} selfHtml={selfHtml} t={t} lang={lang} setLang={setLang} />;
}

type T = (k: keyof typeof dict.uk, vars?: Record<string, string | number>) => string;

function Studio({ hist, setHist, playOnly, selfHtml, t, lang, setLang }: {
  hist: Hist; setHist: React.Dispatch<React.SetStateAction<Hist | null>>; playOnly: boolean; selfHtml: string; t: T; lang: Lang; setLang: (l: Lang) => void;
}) {
  const { tour, assets } = hist.p;
  const [mode, setMode] = useState<'edit' | 'play'>(playOnly || /[?&]live=|#live-/.test(location.href) ? 'play' : 'edit');
  const play = mode === 'play';
  const [currentId, setCurrentId] = useState<string>(() => {
    const m = location.hash.match(/scene=([\w-]+)/); const id = m?.[1];
    return id && tour.scenes.some((s) => s.id === id) ? id : tour.start || tour.scenes[0]?.id;
  });
  const scene = tour.scenes.find((s) => s.id === currentId) ?? tour.scenes[0];
  const [selected, setSelected] = useState<string | null>(null);
  const [placing, setPlacing] = useState<HotspotKind | null>(null);
  const [tab, setTab] = useState<Tab>('scene');
  const [modal, setModal] = useState<Hotspot | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [autoTour, setAutoTour] = useState(false);
  const [gyro, setGyro] = useState(false);
  const [vr, setVr] = useState(false);
  const [fs, setFs] = useState(false);
  const [strip, setStrip] = useState(true);
  const [mapOpen, setMapOpen] = useState(() => window.innerWidth > 700);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [audioOn, setAudioOn] = useState(false);
  const [dollhouse, setDollhouse] = useState(false);
  const liveServerUrl = tour.liveServer || urlLiveServer() || defaultLiveServer();
  const [live, setLive] = useState<Live | null>(null);
  const [livePanel, setLivePanel] = useState(false);
  const liveRef = useRef<Live | null>(null); liveRef.current = live;
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const musicEl = useRef<HTMLAudioElement | null>(null);

  const layerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<PanoViewer | null>(null);
  const markerEls = useRef<Record<string, HTMLElement | null>>({});
  const radarRefs = useRef<Set<HTMLElement>>(new Set());
  const firstShow = useRef(true);
  const pendingView = useRef<{ yaw: number; pitch: number; fov: number } | null>(null);
  const handlers = useRef<{ click: (y: number, p: number) => void; vr: (id: string) => void; sceneId: () => string | undefined }>({ click: () => {}, vr: () => {}, sceneId: () => undefined });

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast((x) => (x === m ? null : x)), 2600); };

  // ---- історія змін
  const update = useCallback((fn: (t: Tour) => Tour, opts?: { assets?: Record<string, string>; transient?: boolean }) => {
    setHist((h) => {
      if (!h) return h;
      const nt = fn(h.p.tour);
      return { p: { ...h.p, tour: nt, assets: opts?.assets ? { ...h.p.assets, ...opts.assets } : h.p.assets }, past: opts?.transient ? h.past : [...h.past.slice(-80), h.p.tour], future: [] };
    });
    setSaved(false);
  }, [setHist]);
  const undo = () => setHist((h) => h && h.past.length ? { p: { ...h.p, tour: h.past[h.past.length - 1] }, past: h.past.slice(0, -1), future: [h.p.tour, ...h.future] } : h);
  const redo = () => setHist((h) => h && h.future.length ? { p: { ...h.p, tour: h.future[0] }, past: [...h.past, h.p.tour], future: h.future.slice(1) } : h);
  const updScene = (id: string, fn: (s: Scene) => Scene, opts?: { assets?: Record<string, string>; transient?: boolean }) =>
    update((tt) => ({ ...tt, scenes: tt.scenes.map((s) => (s.id === id ? fn(s) : s)) }), opts);
  const updHotspot = (hid: string, patch: Partial<Hotspot>, transient = false) =>
    updScene(scene.id, (s) => ({ ...s, hotspots: s.hotspots.map((h) => (h.id === hid ? { ...h, ...patch } : h)) }), { transient });

  // ---- автозбереження (не для експортованого плеєра)
  useEffect(() => {
    if (playOnly) return;
    const id = setTimeout(async () => { if (await saveProject(prune(hist.p))) setSaved(true); }, 800);
    return () => clearTimeout(id);
  }, [hist.p, playOnly]);

  // ---- рушій (layout-effect: має існувати до розстановки маркерів)
  useLayoutEffect(() => {
    const v = new PanoViewer(layerRef.current!);
    viewerRef.current = v;
    v.onClick = (y, p) => handlers.current.click(y, p);
    v.onVRSelect = (id) => handlers.current.vr(id);
    v.onUserInput = () => { const l = liveRef.current; if (l?.role === 'viewer' && l.following) setLive({ ...l, following: false }); };
    v.onFrame = (yaw) => radarRefs.current.forEach((el) => { el.style.transform = `rotate(${yaw + Number(el.dataset.north || 0)}deg)`; });
    PanoViewer.vrSupported().then(setVr);
    return () => v.dispose();
  }, []);

  useEffect(() => { const v = viewerRef.current; if (v) { v.idleRotate = play && tour.idleRotate ? tour.rotateSpeed : 0; v.autoRotate = autoTour ? Math.max(tour.rotateSpeed, 3) : 0; } }, [tour.idleRotate, tour.rotateSpeed, autoTour, play]);

  useEffect(() => {
    const v = viewerRef.current; if (!v || !scene) return;
    const view = pendingView.current ?? scene.initial; pendingView.current = null;
    const src: string | TileSource = scene.tiles ? { meta: scene.tiles, get: (k) => assets[k] } : assets[scene.image];
    v.show(src, view, !firstShow.current); firstShow.current = false;
    playNarration(scene);
    if (play) { history.replaceState(null, '', `#scene=${scene.id}`); track('scene_view', { scene: scene.name }); }
  }, [scene?.id, scene?.image, scene?.tiles?.prefix]);

  useLayoutEffect(() => {
    const v = viewerRef.current; if (!v || !scene) return;
    const ms: Marker[] = [];
    for (const h of scene.hotspots) { const el = markerEls.current[h.id]; if (el) ms.push({ id: h.id, kind: h.kind, el, yaw: h.yaw, pitch: h.pitch }); }
    v.setMarkers(ms);
  }, [scene?.hotspots, scene?.id, mode]);

  // ---- автотур
  useEffect(() => {
    if (!autoTour || tour.scenes.length < 2) return;
    const id = setInterval(() => {
      setCurrentId((cur) => { const i = tour.scenes.findIndex((s) => s.id === cur); return tour.scenes[(i + 1) % tour.scenes.length].id; });
    }, Math.max(4, tour.autoSeconds) * 1000);
    return () => clearInterval(id);
  }, [autoTour, tour.autoSeconds, tour.scenes.length]);

  // ---- аналітика (опційно, той самий вебхук)
  const track = (type: string, data: Record<string, unknown>) => {
    if (!tour.trackEvents || !tour.webhook) return;
    fetch(tour.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, tour: tour.title, ts: new Date().toISOString(), ...data }), keepalive: true }).catch(() => {});
  };

  const goScene = async (id: string, from?: Hotspot) => {
    const v = viewerRef.current; if (!v || id === scene.id) return;
    if (from) await v.animateTo({ yaw: from.yaw, pitch: from.pitch, fov: Math.max(30, v.fov - 28) }, 420);
    setSelected(null); setCurrentId(id);
  };

  const activate = (h: Hotspot) => {
    if (!play) { setSelected(h.id); return; }
    track('hotspot_click', { scene: scene.name, hotspot: h.title, kind: h.kind });
    if (h.kind === 'scene') { if (h.target) goScene(h.target, h); }
    else if (h.kind === 'link') { if (h.url) window.open(h.url, '_blank', 'noopener'); }
    else setModal(h);
  };

  handlers.current.click = (yaw, pitch) => {
    if (play || !placing) { setSelected(null); return; }
    const other = tour.scenes.find((s) => s.id !== scene.id);
    const h: Hotspot = { id: uid('h'), kind: placing, yaw: +yaw.toFixed(2), pitch: +pitch.toFixed(2), title: placing === 'scene' ? other?.name ?? t('newHotspot') : t(`kind_${placing}` as any), text: '', target: placing === 'scene' ? other?.id : undefined };
    updScene(scene.id, (s) => ({ ...s, hotspots: [...s.hotspots, h] }));
    setSelected(h.id); setPlacing(null); setTab('scene');
  };
  handlers.current.vr = (id) => { const h = scene.hotspots.find((x) => x.id === id); if (h?.kind === 'scene' && h.target) goScene(h.target); };

  // ---- перетягування хотспота в редакторі
  const drag = useRef<{ id: string; moved: boolean } | null>(null);
  const onMarkerDown = (e: React.PointerEvent, h: Hotspot) => {
    e.stopPropagation();
    if (play) return;
    setSelected(h.id);
    drag.current = { id: h.id, moved: false };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMarkerMove = (e: React.PointerEvent) => {
    const d = drag.current, v = viewerRef.current; if (!d || !v) return;
    const [yaw, pitch] = v.screenToYawPitch(e.clientX, e.clientY);
    updHotspot(d.id, { yaw: +yaw.toFixed(2), pitch: +pitch.toFixed(2) }, d.moved);
    d.moved = true;
  };
  const onMarkerUp = () => { drag.current = null; };

  // ---- клавіатура
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.key === 'Escape') { setPlacing(null); setModal(null); setSelected(null); }
      if (play) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); delHotspot(selected); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  useEffect(() => { const f = () => setFs(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : rootRef.current?.requestFullscreen?.())?.catch?.(() => flash(t('fsBlocked')));

  // ---- сцени
  const addFiles = async (files: FileList | File[]) => {
    const list = [...files].filter((f) => f.type.startsWith('image/')); if (!list.length) return;
    const v = viewerRef.current!; const newAssets: Record<string, string> = {}; const added: Scene[] = []; let warned = false;
    for (let i = 0; i < list.length; i++) {
      setBusy(t('processing', { n: i + 1, total: list.length }));
      try {
        const probe = await createImageBitmap(list[i]); const big = probe.width > 4096; probe.close();
        const { image, thumb, warn } = await processPanorama(list[i], big ? 4096 : v.maxTexture); warned ||= warn;
        const ia = uid('a'), ta = uid('t'); newAssets[ia] = image; newAssets[ta] = thumb;
        let tiles;
        if (big) { // 6K+ → multires-тайли: швидкий старт і повна деталізація навіть на телефонах
          const r = await bakeTiles(list[i], uid('tl'), (d, n) => setBusy(t('tiling', { n: i + 1, total: list.length, p: Math.round((d / n) * 100) })));
          Object.assign(newAssets, r.tiles); tiles = r.meta;
        }
        added.push({ id: uid('s'), name: list[i].name.replace(/\.[^.]+$/, ''), image: ia, thumb: ta, initial: { yaw: 0, pitch: 0, fov: 80 }, hotspots: [], north: 0, tiles });
      } catch { flash(t('badImage', { name: list[i].name })); }
    }
    setBusy(null);
    if (!added.length) return;
    update((tt) => ({ ...tt, scenes: [...tt.scenes, ...added], start: tt.start || added[0].id }), { assets: newAssets });
    setCurrentId(added[0].id);
    flash(warned ? t('ratioWarn') : t('added', { n: added.length }));
  };
  const delScene = (id: string) => {
    update((tt) => {
      const scenes = tt.scenes.filter((s) => s.id !== id).map((s) => ({ ...s, hotspots: s.hotspots.filter((h) => !(h.kind === 'scene' && h.target === id)) }));
      return { ...tt, scenes, start: tt.start === id ? scenes[0]?.id ?? '' : tt.start };
    });
    if (id === currentId) { const rest = tour.scenes.filter((s) => s.id !== id); if (rest[0]) setCurrentId(rest[0].id); }
    flash(t('deletedUndo'));
  };
  const moveScene = (id: string, d: -1 | 1) => update((tt) => {
    const a = [...tt.scenes]; const i = a.findIndex((s) => s.id === id); const j = i + d; if (j < 0 || j >= a.length) return tt;
    [a[i], a[j]] = [a[j], a[i]]; return { ...tt, scenes: a };
  });
  const delHotspot = (id: string) => { updScene(scene.id, (s) => ({ ...s, hotspots: s.hotspots.filter((h) => h.id !== id) })); setSelected(null); };
  const setStartView = () => {
    const v = viewerRef.current!; const view = v.getView();
    const th = v.snapshot(320); const ta = uid('t');
    updScene(scene.id, (s) => ({ ...s, initial: view, thumb: ta }), { assets: { [ta]: th } });
    flash(t('startViewSet'));
  };

  const tileScene = async () => {
    try {
      const r = await bakeTiles(dataUrlToBlob(assets[scene.image]), uid('tl'), (d, n) => setBusy(t('tiling', { n: 1, total: 1, p: Math.round((d / n) * 100) })));
      updScene(scene.id, (s) => ({ ...s, tiles: r.meta }), { assets: r.tiles }); flash(t('tiled', { n: Object.keys(r.tiles).length }));
    } catch { flash(t('tileFail')); }
    setBusy(null);
  };

  // ---- аудіогід
  const stopNarration = () => { audioEl.current?.pause(); try { speechSynthesis.cancel(); } catch { /* немає */ } };
  const playNarration = (s: Scene | undefined) => {
    stopNarration();
    if (!audioOnRef.current || !s) return;
    const duck = (on: boolean) => { if (musicEl.current) musicEl.current.volume = on ? 0.08 : 0.25; };
    if (s.audio && assets[s.audio]) {
      const a = audioEl.current ?? (audioEl.current = new Audio()); a.src = assets[s.audio]; a.onended = () => duck(false);
      duck(true); a.play().catch(() => duck(false));
    } else if (s.narration && 'speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(s.narration); u.lang = SPEECH_LANG[lang]; u.rate = 0.98;
      const voice = speechSynthesis.getVoices().find((vv) => vv.lang.toLowerCase().startsWith(u.lang.slice(0, 2)));
      if (voice) u.voice = voice;
      u.onend = () => duck(false); duck(true); speechSynthesis.speak(u);
    }
  };
  const audioOnRef = useRef(false); audioOnRef.current = audioOn;
  const toggleAudio = () => {
    const on = !audioOn; audioOnRef.current = on; setAudioOn(on);
    if (on) {
      if (tour.music && assets[tour.music]) { const m = musicEl.current ?? (musicEl.current = new Audio()); m.src = assets[tour.music]; m.loop = true; m.volume = 0.25; m.play().catch(() => {}); }
      playNarration(scene);
    } else { stopNarration(); musicEl.current?.pause(); }
  };
  useEffect(() => () => { stopNarration(); musicEl.current?.pause(); }, []);
  const hasAudio = !!tour.music || tour.scenes.some((s) => s.audio || s.narration);

  // ---- live-тур з гідом
  const startLive = async (role: 'guide' | 'viewer', code: string) => {
    if (!validCode(code)) { flash(t('liveBadCode')); return; }
    live?.ch.close();
    try {
      const ch = await openLive(code, {
        server: liveServerUrl || undefined,
        onPeers: (n) => setLive((l) => (l ? { ...l, peers: n } : l)),
        onMsg: (m) => onLiveMsg(m),
        onState: (ok) => !ok && flash(t('liveLost')),
      });
      const l: Live = { role, code, ch, peers: 1, following: role === 'viewer', chat: [] };
      setLive(l); liveRef.current = l;
      ch.send({ t: 'hello', role });
      if (role === 'guide') setLivePanel(true);
    } catch { flash(t('liveFail')); }
  };
  const stopLive = () => { live?.ch.send({ t: 'bye' }); live?.ch.close(); setLive(null); setLivePanel(false); };
  const lastSeq = useRef(0);
  const onLiveMsg = (m: LiveMsg) => {
    const l = liveRef.current; if (!l) return;
    if (m.t === 'chat') { setLive((x) => (x ? { ...x, chat: [...x.chat.slice(-40), m] } : x)); return; }
    if (m.t === 'hello' && l.role === 'guide') { lastSent.current = ''; return; } // новенький → одразу шлемо стан
    if (m.t !== 'state' || l.role !== 'viewer' || !l.following) return;
    if (m.seq && m.seq < lastSeq.current) return; lastSeq.current = m.seq;
    const v = viewerRef.current; if (!v) return;
    const cur = handlers.current.sceneId();
    if (m.scene !== cur && tourRef.current.scenes.some((s) => s.id === m.scene)) { pendingView.current = { yaw: m.yaw, pitch: m.pitch, fov: m.fov }; setCurrentId(m.scene); }
    else v.animateTo({ yaw: m.yaw, pitch: m.pitch, fov: m.fov }, 260);
    const sc = tourRef.current.scenes.find((s) => s.id === m.scene);
    setModal(m.modal ? sc?.hotspots.find((h) => h.id === m.modal) ?? null : null);
  };
  const tourRef = useRef(tour); tourRef.current = tour;
  handlers.current.sceneId = () => scene?.id;
  const lastSent = useRef(''); const seq = useRef(0);
  useEffect(() => {
    if (live?.role !== 'guide') return;
    const id = setInterval(() => {
      const v = viewerRef.current; if (!v || !scene) return;
      const view = v.getView();
      const payload = { scene: scene.id, yaw: +view.yaw.toFixed(1), pitch: +view.pitch.toFixed(1), fov: +view.fov.toFixed(0), modal: modal?.id ?? null };
      const key = JSON.stringify(payload);
      if (key === lastSent.current && seq.current % 10 !== 0) { seq.current++; return; }
      lastSent.current = key; live.ch.send({ t: 'state', ...payload, guide: t('guide'), seq: ++seq.current });
    }, 200);
    return () => clearInterval(id);
  }, [live, scene?.id, modal]);
  const sendChat = (text: string) => {
    if (!live || !text.trim()) return;
    const m = { t: 'chat' as const, name: live.role === 'guide' ? t('guide') : t('visitor'), text: text.trim().slice(0, 500), role: live.role };
    live.ch.send(m); setLive({ ...live, chat: [...live.chat.slice(-40), m] });
  };
  useEffect(() => { // ?live=код або #live-код → приєднуємось як глядач
    const q = new URLSearchParams(location.search).get('live') || location.hash.match(/live-([a-z0-9-]{4,40})/)?.[1];
    if (q && play) startLive('viewer', q);
    return () => liveRef.current?.ch.close();
  }, []);
  const liveLink = live ? `${location.href.split(/[?#]/)[0]}?live=${live.code}${liveServerUrl && liveServerUrl !== defaultLiveServer() ? '&srv=' + encodeURIComponent(liveServerUrl) : ''}` : '';

  // ---- експорт / імпорт
  const exportHtml = () => {
    const p = prune(hist.p);
    const json = JSON.stringify(p).replace(/</g, '\\u003c');
    const tag = `<script type="application/json" id="${DATA_ID}">${json}<` + `/script>`;
    const i = selfHtml.lastIndexOf('</body>');
    const html = i >= 0 ? selfHtml.slice(0, i) + tag + selfHtml.slice(i) : selfHtml + tag;
    download(`${slug(tour.title)}.html`, html, 'text/html').then((ok) => flash(ok ? t('exported', { mb: (html.length / 1048576).toFixed(1) }) : t('dlFail')));
  };
  const exportZip = () => {
    const p = prune(hist.p); const files: Record<string, Uint8Array> = {}; const map: Record<string, string> = {};
    for (const [k, u] of Object.entries(p.assets)) {
      if (!u.startsWith('data:')) { map[k] = u; continue; }
      const { bytes, mime } = dataUrlBytes(u); const path = `assets/${k}.${EXT[mime] ?? 'bin'}`;
      files[path] = bytes; map[k] = path;
    }
    files['tour.json'] = new TextEncoder().encode(JSON.stringify({ ...p, assets: map }));
    const meta = `<meta name="orbis-tour" content="tour.json">`;
    const hi = selfHtml.lastIndexOf('</head>');
    files['index.html'] = new TextEncoder().encode(hi >= 0 ? selfHtml.slice(0, hi) + meta + selfHtml.slice(hi) : meta + selfHtml);
    files['README.txt'] = new TextEncoder().encode('Orbis Tour — static site. Upload this folder to Vercel / Netlify / any web hosting (index.html must be served over http(s), not opened as a file).\nVercel: npx vercel deploy --prod   ·   Netlify: drag the folder to app.netlify.com/drop\n');
    const zip = zipSync(files, { level: 0 });
    download(`${slug(tour.title)}-site.zip`, new Blob([zip], { type: 'application/zip' })).then((ok) => flash(ok ? t('zipped', { n: Object.keys(files).length, mb: (zip.length / 1048576).toFixed(1) }) : t('dlFail')));
  };
  const exportJson = () => download(`${slug(tour.title)}.orbis.json`, JSON.stringify(prune(hist.p)), 'application/json').then((ok) => !ok && flash(t('dlFail')));
  const importJson = async (f: File) => {
    try {
      const raw = await f.text();
      let p: any;
      if (raw.trim().startsWith('{')) p = JSON.parse(raw);
      else { const m = raw.match(new RegExp(`id="${DATA_ID}">([\\s\\S]*?)<\\/script>`)); p = m ? JSON.parse(m[1]) : null; }
      if (!validProject(p)) throw 0;
      setHist({ p, past: [], future: [] }); firstShow.current = true; setCurrentId(p.tour.start || p.tour.scenes[0]?.id); flash(t('imported'));
    } catch { flash(t('importFail')); }
  };
  const resetDemo = async () => {
    const d = await makeDemo();
    setHist((h) => h && { p: { ...d, assets: { ...h.p.assets, ...d.assets } }, past: [...h.past, h.p.tour], future: [] });
    firstShow.current = true; setCurrentId(d.tour.start); flash(t('deletedUndo'));
  };
  const share = async () => {
    const url = location.href.split('#')[0] + `#scene=${scene.id}`;
    try { if (navigator.share) await navigator.share({ title: tour.title, url }); else { await navigator.clipboard.writeText(url); flash(t('linkCopied')); } } catch { /* скасовано */ }
  };

  // drag&drop панорам на вікно
  useEffect(() => {
    if (play) return;
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => { e.preventDefault(); if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files); };
    window.addEventListener('dragover', over); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  });

  const sel = scene?.hotspots.find((h) => h.id === selected) ?? null;
  const brandStyle = { '--brand': tour.brand } as React.CSSProperties;

  // ---------------------------------------------------------------- UI
  return (
    <div className={`app ${play ? 'is-play' : 'is-edit'}`} style={brandStyle} ref={rootRef}>
      {!play && (
        <header className="topbar">
          <div className="logo"><Compass size={20} /> <b>Orbis</b> Tour Studio <span className="pro">PRO</span></div>
          <input className="title-input" value={tour.title} onChange={(e) => update((tt) => ({ ...tt, title: e.target.value }), { transient: true })} aria-label={t('tourTitle')} />
          <span className={`save ${saved ? 'ok' : ''}`}>{saved ? <><Check size={14} /> {t('saved')}</> : t('saving')}</span>
          <div className="grow" />
          <button className="ib" onClick={undo} disabled={!hist.past.length} title={t('undo')}><Undo2 size={17} /></button>
          <button className="ib" onClick={redo} disabled={!hist.future.length} title={t('redo')}><Redo2 size={17} /></button>
          <LangSwitch lang={lang} setLang={setLang} />
          <label className="btn ghost" title={t('importHint')}><Upload size={16} /> {t('import')}<input type="file" accept=".json,.html,application/json,text/html" hidden onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} /></label>
          <button className="btn ghost" onClick={exportJson}><FileJson size={16} /> JSON</button>
          <button className="btn" onClick={exportHtml} disabled={!tour.scenes.length}><Download size={16} /> {t('exportHtml')}</button>
          <button className="btn" onClick={exportZip} disabled={!tour.scenes.length} title={t('zipHint')}><Archive size={16} /> ZIP</button>
          <button className="btn primary" onClick={() => { setMode('play'); setSelected(null); setPlacing(null); }}><Eye size={16} /> {t('preview')}</button>
        </header>
      )}

      <div className="body">
        {!play && (
          <aside className="scenes">
            <div className="panel-h"><Layers size={15} /> {t('scenes')} <span className="muted">{tour.scenes.length}</span></div>
            <div className="scene-list">
              {tour.scenes.map((s, i) => (
                <div key={s.id} className={`scene-item ${s.id === scene?.id ? 'active' : ''}`} onClick={() => setCurrentId(s.id)}>
                  <img src={assets[s.thumb]} alt="" />
                  <div className="si-meta">
                    <div className="si-name">{tour.start === s.id && <Star size={12} className="star" />}{s.name}</div>
                    <div className="muted small">{t('nHotspots', { n: s.hotspots.length })}</div>
                  </div>
                  <div className="si-actions" onClick={(e) => e.stopPropagation()}>
                    <button className="ib xs" onClick={() => moveScene(s.id, -1)} disabled={i === 0}><ChevronUp size={14} /></button>
                    <button className="ib xs" onClick={() => moveScene(s.id, 1)} disabled={i === tour.scenes.length - 1}><ChevronDown size={14} /></button>
                    <button className="ib xs" title={t('makeStart')} onClick={() => update((tt) => ({ ...tt, start: s.id }))}><Star size={13} /></button>
                    <button className="ib xs danger" title={t('delete')} onClick={() => delScene(s.id)}><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
            <label className="drop">
              <Plus size={18} /> {t('addPanos')}
              <span className="muted small">{t('dropHint')}</span>
              <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
            </label>
            <button className="btn ghost wide small" onClick={resetDemo}><RefreshCcw size={14} /> {t('loadDemo')}</button>
          </aside>
        )}

        <main className="stage">
          <div className={`pano-layer ${placing ? 'placing' : ''}`} ref={layerRef}>
            <div className="markers" onPointerMove={onMarkerMove} onPointerUp={onMarkerUp}>
              {scene?.hotspots.map((h) => {
                const Ico = KIND_ICON[h.kind];
                return (
                  <button key={h.id} ref={(el) => { markerEls.current[h.id] = el; }}
                    className={`hs hs-${h.kind} ${selected === h.id ? 'sel' : ''}`}
                    style={h.color ? ({ '--hs': h.color } as React.CSSProperties) : undefined}
                    onPointerDown={(e) => onMarkerDown(e, h)}
                    onClick={(e) => { e.stopPropagation(); if (!drag.current?.moved) activate(h); }}
                    onDoubleClick={() => !play && h.kind === 'scene' && h.target && goScene(h.target, h)}
                    aria-label={h.title}>
                    <span className="hs-dot"><Ico size={20} /></span>
                    {h.title && <span className="hs-label">{h.title}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {!tour.scenes.length && <div className="empty"><Plus size={28} /> {t('emptyTour')}</div>}

          {/* редакторський тулбар */}
          {!play && scene && (
            <div className="toolbar">
              <span className="tb-label"><MousePointer2 size={14} /> {t('addHotspot')}</span>
              {KINDS.map((k) => { const Ico = KIND_ICON[k]; return (
                <button key={k} className={`tb ${placing === k ? 'on' : ''}`} onClick={() => setPlacing(placing === k ? null : k)} title={t(`kind_${k}` as any)}><Ico size={17} /><span>{t(`kind_${k}` as any)}</span></button>
              ); })}
              <span className="sep" />
              <button className="tb" onClick={setStartView} title={t('setStartView')}><Camera size={17} /><span>{t('startView')}</span></button>
            </div>
          )}
          {placing && <div className="hint">{t('placeHint', { kind: t(`kind_${placing}` as any) })}</div>}

          {/* плеєр: бренд + кнопки */}
          <div className="brand">
            {tour.logo && <img src={assets[tour.logo]} alt="" />}
            <div><div className="b-title">{tour.title}</div><div className="b-scene">{scene?.name}</div></div>
          </div>
          <div className="controls">
            {play && !playOnly && <button className="cb wide" onClick={() => { setMode('edit'); setAutoTour(false); }}><Pencil size={16} /> {t('backToEditor')}</button>}
            {tour.scenes.length > 1 && <button className={`cb ${autoTour ? 'on' : ''}`} onClick={() => setAutoTour(!autoTour)} title={t('autoTour')}>{autoTour ? <Pause size={18} /> : <Play size={18} />}</button>}
            {play && <LangSwitch lang={lang} setLang={setLang} compact />}
            {hasAudio && <button className={`cb ${audioOn ? 'on' : ''}`} title={t('audioGuide')} onClick={toggleAudio}><Headphones size={18} /></button>}
            {play && (tour.model || tour.floorplan) && <button className={`cb ${dollhouse ? 'on' : ''}`} title="Dollhouse 3D" onClick={() => setDollhouse(!dollhouse)}><Box size={18} /></button>}
            {play && <button className={`cb ${live ? 'on' : ''}`} title={t('live')} onClick={() => setLivePanel(!livePanel)}><Radio size={18} />{live && <span className="peers">{live.peers}</span>}</button>}
            {'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches && <button className={`cb ${gyro ? 'on' : ''}`} title={t('gyro')} onClick={async () => setGyro(!!(await viewerRef.current!.enableGyro(!gyro)))}><Smartphone size={18} /></button>}
            {vr && <button className="cb" title="VR" onClick={() => viewerRef.current!.enterVR().catch(() => flash(t('vrFail')))}><Glasses size={18} /></button>}
            {play && <button className="cb" title={t('share')} onClick={share}><Share2 size={18} /></button>}
            {play && tour.floorplan && <button className={`cb ${mapOpen ? 'on' : ''}`} title={t('floorplan')} onClick={() => setMapOpen(!mapOpen)}><MapIcon size={18} /></button>}
            <button className="cb" title={t('fullscreen')} onClick={toggleFs}>{fs ? <Minimize size={18} /> : <Maximize size={18} />}</button>
          </div>

          {play && tour.scenes.length > 1 && (
            <div className={`strip ${strip ? '' : 'collapsed'}`}>
              <button className="strip-toggle" onClick={() => setStrip(!strip)}>{strip ? <ChevronDown size={16} /> : <ChevronUp size={16} />}</button>
              {strip && tour.scenes.map((s) => (
                <button key={s.id} className={`thumb ${s.id === scene?.id ? 'active' : ''}`} onClick={() => goScene(s.id)}>
                  <img src={assets[s.thumb]} alt="" /><span>{s.name}</span>
                </button>
              ))}
            </div>
          )}
          {play && tour.floorplan && mapOpen && (
            <div className="minimap">
              <FloorPlan src={assets[tour.floorplan]} tour={tour} current={scene?.id} onPick={(id) => goScene(id)} radarRefs={radarRefs} />
            </div>
          )}

          {play && dollhouse && (
            <div className="dh-overlay">
              <Dollhouse tour={tour} assets={assets} current={scene?.id} onClose={() => setDollhouse(false)}
                onPick={(id) => { setDollhouse(false); if (id !== scene?.id) setCurrentId(id); }}
                labels={{ loading: t('dhLoading'), err: t('dhNone'), hint: '', close: t('close') }} />
            </div>
          )}
          {live?.role === 'viewer' && (
            <div className="live-badge"><span className="dot" /> {t('liveWith')} · {live.peers} <Users size={13} />
              {!live.following && <button className="btn small primary" onClick={() => { lastSeq.current = 0; setLive({ ...live, following: true }); }}>{t('followGuide')}</button>}
            </div>
          )}
          {play && livePanel && <LivePanel live={live} t={t} link={liveLink} server={liveServerUrl}
            onStart={() => startLive('guide', newCode())} onJoin={(c) => startLive('viewer', c.trim().toLowerCase())}
            onStop={stopLive} onChat={sendChat} onClose={() => setLivePanel(false)} copy={(s) => navigator.clipboard?.writeText(s).then(() => flash(t('linkCopied')), () => {})} />}
          {busy && <div className="busy"><RotateCw className="spin" size={18} /> {busy}</div>}
          {toast && <div className="toast">{toast}</div>}
          {modal && <HotspotModal h={modal} assets={assets} tour={tour} scene={scene} t={t} onClose={() => setModal(null)} />}
        </main>

        {!play && scene && (
          <aside className="inspector">
            {sel ? (
              <HotspotInspector key={sel.id} h={sel} tour={tour} scene={scene} assets={assets} t={t}
                onChange={(patch, assetsPatch) => assetsPatch ? updScene(scene.id, (s) => ({ ...s, hotspots: s.hotspots.map((h) => (h.id === sel.id ? { ...h, ...patch } : h)) }), { assets: assetsPatch }) : updHotspot(sel.id, patch)}
                onDelete={() => delHotspot(sel.id)} onClose={() => setSelected(null)}
                onLook={() => viewerRef.current?.animateTo({ yaw: sel.yaw, pitch: sel.pitch, fov: viewerRef.current.fov })} />
            ) : (
              <>
                <div className="tabs">
                  <button className={tab === 'scene' ? 'on' : ''} onClick={() => setTab('scene')}><Layers size={14} /> {t('scene')}</button>
                  <button className={tab === 'plan' ? 'on' : ''} onClick={() => setTab('plan')}><MapIcon size={14} /> {t('floorplan')}</button>
                  <button className={tab === 'd3' ? 'on' : ''} onClick={() => setTab('d3')}><Box size={14} /> 3D</button>
                  <button className={tab === 'tour' ? 'on' : ''} onClick={() => setTab('tour')}><Settings size={14} /> {t('tour')}</button>
                </div>
                {tab === 'scene' && (
                  <div className="form">
                    <Field label={t('sceneName')}><input value={scene.name} onChange={(e) => updScene(scene.id, (s) => ({ ...s, name: e.target.value }), { transient: true })} /></Field>
                    <Field label={t('startView')}>
                      <div className="row"><code>{scene.initial.yaw.toFixed(0)}° / {scene.initial.pitch.toFixed(0)}° · FOV {scene.initial.fov.toFixed(0)}</code>
                        <button className="btn small" onClick={setStartView}><Camera size={14} /> {t('setFromCamera')}</button></div>
                    </Field>
                    <Field label={t('north', { v: scene.north })}><input type="range" min={-180} max={180} value={scene.north} onChange={(e) => updScene(scene.id, (s) => ({ ...s, north: +e.target.value }), { transient: true })} /></Field>
                    <div className="panel-h small">{t('quality')}</div>
                    {scene.tiles
                      ? <div className="row"><span className="small"><Grid3x3 size={13} /> {t('tilesOn', { f: scene.tiles.levels[scene.tiles.levels.length - 1], l: scene.tiles.levels.length })}</span>
                          <button className="btn small ghost" onClick={() => updScene(scene.id, (s) => ({ ...s, tiles: undefined }))}>{t('tilesOff')}</button></div>
                      : <button className="btn small" onClick={tileScene} disabled={!!busy}><Grid3x3 size={14} /> {t('makeTiles')}</button>}
                    <p className="muted small">{t('tilesHint')}</p>
                    <div className="panel-h small">{t('audioGuide')}</div>
                    <Field label={t('narration')}><textarea rows={3} value={scene.narration ?? ''} placeholder={t('narrationPh')} onChange={(e) => updScene(scene.id, (s) => ({ ...s, narration: e.target.value }), { transient: true })} /></Field>
                    <div className="row">
                      <label className="btn small"><Upload size={14} /> {scene.audio ? t('replaceAudio') : t('uploadAudio')}<input type="file" accept="audio/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 15e6) { flash(t('tooBig')); return; } const id = uid('au'); updScene(scene.id, (s) => ({ ...s, audio: id }), { assets: { [id]: await readAsDataURL(f) } }); }} /></label>
                      {scene.audio && <button className="btn small ghost danger" onClick={() => updScene(scene.id, (s) => ({ ...s, audio: undefined }))}><Trash2 size={13} /></button>}
                      {(scene.audio || scene.narration) && <button className="btn small ghost" onClick={() => { audioOnRef.current = true; playNarration(scene); audioOnRef.current = audioOn; }}><Headphones size={14} /> {t('test')}</button>}
                    </div>
                    <div className="panel-h small">{t('hotspots')}</div>
                    {scene.hotspots.length === 0 && <p className="muted small">{t('noHotspots')}</p>}
                    {scene.hotspots.map((h) => { const Ico = KIND_ICON[h.kind]; return (
                      <button key={h.id} className="hs-row" onClick={() => { setSelected(h.id); viewerRef.current?.animateTo({ yaw: h.yaw, pitch: h.pitch, fov: viewerRef.current.fov }); }}>
                        <Ico size={15} /> <span>{h.title || '—'}</span> <span className="muted small">{t(`kind_${h.kind}` as any)}</span>
                      </button>
                    ); })}
                  </div>
                )}
                {tab === 'plan' && (
                  <div className="form">
                    <p className="muted small">{t('planHint')}</p>
                    <label className="btn small"><Upload size={14} /> {tour.floorplan ? t('replacePlan') : t('uploadPlan')}
                      <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const id = uid('p'); const src = f.type === 'image/svg+xml' ? await readAsDataURL(f) : await processImage(f); update((tt) => ({ ...tt, floorplan: id }), { assets: { [id]: src } }); }} />
                    </label>
                    {tour.floorplan && <>
                      <FloorPlan src={assets[tour.floorplan]} tour={tour} current={scene.id} radarRefs={radarRefs} onPick={(id) => setCurrentId(id)}
                        onPlace={(x, y) => updScene(scene.id, (s) => ({ ...s, pin: { x, y } }))} />
                      <p className="small">{t('placingPinFor')} <b>{scene.name}</b></p>
                      <div className="row">
                        {scene.pin && <button className="btn small ghost" onClick={() => updScene(scene.id, (s) => ({ ...s, pin: undefined }))}>{t('removePin')}</button>}
                        <button className="btn small ghost danger" onClick={() => update((tt) => ({ ...tt, floorplan: undefined }))}><Trash2 size={13} /> {t('removePlan')}</button>
                      </div>
                    </>}
                  </div>
                )}
                {tab === 'd3' && (
                  <div className="form">
                    <p className="muted small">{t('dhHint')}</p>
                    <div className="row">
                      <label className="btn small"><Upload size={14} /> {tour.model ? t('replaceModel') : t('uploadModel')}<input type="file" accept=".glb,model/gltf-binary" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 60e6) { flash(t('tooBig')); return; } const id = uid('m'); const u = await readAsDataURL(f); update((tt) => ({ ...tt, model: id }), { assets: { [id]: u.replace(/^data:[^;]*;/, 'data:model/gltf-binary;') } }); }} /></label>
                      {tour.model && <button className="btn small ghost danger" onClick={() => update((tt) => ({ ...tt, model: undefined }))}><Trash2 size={13} /> {t('removeModel')}</button>}
                    </div>
                    {(tour.model || tour.floorplan) ? <>
                      <div className="dh-box"><Dollhouse tour={tour} assets={assets} current={scene.id} onPick={(id) => setCurrentId(id)}
                        placeFor={scene} onPlace={(pos) => updScene(scene.id, (s) => ({ ...s, pos3d: pos }))}
                        labels={{ loading: t('dhLoading'), err: t('dhNone'), hint: t('dhPlace'), close: t('close') }} /></div>
                      {scene.pos3d && <button className="btn small ghost" onClick={() => updScene(scene.id, (s) => ({ ...s, pos3d: undefined }))}>{t('removePin')}</button>}
                      {!tour.model && <p className="muted small">{t('dhFromPlan')}</p>}
                    </> : <p className="warn small">{t('dhNone')}</p>}
                  </div>
                )}
                {tab === 'tour' && (
                  <div className="form">
                    <Field label={t('brandColor')}><div className="row"><input type="color" value={tour.brand} onChange={(e) => update((tt) => ({ ...tt, brand: e.target.value }), { transient: true })} /><code>{tour.brand}</code></div></Field>
                    <Field label={t('logo')}>
                      <div className="row">
                        {tour.logo && <img className="logo-prev" src={assets[tour.logo]} alt="" />}
                        <label className="btn small"><Upload size={14} /> {t('upload')}<input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const id = uid('l'); update((tt) => ({ ...tt, logo: id }), { assets: { [id]: await processImage(f, 400) } }); }} /></label>
                        {tour.logo && <button className="ib xs danger" onClick={() => update((tt) => ({ ...tt, logo: undefined }))}><X size={14} /></button>}
                      </div>
                    </Field>
                    <Field label={t('autoSeconds', { v: tour.autoSeconds })}><input type="range" min={4} max={60} value={tour.autoSeconds} onChange={(e) => update((tt) => ({ ...tt, autoSeconds: +e.target.value }), { transient: true })} /></Field>
                    <Field label={t('rotateSpeed', { v: tour.rotateSpeed })}><input type="range" min={1} max={20} value={tour.rotateSpeed} onChange={(e) => update((tt) => ({ ...tt, rotateSpeed: +e.target.value }), { transient: true })} /></Field>
                    <label className="check"><input type="checkbox" checked={tour.idleRotate} onChange={(e) => update((tt) => ({ ...tt, idleRotate: e.target.checked }))} /> {t('idleRotate')}</label>
                    <Field label={t('music')}>
                      <div className="row">
                        <label className="btn small"><Music size={14} /> {tour.music ? t('replaceAudio') : t('uploadAudio')}<input type="file" accept="audio/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; if (f.size > 15e6) { flash(t('tooBig')); return; } const id = uid('mu'); update((tt) => ({ ...tt, music: id }), { assets: { [id]: await readAsDataURL(f) } }); }} /></label>
                        {tour.music && <button className="btn small ghost danger" onClick={() => update((tt) => ({ ...tt, music: undefined }))}><Trash2 size={13} /></button>}
                      </div>
                    </Field>
                    <div className="panel-h small">{t('live')}</div>
                    <Field label={t('liveServer')}><input placeholder="wss://orbis-live.<account>.workers.dev" value={tour.liveServer ?? ''} onChange={(e) => update((tt) => ({ ...tt, liveServer: e.target.value.trim() }), { transient: true })} /></Field>
                    <p className="muted small">{t('liveServerHint')}</p>
                    <div className="panel-h small">{t('leadsAnalytics')}</div>
                    <Field label={t('webhook')}><input placeholder="https://n8n.example.ch/webhook/tour-lead" value={tour.webhook} onChange={(e) => update((tt) => ({ ...tt, webhook: e.target.value.trim() }), { transient: true })} /></Field>
                    <label className="check"><input type="checkbox" checked={tour.trackEvents} onChange={(e) => update((tt) => ({ ...tt, trackEvents: e.target.checked }))} /> {t('trackEvents')}</label>
                    <p className="muted small">{t('webhookHint')}</p>
                    <div className="panel-h small">{t('stats')}</div>
                    <p className="small">{t('statsLine', { s: tour.scenes.length, h: tour.scenes.reduce((a, s) => a + s.hotspots.length, 0), mb: (JSON.stringify(prune(hist.p)).length / 1048576).toFixed(1) })}</p>
                  </div>
                )}
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

function LangSwitch({ lang, setLang, compact }: { lang: Lang; setLang: (l: Lang) => void; compact?: boolean }) {
  return (
    <div className={`langs ${compact ? 'compact' : ''}`}>
      {LANGS.map((l) => <button key={l} className={l === lang ? 'on' : ''} onClick={() => setLang(l)}>{l === 'uk' ? 'UA' : l.toUpperCase()}</button>)}
    </div>
  );
}

function FloorPlan({ src, tour, current, onPick, onPlace, radarRefs }: {
  src: string; tour: Tour; current?: string; onPick: (id: string) => void; onPlace?: (x: number, y: number) => void; radarRefs: React.MutableRefObject<Set<HTMLElement>>;
}) {
  const cur = tour.scenes.find((s) => s.id === current);
  return (
    <div className={`plan ${onPlace ? 'editable' : ''}`} onClick={(e) => {
      if (!onPlace || (e.target as HTMLElement).closest('.pin')) return;
      const r = e.currentTarget.getBoundingClientRect(); onPlace(+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4));
    }}>
      <img src={src} alt="" draggable={false} />
      {tour.scenes.filter((s) => s.pin).map((s) => (
        <button key={s.id} className={`pin ${s.id === current ? 'active' : ''}`} style={{ left: `${s.pin!.x * 100}%`, top: `${s.pin!.y * 100}%` }} title={s.name} onClick={(e) => { e.stopPropagation(); onPick(s.id); }}>
          {s.id === current && <span className="radar" data-north={cur?.north ?? 0} ref={(el) => { if (el) radarRefs.current.add(el); }} />}
          <span className="pin-dot" />
        </button>
      ))}
    </div>
  );
}

function HotspotInspector({ h, tour, scene, assets, t, onChange, onDelete, onClose, onLook }: {
  h: Hotspot; tour: Tour; scene: Scene; assets: Record<string, string>; t: T;
  onChange: (p: Partial<Hotspot>, a?: Record<string, string>) => void; onDelete: () => void; onClose: () => void; onLook: () => void;
}) {
  const Ico = KIND_ICON[h.kind];
  return (
    <div className="form">
      <div className="panel-h"><Ico size={15} /> {t(`kind_${h.kind}` as any)} <div className="grow" /><button className="ib xs" onClick={onClose}><X size={15} /></button></div>
      <Field label={t('type')}>
        <select value={h.kind} onChange={(e) => onChange({ kind: e.target.value as HotspotKind })}>{KINDS.map((k) => <option key={k} value={k}>{t(`kind_${k}` as any)}</option>)}</select>
      </Field>
      <Field label={t('label')}><input value={h.title} onChange={(e) => onChange({ title: e.target.value })} /></Field>
      {h.kind === 'scene' && (
        <Field label={t('targetScene')}>
          <select value={h.target ?? ''} onChange={(e) => onChange({ target: e.target.value, title: h.title || tour.scenes.find((s) => s.id === e.target.value)?.name || '' })}>
            <option value="">—</option>
            {tour.scenes.filter((s) => s.id !== scene.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      )}
      {(h.kind === 'info' || h.kind === 'image' || h.kind === 'video' || h.kind === 'lead') && (
        <Field label={t('text')}><textarea rows={4} value={h.text} onChange={(e) => onChange({ text: e.target.value })} /></Field>
      )}
      {(h.kind === 'video' || h.kind === 'link') && (
        <Field label={h.kind === 'video' ? t('videoUrl') : 'URL'}><input placeholder="https://" value={h.url ?? ''} onChange={(e) => onChange({ url: e.target.value.trim() })} /></Field>
      )}
      {h.kind === 'image' && (
        <Field label={t('image')}>
          <div className="row">
            {h.image && <img className="logo-prev" src={assets[h.image]} alt="" />}
            <label className="btn small"><Upload size={14} /> {t('upload')}<input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const id = uid('i'); onChange({ image: id }, { [id]: await processImage(f) }); }} /></label>
          </div>
        </Field>
      )}
      {h.kind === 'lead' && !tour.webhook && <p className="warn small">{t('leadNoWebhook')}</p>}
      <Field label={t('color')}>
        <div className="row"><input type="color" value={h.color ?? tour.brand} onChange={(e) => onChange({ color: e.target.value })} />{h.color && <button className="btn small ghost" onClick={() => onChange({ color: undefined })}>{t('brandDefault')}</button>}</div>
      </Field>
      <p className="muted small">{t('position')}: {h.yaw.toFixed(1)}° / {h.pitch.toFixed(1)}° — {t('dragHint')}</p>
      <div className="row">
        <button className="btn small ghost" onClick={onLook}><Eye size={14} /> {t('lookAt')}</button>
        <button className="btn small ghost danger" onClick={onDelete}><Trash2 size={14} /> {t('delete')}</button>
      </div>
    </div>
  );
}

function HotspotModal({ h, assets, tour, scene, t, onClose }: { h: Hotspot; assets: Record<string, string>; tour: Tour; scene: Scene; t: T; onClose: () => void }) {
  const vid = h.kind === 'video' && h.url ? videoEmbed(h.url) : null;
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className={`modal ${h.kind === 'video' || h.kind === 'image' ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <button className="ib close" onClick={onClose} aria-label={t('close')}><X size={18} /></button>
        <h3>{h.title}</h3>
        {h.kind === 'image' && h.image && <img className="m-img" src={assets[h.image]} alt={h.title} />}
        {vid && (vid.kind === 'iframe'
          ? <div className="m-video"><iframe src={vid.src} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen title={h.title} /></div>
          : <video className="m-img" src={vid.src} controls autoPlay playsInline />)}
        {h.text && <p className="m-text">{h.text}</p>}
        {h.kind === 'lead' && <LeadForm tour={tour} scene={scene} t={t} />}
      </div>
    </div>
  );
}

function LeadForm({ tour, scene, t }: { tour: Tour; scene: Scene; t: T }) {
  const [st, setSt] = useState<'idle' | 'sending' | 'ok' | 'err'>('idle');
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (!tour.webhook) { setSt('err'); return; }
    setSt('sending');
    try {
      const r = await fetch(tour.webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'lead', tour: tour.title, scene: scene.name, page: location.href, ts: new Date().toISOString(), ...data }) });
      setSt(r.ok ? 'ok' : 'err');
    } catch { setSt('err'); }
  };
  if (st === 'ok') return <p className="ok-msg"><Check size={16} /> {t('leadThanks')}</p>;
  return (
    <form className="lead" onSubmit={submit}>
      <input name="name" required placeholder={t('fName')} autoComplete="name" />
      <input name="email" type="email" required placeholder="Email" autoComplete="email" />
      <input name="phone" type="tel" placeholder={t('fPhone')} autoComplete="tel" />
      <textarea name="message" rows={3} placeholder={t('fMessage')} />
      <label className="check small"><input type="checkbox" name="consent" required value="yes" /> {t('consent')}</label>
      <button className="btn primary wide" disabled={st === 'sending'}>{st === 'sending' ? t('sending') : t('send')}</button>
      {st === 'err' && <p className="warn small">{tour.webhook ? t('leadErr') : t('leadNoWebhook')}</p>}
    </form>
  );
}


function LivePanel({ live, t, link, server, onStart, onJoin, onStop, onChat, onClose, copy }: {
  live: Live | null; t: T; link: string; server?: string; onStart: () => void; onJoin: (c: string) => void; onStop: () => void;
  onChat: (s: string) => void; onClose: () => void; copy: (s: string) => void;
}) {
  const [code, setCode] = useState(''); const [msg, setMsg] = useState('');
  const tr = live?.ch.transport;
  return (
    <div className="live-panel">
      <div className="panel-h"><Radio size={15} /> {t('live')} <div className="grow" /><button className="ib xs" onClick={onClose}><X size={15} /></button></div>
      {!live ? <>
        <p className="small muted">{t('liveIntro')}</p>
        <button className="btn primary wide" onClick={onStart}><Radio size={15} /> {t('liveStart')}</button>
        <div className="row"><input className="code-in" placeholder={t('liveCode')} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onJoin(code)} />
          <button className="btn" onClick={() => onJoin(code)}>{t('liveJoin')}</button></div>
        {!server && <p className="small muted">{t('liveLocalNote')}</p>}
      </> : <>
        <div className="row"><span className="live-code">{live.code}</span><span className="small muted">{live.role === 'guide' ? t('youGuide') : t('youViewer')} · {live.peers} <Users size={12} /> · {tr === 'ws' ? t('trWs') : tr === 'room' ? t('trRoom') : t('trLocal')}</span></div>
        {live.role === 'guide' && <button className="btn small wide" onClick={() => copy(link)}><Share2 size={14} /> {t('liveCopy')}</button>}
        <div className="chat">{live.chat.length === 0 && <p className="small muted">{t('chatEmpty')}</p>}
          {live.chat.map((c, i) => <div key={i} className={`msg ${c.role}`}><b>{c.name}:</b> {c.text}</div>)}</div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); onChat(msg); setMsg(''); }}>
          <input className="code-in" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={t('chatPh')} maxLength={500} />
          <button className="ib" aria-label={t('send')}><Send size={16} /></button>
        </form>
        <button className="btn small ghost danger wide" onClick={onStop}>{t('liveEnd')}</button>
      </>}
    </div>
  );
}

function validWs(u: string | null | undefined) { return !!u && /^wss:\/\/[a-z0-9.-]+(:\d+)?(\/[\w./-]*)?$/i.test(u) ? u : ''; }
function urlLiveServer() { try { return validWs(new URLSearchParams(location.search).get('srv')); } catch { return ''; } }
function defaultLiveServer() { return validWs(document.querySelector<HTMLMetaElement>('meta[name="orbis-live-server"]')?.content); }
