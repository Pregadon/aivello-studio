import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Clapperboard, Film, KeyRound, Loader2, Sparkles, Square, Wand2, Clock, Layers, Code2, FileDown, MonitorPlay, X } from 'lucide-react';
import type { ProjectInput, ProjectSettings, ProvidersState, ReferenceImage, Scene, SpendEntry, Storyboard } from './core/types';
import { STYLES } from './core/styles';
import { QUALITY } from './core/quality';
import { planTiming, rebuildPrompts, retime } from './core/storyboard';
import { mockStoryboard, sourceText } from './core/mock';
import { estimateScriptCost, estimateVideoCost, fmtUsd } from './core/cost';
import { buildUserPrompt, ensureModelAvailable, generateStoryboardLLM } from './providers/openrouter';
import { renderSceneLive, renderSceneMock } from './providers/video';
import { clearProviders, DEFAULT_PROVIDERS, loadProject, loadProviders, loadSpend, saveProject, saveProviders, saveSpend } from './lib/storage';
import { SourcePanel } from './components/SourcePanel';
import { ReferenceUpload } from './components/ReferenceUpload';
import { StylePicker, TimingQuality } from './components/StyleAndTiming';
import { SceneCard, Timeline } from './components/Scenes';
import { Animatic } from './components/Animatic';
import { ConfirmDialog, type ConfirmRequest } from './components/ConfirmDialog';
import { SettingsDrawer } from './components/SettingsDrawer';
import { ExportPanel, StyleInspector } from './components/Inspector';
import { Badge, Button, fmtTime } from './components/ui';

const SAMPLE_INPUT: ProjectInput = {
  mode: 'topic',
  topic: 'A tiny lighthouse robot who learns to guide lost ships home through the fog',
  text: '',
  url: '',
  urlText: '',
  urlTitle: '',
  language: 'English',
  audience: 'families, ages 6+',
};
const SAMPLE_SETTINGS: ProjectSettings = { styleId: 'pixar3d', qualityId: 'standard', totalSeconds: 30, sceneMin: 5, sceneMax: 5, aspect: '16:9' };

type Tab = 'board' | 'animatic' | 'style' | 'export';
interface Saved { input: ProjectInput; settings: ProjectSettings; sb: Storyboard | null; refImg: ReferenceImage | null }

const SESSION_START = Date.now();

