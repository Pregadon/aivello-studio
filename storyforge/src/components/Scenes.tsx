import { useState } from 'react';
import { Check, ChevronDown, Copy, Film, Lock, RotateCcw, Loader2, AlertTriangle, Play } from 'lucide-react';
import type { ReferenceImage, Scene, StyleId } from '../core/types';
import { STYLES } from '../core/styles';
import { WORDS_PER_SECOND } from '../core/storyboard';
import { Badge, Button, Label, fmtTime, inputCls } from './ui';

const BEAT_SHADE: Record<string, number> = { hook: 1, context: 0.55, development: 0.4, turn: 0.7, climax: 0.95, resolution: 0.6 };

/** Головна "картинка": фільмстрічка на таймлайні, пропорційна реальному хронометражу. */
export function Timeline({ scenes, total, active, onSelect, playhead }: { scenes: Scene[]; total: number; active: number; onSelect: (i: number) => void; playhead?: number }) {
  const ticks: number[] = [];
  const step = total <= 20 ? 2 : total <= 60 ? 5 : total <= 120 ? 10 : 30;
  for (let t = 0; t <= total; t += step) ticks.push(t);
  return (
    <div className="select-none">
      <div className="relative mb-1 h-4 font-mono text-[10px] text-zinc-500" aria-hidden>
        {ticks.map((t) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: `${(t / total) * 100}%` }}>
            {t}s
          </span>
        ))}
      </div>
      <div className="relative flex h-[72px] overflow-hidden rounded-lg bg-zinc-950 ring-1 ring-zinc-800">
        {scenes.map((s, i) => (
          <button
            key={s.id}
            onClick={() => onSelect(i)}
            title={`${i + 1}. ${s.title} · ${s.duration}s`}
            className={`group relative flex flex-col justify-between border-r border-black/60 p-1.5 text-left transition last:border-r-0 ${i === active ? 'outline outline-2 -outline-offset-2 outline-white/80' : ''}`}
            style={{ width: `${(s.duration / total) * 100}%`, background: `color-mix(in srgb, var(--accent) ${Math.round(BEAT_SHADE[s.beat] * 70)}%, #111)` }}
          >
            <span className="flex items-center justify-between text-[10px] font-semibold text-black/80">
              <span>{i + 1}</span>
              {s.status === 'done' && <Check size={11} />}
              {s.status === 'rendering' && <Loader2 size={11} className="animate-spin" />}
            </span>
            <span className="truncate text-[10px] font-medium capitalize text-black/75">{s.beat}</span>
            <span className="font-mono text-[10px] text-black/70">{s.duration}s</span>
            {s.status !== 'idle' && s.status !== 'done' && <span className="absolute bottom-0 left-0 h-1 bg-black/50" style={{ width: `${s.progress}%` }} />}
          </button>
        ))}
        {playhead !== undefined && <span className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_8px_white]" style={{ left: `${(playhead / total) * 100}%` }} />}
      </div>
    </div>
  );
}

/** Превʼю кадру: реальне відео (live) або стилізований mock-кадр з Ken Burns по референсу. */
export function SceneFrame({ scene, styleId, refImg, aspect, large = false }: { scene: Scene; styleId: StyleId; refImg: ReferenceImage | null; aspect: string; large?: boolean }) {
  const st = STYLES[styleId];
  const ratio = aspect === '9:16' ? '9 / 16' : aspect === '1:1' ? '1 / 1' : '16 / 9';
  const isVideo = scene.resultUrl && !scene.resultUrl.startsWith('mock://');
  const filter =
    styleId === 'archival' ? 'sepia(.55) contrast(1.1) saturate(.8)' : styleId === 'documentary' ? 'saturate(.85) contrast(1.05)' : styleId === 'scifi' ? 'saturate(1.2) hue-rotate(-10deg) contrast(1.15)' : styleId === 'editorial2d' ? 'saturate(1.4) contrast(1.2)' : 'saturate(1.35)';
  return (
    <div className={`relative overflow-hidden rounded-lg bg-zinc-950 ring-1 ring-zinc-800 ${large ? '' : 'w-full'}`} style={{ aspectRatio: ratio, maxHeight: large ? '62vh' : undefined, margin: large ? '0 auto' : undefined }}>
      {isVideo ? (
        <video src={scene.resultUrl} controls playsInline className="h-full w-full object-cover" />
      ) : (
        <>
          <div className="absolute inset-0" style={{ background: `radial-gradient(120% 90% at 30% 20%, ${st.swatches[0]}cc, transparent 60%), radial-gradient(100% 80% at 80% 90%, ${st.swatches[1]}aa, transparent 60%), ${st.swatches[2]}` }} />
          {refImg && <img src={refImg.dataUrl} alt="" className="kenburns absolute inset-0 h-full w-full object-cover opacity-70 mix-blend-luminosity" style={{ filter }} />}
          {styleId === 'archival' && <div className="grain absolute inset-0" />}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2.5">
            <p className={`font-semibold text-white ${large ? 'text-lg' : 'text-xs'}`}>{scene.title}</p>
            <p className={`font-mono text-white/70 ${large ? 'text-xs' : 'text-[10px]'}`}>{scene.shot.type} · {scene.shot.lens}</p>
          </div>
          <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-white/80">
            {scene.status === 'done' ? 'DEMO RENDER' : scene.status === 'idle' ? 'NOT RENDERED' : `${scene.status.toUpperCase()} ${scene.progress}%`}
          </span>
        </>
      )}
    </div>
  );
}

