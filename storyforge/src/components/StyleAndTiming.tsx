import { Clapperboard, Gauge, Palette } from 'lucide-react';
import type { AspectRatio, ProjectSettings, QualityId, StyleId } from '../core/types';
import { STYLES, STYLE_ORDER } from '../core/styles';
import { QUALITY, QUALITY_ORDER } from '../core/quality';
import { planTiming } from '../core/storyboard';
import { Label, Panel, Segmented, inputCls } from './ui';

export function StylePicker({ value, onChange }: { value: StyleId; onChange: (s: StyleId) => void }) {
  return (
    <Panel title="Visual style" icon={<Palette size={15} className="text-[var(--accent)]" />}>
      <div className="grid gap-2" role="radiogroup" aria-label="Visual style">
        {STYLE_ORDER.map((id) => {
          const s = STYLES[id];
          const on = id === value;
          return (
            <button
              key={id}
              role="radio"
              aria-checked={on}
              onClick={() => onChange(id)}
              className={`flex items-center gap-3 rounded-lg border p-2.5 text-left transition ${on ? 'accent-line bg-zinc-800/70' : 'border-zinc-800 hover:border-zinc-600 hover:bg-zinc-800/40'}`}
            >
              <span className="flex h-10 w-10 shrink-0 overflow-hidden rounded-md ring-1 ring-black/40" aria-hidden>
                {s.swatches.map((c) => (
                  <span key={c} className="flex-1" style={{ background: c }} />
                ))}
              </span>
              <span className="flex-1">
                <span className="block text-sm font-semibold text-zinc-100">{s.name}</span>
                <span className="block text-xs leading-snug text-zinc-400">{s.tagline}</span>
              </span>
              <span className={`h-3 w-3 shrink-0 rounded-full border-2 ${on ? 'border-transparent' : 'border-zinc-600'}`} style={on ? { background: s.accent } : undefined} />
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

const TOTALS = [15, 30, 60, 90];
const SCENE_PRESETS: { label: string; min: number; max: number }[] = [
  { label: '4–5s', min: 4, max: 5 },
  { label: '5s', min: 5, max: 5 },
  { label: '6–8s', min: 6, max: 8 },
  { label: '8–10s', min: 8, max: 10 },
];

export function TimingQuality({ settings, onChange }: { settings: ProjectSettings; onChange: (p: Partial<ProjectSettings>) => void }) {
  const plan = planTiming(settings.totalSeconds, settings.sceneMin, settings.sceneMax);
  const q = QUALITY[settings.qualityId];
  const presetKey = `${settings.sceneMin}-${settings.sceneMax}`;
  return (
    <Panel title="Length & quality" icon={<Gauge size={15} className="text-[var(--accent)]" />} right={<span className="font-mono text-[11px] text-zinc-400">{plan.count} scenes</span>}>
      <Label htmlFor="total" hint={<span className="font-mono">{settings.totalSeconds}s</span>}>
        Total length
      </Label>
      <div className="flex gap-2">
        <Segmented<number> value={TOTALS.includes(settings.totalSeconds) ? settings.totalSeconds : -1} onChange={(v) => onChange({ totalSeconds: v })} options={TOTALS.map((t) => ({ value: t, label: `${t}s` }))} />
        <input
          id="total"
          type="number"
          min={3}
          max={600}
          aria-label="Custom total seconds"
          className={`${inputCls} w-20 shrink-0 font-mono`}
          value={settings.totalSeconds}
          onChange={(e) => {
            const v = Math.max(3, Math.min(600, Number(e.target.value) || 0));
            onChange({ totalSeconds: v });
          }}
        />
      </div>

      <div className="mt-4">
        <Label hint={<span className="font-mono">{settings.sceneMin === settings.sceneMax ? `${settings.sceneMin}s` : `${settings.sceneMin}–${settings.sceneMax}s`}</span>}>Scene length</Label>
        <Segmented<string>
          value={SCENE_PRESETS.some((p) => `${p.min}-${p.max}` === presetKey) ? presetKey : 'custom'}
          onChange={(k) => {
            const p = SCENE_PRESETS.find((x) => `${x.min}-${x.max}` === k);
            if (p) onChange({ sceneMin: p.min, sceneMax: p.max });
          }}
          options={SCENE_PRESETS.map((p) => ({ value: `${p.min}-${p.max}`, label: p.label }))}
        />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="smin">Min, s</Label>
            <input id="smin" type="number" min={1} max={30} step={0.5} className={`${inputCls} font-mono`} value={settings.sceneMin} onChange={(e) => {
              const v = Math.max(1, Math.min(30, Number(e.target.value) || 1));
              onChange({ sceneMin: v, sceneMax: Math.max(v, settings.sceneMax) });
            }} />
          </div>
          <div>
            <Label htmlFor="smax">Max, s</Label>
            <input id="smax" type="number" min={1} max={30} step={0.5} className={`${inputCls} font-mono`} value={settings.sceneMax} onChange={(e) => {
              const v = Math.max(1, Math.min(30, Number(e.target.value) || 1));
              onChange({ sceneMax: v, sceneMin: Math.min(v, settings.sceneMin) });
            }} />
          </div>
        </div>
      </div>

      <div className="mt-4">
        <Label>Render quality</Label>
        <Segmented<QualityId> value={settings.qualityId} onChange={(qualityId) => onChange({ qualityId })} options={QUALITY_ORDER.map((id) => ({ value: id, label: QUALITY[id].label.split(' · ')[0] }))} />
        <p className="mt-1.5 text-xs text-zinc-400">{q.hint}</p>
      </div>

      <div className="mt-4">
        <Label>Aspect ratio</Label>
        <Segmented<AspectRatio> value={settings.aspect} onChange={(aspect) => onChange({ aspect })} options={[{ value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16 Reels' }, { value: '1:1', label: '1:1' }]} />
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-zinc-950/60 p-2.5 font-mono text-[11px]">
        <div><dt className="text-zinc-500">Resolution</dt><dd className="text-zinc-200">{q.resolution[settings.aspect]}</dd></div>
        <div><dt className="text-zinc-500">Frame rate</dt><dd className="text-zinc-200">{q.fps} fps</dd></div>
        <div><dt className="text-zinc-500">Prompt</dt><dd className="text-zinc-200">~{q.promptWordBudget} words</dd></div>
      </dl>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-zinc-500"><Clapperboard size={13} /> Changing length re-cuts scenes locally, without new API calls.</p>
    </Panel>
  );
}