export default function App() {
  const saved = useRef(loadProject<Saved>()).current;
  const [input, setInput] = useState<ProjectInput>(saved?.input ?? SAMPLE_INPUT);
  const [settings, setSettings] = useState<ProjectSettings>(saved?.settings ?? SAMPLE_SETTINGS);
  const [refImg, setRefImg] = useState<ReferenceImage | null>(saved?.refImg ?? null);
  const [sb, setSb] = useState<Storyboard | null>(() => saved?.sb ?? mockStoryboard(SAMPLE_INPUT, SAMPLE_SETTINGS, null));
  const [providers, setProviders] = useState<ProvidersState>(loadProviders);
  const [spend, setSpend] = useState<SpendEntry[]>(loadSpend);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('board');
  const [busy, setBusy] = useState<'' | 'script' | 'render'>('');
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const [sendImage, setSendImage] = useState(true);
  const abort = useRef<AbortController | null>(null);

  const style = STYLES[settings.styleId];
  const q = QUALITY[settings.qualityId];
  const or = providers.openrouter;
  const vp = providers.video;
  const scriptLive = !providers.forceDemo && !!(or.apiKey || or.proxyUrl);
  const videoLive = !providers.forceDemo && !!(vp.endpoint || vp.proxyUrl);
  const sessionSpent = spend.filter((s) => s.at >= SESSION_START).reduce((a, s) => a + s.usd, 0);
  const plan = useMemo(() => planTiming(settings.totalSeconds, settings.sceneMin, settings.sceneMax), [settings.totalSeconds, settings.sceneMin, settings.sceneMax]);

  // ---- persistence ----
  useEffect(() => saveProviders(providers), [providers]);
  useEffect(() => saveSpend(spend), [spend]);
  // Якщо збережена модель зникла з OpenRouter — тихо переходимо на доступну (безкоштовний /models).
  useEffect(() => {
    if (!scriptLive) return;
    let alive = true;
    ensureModelAvailable(or.baseUrl, or.model).then((r) => {
      if (!alive || !r) return;
      if (r.replaced || Math.abs(r.inPerM - or.inputPricePerM) > 1e-9 || Math.abs(r.outPerM - or.outputPricePerM) > 1e-9) {
        setProviders((p) => ({ ...p, openrouter: { ...p.openrouter, model: r.id, inputPricePerM: r.inPerM, outputPricePerM: r.outPerM } }));
        if (r.replaced) setError(`Model ${or.model} is no longer on OpenRouter. Switched to ${r.id}.`);
      }
    });
    return () => { alive = false; };
  }, [scriptLive, or.baseUrl, or.model]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => {
      const img = refImg && refImg.dataUrl.length < 1_500_000 ? refImg : null;
      saveProject({ input, settings, sb, refImg: img } satisfies Saved);
    }, 500);
    return () => clearTimeout(t);
  }, [input, settings, sb, refImg]);

  const addSpend = useCallback((e: Omit<SpendEntry, 'at'>) => setSpend((s) => [...s, { ...e, at: Date.now() }]), []);

  // ---- settings & reference changes: перебудова без API ----
  const updateSettings = (patch: Partial<ProjectSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (!sb) return;
    const timingChanged = 'totalSeconds' in patch || 'sceneMin' in patch || 'sceneMax' in patch;
    const lookChanged = 'styleId' in patch || 'qualityId' in patch || 'aspect' in patch;
    let nextSb = timingChanged ? retime(sb, next, refImg) : rebuildPrompts(sb, next, refImg, { restyleShots: 'styleId' in patch });
    if (lookChanged) nextSb = { ...nextSb, scenes: nextSb.scenes.map((s) => ({ ...s, status: 'idle', progress: 0, resultUrl: undefined })) };
    setSb(nextSb);
    setActive((a) => Math.min(a, nextSb.scenes.length - 1));
  };

  const updateRef = (r: ReferenceImage | null) => {
    setRefImg(r);
    if (sb) setSb(rebuildPrompts(sb, settings, r));
  };

  const patchScene = (id: string, patch: Partial<Scene>, rebuild: boolean) => {
    setSb((cur) => {
      if (!cur) return cur;
      const next = { ...cur, scenes: cur.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)) };
      return rebuild ? rebuildPrompts(next, settings, refImg) : next;
    });
  };

  const resetPrompt = (id: string) => {
    setSb((cur) => (cur ? rebuildPrompts({ ...cur, scenes: cur.scenes.map((s) => (s.id === id ? { ...s, promptEdited: false } : s)) }, settings, refImg) : cur));
  };

  // ---- storyboard generation ----
  const sourceOk = sourceText(input).length >= 3;

  const generate = () => {
    setError('');
    if (!sourceOk) {
      setError(input.mode === 'url' ? 'Extract the article or paste its text first.' : 'Add a topic or some text first.');
      return;
    }
    if (!scriptLive) {
      setBusy('script');
      setTimeout(() => {
        setSb(mockStoryboard(input, settings, refImg));
        setActive(0);
        setTab('board');
        setBusy('');
      }, 650);
      return;
    }
    const user = buildUserPrompt(input, settings, plan, refImg);
    const est = estimateScriptCost(or, style.systemPrompt, user, plan.count, refImg, sendImage);
    setConfirm({
      title: 'Generate storyboard',
      provider: `OpenRouter${or.proxyUrl ? ' (via proxy)' : ''}`,
      lines: [
        { label: 'Model', value: or.model },
        { label: 'Input tokens (est.)', value: est.inputTokens.toLocaleString() },
        { label: 'Output tokens (est.)', value: est.outputTokens.toLocaleString() },
        { label: 'Reference image sent', value: refImg && sendImage ? 'yes (~1.1k tokens)' : 'no' },
        { label: 'Price in / out per 1M', value: `$${or.inputPricePerM} / $${or.outputPricePerM}` },
      ],
      usd: est.usd,
      spent: sessionSpent,
      budget: or.sessionBudgetUsd,
      onConfirm: async () => {
        setBusy('script');
        abort.current = new AbortController();
        try {
          const r = await generateStoryboardLLM(or, input, settings, refImg, sendImage, abort.current.signal);
          const actual =
            typeof r.usage.cost === 'number'
              ? r.usage.cost
              : r.usage.prompt_tokens
                ? ((r.usage.prompt_tokens ?? 0) * or.inputPricePerM + (r.usage.completion_tokens ?? 0) * or.outputPricePerM) / 1e6
                : est.usd;
          addSpend({ kind: 'script', provider: 'OpenRouter', usd: actual, detail: `${or.model} · ${plan.count} scenes` });
          setSb(r.storyboard);
          setActive(0);
          setTab('board');
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setBusy('');
        }
      },
    });
  };

  // ---- rendering ----
  const runRender = async (ids: string[], live: boolean) => {
    if (!sb) return;
    setBusy('render');
    abort.current = new AbortController();
    const signal = abort.current.signal;
    const queue = sb.scenes.filter((s) => ids.includes(s.id));
    setSb((cur) => cur && { ...cur, scenes: cur.scenes.map((s) => (ids.includes(s.id) ? { ...s, status: 'queued', progress: 0, error: undefined } : s)) });
    const onProgress = (id: string, progress: number, status: Scene['status']) =>
      setSb((cur) => cur && { ...cur, scenes: cur.scenes.map((s) => (s.id === id ? { ...s, progress, status } : s)) });
    const worker = async () => {
      while (queue.length && !signal.aborted) {
        const scene = queue.shift()!;
        try {
          const url = live ? await renderSceneLive(vp, scene, settings, refImg, { onProgress }, signal) : await renderSceneMock(scene, settings, { onProgress }, signal);
          setSb((cur) => cur && { ...cur, scenes: cur.scenes.map((s) => (s.id === scene.id ? { ...s, status: 'done', progress: 100, resultUrl: url } : s)) });
          if (live) addSpend({ kind: 'video', provider: vp.name, usd: Math.min(scene.duration, vp.maxSceneSeconds) * (vp.pricePerSecond[settings.qualityId] ?? 0), detail: `scene ${scene.index + 1} · ${scene.duration}s · ${settings.qualityId}` });
        } catch (e) {
          setSb((cur) => cur && { ...cur, scenes: cur.scenes.map((s) => (s.id === scene.id ? { ...s, status: signal.aborted ? 'idle' : 'error', progress: 0, error: (e as Error).message } : s)) });
        }
      }
    };
    await Promise.all([worker(), worker()]); // 2 паралельні рендери
    setBusy('');
  };

  const render = (ids: string[]) => {
    if (!sb || !ids.length) return;
    setError('');
    if (!videoLive) return void runRender(ids, false);
    const scenes = sb.scenes.filter((s) => ids.includes(s.id));
    const est = estimateVideoCost(vp, scenes.map((s) => ({ ...s, duration: Math.min(s.duration, vp.maxSceneSeconds) })), settings.qualityId);
    setConfirm({
      title: ids.length === 1 ? `Render scene ${scenes[0].index + 1}` : `Render ${ids.length} scenes`,
      provider: `${vp.name}${vp.proxyUrl ? ' (via proxy)' : ''}`,
      lines: [
        { label: 'Model', value: vp.model || '—' },
        { label: 'Clips × seconds', value: `${est.scenes} × ${fmtTime(est.seconds)}` },
        { label: 'Quality', value: `${q.label} → ${vp.qualityMap[settings.qualityId]}` },
        { label: 'Resolution', value: q.resolution[settings.aspect] },
        { label: 'Price per second', value: `$${vp.pricePerSecond[settings.qualityId]}` },
      ],
      usd: est.usd,
      spent: sessionSpent,
      budget: or.sessionBudgetUsd,
      onConfirm: () => runRender(ids, true),
    });
  };

  const stop = () => abort.current?.abort();

  const selectScene = (i: number) => {
    setActive(i);
    if (tab !== 'board') setTab('board');
    setTimeout(() => document.getElementById(`scene-${i}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };

  const done = sb?.scenes.filter((s) => s.status === 'done').length ?? 0;
  const videoEst = sb ? estimateVideoCost(vp, sb.scenes, settings.qualityId).usd : 0;

  const tabs: { id: Tab; label: string; icon: JSX.Element }[] = [
    { id: 'board', label: 'Storyboard', icon: <Layers size={14} /> },
    { id: 'animatic', label: 'Animatic', icon: <MonitorPlay size={14} /> },
    { id: 'style', label: 'Style prompts', icon: <Code2 size={14} /> },
    { id: 'export', label: 'Export', icon: <FileDown size={14} /> },
  ];

  return (
    <div style={{ ['--accent' as string]: style.accent }} className="min-h-screen">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#0b0c0f]/90 backdrop-blur">
        <div className="gutter mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 py-2.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)] text-zinc-950"><Clapperboard size={19} /></span>
            <div className="leading-tight">
              <p className="text-[17px] font-bold tracking-tight">StoryForge Studio</p>
              <p className="text-xs text-zinc-400">Storyboards & style-tuned prompts for AI video</p>
            </div>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {scriptLive || videoLive ? (
              <Badge tone="green">Live · script {scriptLive ? 'on' : 'demo'} · video {videoLive ? 'on' : 'demo'}</Badge>
            ) : (
              <Badge tone="amber">Demo mode · no paid calls</Badge>
            )}
            <span className="hidden font-mono text-xs text-zinc-400 sm:inline">session {fmtUsd(sessionSpent)}{or.sessionBudgetUsd > 0 ? ` / ${fmtUsd(or.sessionBudgetUsd)}` : ''}</span>
            <Button size="sm" onClick={() => setSettingsOpen(true)}><KeyRound size={14} /> API & Billing</Button>
          </div>
        </div>
      </header>

      <main className="gutter mx-auto grid max-w-[1440px] gap-5 py-5 [grid-template-areas:'stage''controls''content'] lg:grid-cols-[380px_minmax(0,1fr)] lg:[grid-template-areas:'controls_stage''controls_content'] lg:[grid-template-rows:auto_1fr]">
        {/* Controls */}
        <div className="flex flex-col gap-4 [grid-area:controls] lg:sticky lg:top-[70px] lg:max-h-[calc(100vh-86px)] lg:self-start lg:overflow-y-auto lg:pr-1">
          <SourcePanel input={input} onChange={(p) => setInput((i) => ({ ...i, ...p }))} proxyUrl={or.proxyUrl} />
          <ReferenceUpload value={refImg} onChange={updateRef} />
          <StylePicker value={settings.styleId} onChange={(styleId) => updateSettings({ styleId })} />
          <TimingQuality settings={settings} onChange={updateSettings} />
        </div>

        {/* Stage: title, timeline (the picture), actions */}
        <section className="flex flex-col gap-4 [grid-area:stage]">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-full min-w-0 sm:w-auto sm:flex-1">
              <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap text-xs text-zinc-400">
                <span className="text-[var(--accent)]">{style.name}</span>
                <span>· {q.label}</span>
                <span>· {settings.aspect}</span>
                {sb?.source === 'mock' && <Badge>demo script</Badge>}
                {sb?.source === 'openrouter' && <Badge tone="green">OpenRouter</Badge>}
                {!saved && sb?.source === 'mock' && <span className="text-zinc-500">· sample project</span>}
              </p>
              {sb ? (
                <textarea rows={1} aria-label="Story title" className="block w-full resize-none bg-transparent [field-sizing:content] text-[clamp(26px,3.4vw,40px)] font-bold leading-[1.08] tracking-[-0.02em] text-zinc-50 focus:outline-none" value={sb.title} onChange={(e) => setSb({ ...sb, title: e.target.value })} />
              ) : (
                <h1 className="text-[clamp(26px,3.4vw,40px)] font-bold leading-[1.08] tracking-[-0.02em]">New storyboard</h1>
              )}
              {sb?.logline && <p className="mt-1 text-sm text-zinc-400">{sb.logline}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {busy ? (
                <Button variant="danger" onClick={stop}><Square size={14} /> Stop</Button>
              ) : null}
              <Button variant="primary" onClick={generate} disabled={!!busy}>
                {busy === 'script' ? <Loader2 size={15} className="animate-spin" /> : sb ? <Wand2 size={15} /> : <Sparkles size={15} />}
                {sb ? 'Regenerate' : 'Generate storyboard'}
                {scriptLive && <span className="font-mono text-[11px] opacity-70">$</span>}
              </Button>
              <Button onClick={() => sb && render(sb.scenes.map((s) => s.id))} disabled={!sb || !!busy}>
                {busy === 'render' ? <Loader2 size={15} className="animate-spin" /> : <Film size={15} />}
                Render all
                {videoLive && <span className="font-mono text-[11px] text-zinc-400">≈{fmtUsd(videoEst)}</span>}
              </Button>
            </div>
          </div>

          {scriptLive && refImg && (
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              <input type="checkbox" className="accent-[var(--accent)]" checked={sendImage} onChange={(e) => setSendImage(e.target.checked)} />
              Send the reference image to the LLM (vision models only, ~1.1k extra tokens)
            </label>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200" role="alert">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span className="flex-1">{error}</span>
              {scriptLive && (
                <Button size="sm" variant="ghost" onClick={() => { setError(''); setSb(mockStoryboard(input, settings, refImg)); }}>Use demo script</Button>
              )}
              <button onClick={() => setError('')} aria-label="Dismiss"><X size={16} /></button>
            </div>
          )}

          {sb && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5">
              <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
                <span className="flex items-center gap-1.5"><Clock size={13} /> <b className="font-mono text-zinc-200">{fmtTime(settings.totalSeconds)}</b> total</span>
                <span><b className="font-mono text-zinc-200">{sb.scenes.length}</b> scenes × <b className="font-mono text-zinc-200">{settings.sceneMin === settings.sceneMax ? settings.sceneMin : `${settings.sceneMin}–${settings.sceneMax}`}s</b></span>
                <span><b className="font-mono text-zinc-200">{done}</b>/{sb.scenes.length} rendered</span>
                <span className="font-mono">{q.resolution[settings.aspect]} · {q.fps}fps</span>
              </div>
              <Timeline scenes={sb.scenes} total={settings.totalSeconds} active={active} onSelect={selectScene} />
            </div>
          )}

        </section>

        {/* Content */}
        <section className="flex flex-col gap-4 [grid-area:content]">
          <nav className="flex gap-1 overflow-x-auto border-b border-zinc-800" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition ${tab === t.id ? 'border-[var(--accent)] text-zinc-50' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}>
                {t.icon} {t.label}
              </button>
            ))}
          </nav>
          {busy === 'script' && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3 text-sm text-zinc-300">
              <Loader2 size={15} className="animate-spin text-[var(--accent)]" /> {scriptLive ? `Writing storyboard with ${or.model}…` : 'Writing demo storyboard…'}
            </div>
          )}
          {!sb ? (
            <div className="rounded-xl border border-dashed border-zinc-700 p-10 text-center text-zinc-400">Add a topic, text or URL and press Generate storyboard.</div>
          ) : tab === 'board' ? (
            <div className="flex flex-col gap-3">
              {sb.scenes.map((s, i) => (
                <SceneCard
                  key={s.id}
                  scene={s}
                  styleId={settings.styleId}
                  aspect={settings.aspect}
                  refImg={refImg}
                  active={i === active}
                  onFocus={() => setActive(i)}
                  onPatch={(p, rebuild) => patchScene(s.id, p, rebuild)}
                  onResetPrompt={() => resetPrompt(s.id)}
                  onRender={() => render([s.id])}
                />
              ))}
            </div>
          ) : tab === 'animatic' ? (
            <Animatic sb={sb} styleId={settings.styleId} refImg={refImg} aspect={settings.aspect} total={settings.totalSeconds} language={input.language} />
          ) : tab === 'style' ? (
            <StyleInspector input={input} settings={settings} refImg={refImg} />
          ) : (
            <ExportPanel sb={sb} settings={settings} />
          )}
        </section>
      </main>

      <ConfirmDialog req={confirm} onClose={() => setConfirm(null)} />
      <SettingsDrawer
        open={settingsOpen}
        value={providers}
        spend={spend}
        onChange={setProviders}
        onClear={() => { clearProviders(); setProviders(structuredClone(DEFAULT_PROVIDERS)); setSpend([]); }}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