interface CardProps {
  scene: Scene;
  styleId: StyleId;
  aspect: string;
  refImg: ReferenceImage | null;
  active: boolean;
  onFocus: () => void;
  onPatch: (patch: Partial<Scene>, rebuild: boolean) => void;
  onResetPrompt: () => void;
  onRender: () => void;
}

export function SceneCard({ scene, styleId, aspect, refImg, active, onFocus, onPatch, onResetPrompt, onRender }: CardProps) {
  const [open, setOpen] = useState(active);
  const [copied, setCopied] = useState(false);
  const words = scene.narration.trim() ? scene.narration.trim().split(/\s+/).length : 0;
  const budget = Math.max(4, Math.floor(scene.duration * WORDS_PER_SECOND));
  const over = words > budget + 2;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${scene.prompt}\n\nNegative: ${scene.negative}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard недоступний — користувач може виділити текст вручну */
    }
  };

  return (
    <article id={`scene-${scene.index}`} className={`rounded-xl border bg-zinc-900/60 transition ${active ? 'accent-line' : 'border-zinc-800'}`} onFocusCapture={onFocus}>
      <header className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-800 font-mono text-xs text-zinc-200">{scene.index + 1}</span>
        <input aria-label="Scene title" className="min-w-[8rem] flex-1 bg-transparent text-[15px] font-semibold text-zinc-100 focus:outline-none" value={scene.title} onChange={(e) => onPatch({ title: e.target.value }, false)} />
        <Badge tone="accent">{scene.beat}</Badge>
        <span className="whitespace-nowrap font-mono text-xs text-zinc-400">
          {fmtTime(scene.start)} → {fmtTime(scene.start + scene.duration)} · {scene.duration}s
        </span>
        <button onClick={() => setOpen((o) => !o)} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800" aria-expanded={open} aria-label="Toggle scene details">
          <ChevronDown size={16} className={`transition ${open ? 'rotate-180' : ''}`} />
        </button>
      </header>

      <div className="grid gap-3 px-3.5 pb-3.5 md:grid-cols-[minmax(0,200px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <SceneFrame scene={scene} styleId={styleId} refImg={refImg} aspect={aspect} />
          {scene.status === 'error' && (
            <p className="flex gap-1 text-[11px] text-red-300"><AlertTriangle size={12} className="mt-px shrink-0" />{scene.error}</p>
          )}
          <Button size="sm" onClick={onRender} disabled={scene.status === 'rendering' || scene.status === 'queued'}>
            {scene.status === 'rendering' || scene.status === 'queued' ? <Loader2 size={13} className="animate-spin" /> : <Film size={13} />}
            {scene.status === 'done' ? 'Re-render' : 'Render scene'}
          </Button>
        </div>
        <div className="flex flex-col gap-2.5">
          <div>
            <Label htmlFor={`nar-${scene.id}`} hint={<span className={over ? 'text-amber-300' : ''}>{words}/{budget} words{over ? ' · too long for timing' : ''}</span>}>
              Voiceover
            </Label>
            <textarea id={`nar-${scene.id}`} rows={2} className={inputCls} value={scene.narration} onChange={(e) => onPatch({ narration: e.target.value }, false)} />
          </div>
          {open && (
            <>
              <div>
                <Label htmlFor={`vis-${scene.id}`} hint="feeds the prompt">Action in frame</Label>
                <textarea id={`vis-${scene.id}`} rows={2} className={inputCls} value={scene.visual} onChange={(e) => onPatch({ visual: e.target.value }, true)} />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {(['type', 'camera', 'lens'] as const).map((k) => (
                  <div key={k}>
                    <Label htmlFor={`${k}-${scene.id}`}>{k === 'type' ? 'Shot' : k === 'camera' ? 'Camera move' : 'Lens'}</Label>
                    <input id={`${k}-${scene.id}`} className={`${inputCls} text-sm`} value={scene.shot[k]} onChange={(e) => onPatch({ shot: { ...scene.shot, [k]: e.target.value } }, true)} />
                  </div>
                ))}
              </div>
            </>
          )}
          <div>
            <Label
              htmlFor={`pr-${scene.id}`}
              hint={
                <span className="flex items-center gap-2">
                  {scene.promptEdited ? (
                    <span className="flex items-center gap-1 text-amber-300"><Lock size={11} /> edited, kept on style change</span>
                  ) : (
                    <span>{STYLES[styleId].short} template</span>
                  )}
                </span>
              }
            >
              Video prompt
            </Label>
            <textarea id={`pr-${scene.id}`} rows={open ? 9 : 4} className={`${inputCls} mono text-[12.5px] leading-relaxed`} value={scene.prompt} onChange={(e) => onPatch({ prompt: e.target.value, promptEdited: true }, false)} />
            {open && (
              <p className="mt-1.5 rounded-md bg-zinc-950/60 p-2 font-mono text-[11px] text-zinc-400">
                <span className="text-zinc-500">Negative: </span>
                {scene.negative}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={copy}>
                {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy prompt'}
              </Button>
              {scene.promptEdited && (
                <Button size="sm" variant="ghost" onClick={onResetPrompt}>
                  <RotateCcw size={13} /> Rebuild from template
                </Button>
              )}
              {!open && (
                <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
                  <Play size={13} /> Shot & action
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
