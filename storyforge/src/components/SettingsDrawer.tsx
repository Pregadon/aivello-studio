import { useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, RefreshCw, ShieldAlert, Trash2, X, Server, Film } from 'lucide-react';
import type { ProvidersState, QualityId, SpendEntry } from '../core/types';
import { MODEL_PRESETS, fetchModelPrice } from '../providers/openrouter';
import { fmtUsd } from '../core/cost';
import { Button, Label, inputCls } from './ui';

interface Props {
  open: boolean;
  value: ProvidersState;
  spend: SpendEntry[];
  onChange: (v: ProvidersState) => void;
  onClear: () => void;
  onClose: () => void;
}

function Secret({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex gap-2">
      <input id={id} type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false} className={`${inputCls} font-mono text-sm`} value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder={placeholder} />
      <Button variant="ghost" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide key' : 'Show key'}>
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </Button>
    </div>
  );
}

export function SettingsDrawer({ open, value, spend, onChange, onClear, onClose }: Props) {
  const [priceState, setPriceState] = useState<{ busy: boolean; msg: string }>({ busy: false, msg: '' });
  const [confirmClear, setConfirmClear] = useState(false);
  if (!open) return null;
  const or = value.openrouter;
  const vp = value.video;
  const setOr = (p: Partial<typeof or>) => onChange({ ...value, openrouter: { ...or, ...p } });
  const setVp = (p: Partial<typeof vp>) => onChange({ ...value, video: { ...vp, ...p } });
  const total = spend.reduce((a, s) => a + s.usd, 0);

  const refresh = async () => {
    setPriceState({ busy: true, msg: '' });
    try {
      const p = await fetchModelPrice(or.baseUrl, or.model);
      setOr({ inputPricePerM: +p.inPerM.toFixed(4), outputPricePerM: +p.outPerM.toFixed(4) });
      setPriceState({ busy: false, msg: `Updated from /models${p.vision ? ' · supports images' : ' · text only'}` });
    } catch (e) {
      setPriceState({ busy: false, msg: `Could not fetch: ${(e as Error).message}. Enter prices manually.` });
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onClick={onClose}>
      <aside className="flex h-full w-full max-w-xl flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-900 shadow-2xl" onClick={(e) => e.stopPropagation()} aria-label="API & Billing settings">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-800 bg-zinc-900 px-5 py-3.5">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><KeyRound size={18} className="text-[var(--accent)]" /> API & Billing</h2>
          <button onClick={onClose} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800" aria-label="Close settings"><X size={18} /></button>
        </header>

        <div className="flex flex-col gap-6 p-5">
          <div className="flex gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
            <ShieldAlert size={18} className="mt-0.5 shrink-0 text-amber-300" />
            <div>
              Keys entered here are stored in this browser’s <b>localStorage</b> and sent from the browser. Fine for local testing on your own machine; for anything public use the <b>Proxy URL</b> fields so keys stay on the server.
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 p-3">
            <span>
              <span className="block text-sm font-medium">Force Demo mode</span>
              <span className="block text-xs text-zinc-400">Never call paid APIs, even if keys are set.</span>
            </span>
            <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={value.forceDemo} onChange={(e) => onChange({ ...value, forceDemo: e.target.checked })} />
          </label>

          {/* OpenRouter */}
          <section className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-200"><Server size={15} /> OpenRouter · script & prompts</h3>
            <div><Label htmlFor="or-key">API key</Label><Secret id="or-key" value={or.apiKey} onChange={(apiKey) => setOr({ apiKey })} placeholder="sk-or-v1-…" /></div>
            <div><Label htmlFor="or-proxy" hint="recommended for production">Proxy URL</Label><input id="or-proxy" className={`${inputCls} font-mono text-sm`} value={or.proxyUrl} onChange={(e) => setOr({ proxyUrl: e.target.value.trim() })} placeholder="https://storyforge-proxy.you.workers.dev" /></div>
            <div><Label htmlFor="or-base">Base URL</Label><input id="or-base" className={`${inputCls} font-mono text-sm`} value={or.baseUrl} onChange={(e) => setOr({ baseUrl: e.target.value.trim() })} /></div>
            <div>
              <Label htmlFor="or-model">Model</Label>
              <div className="flex gap-2">
                <input id="or-model" list="or-models" className={`${inputCls} font-mono text-sm`} value={or.model} onChange={(e) => {
                  const m = MODEL_PRESETS.find((x) => x.id === e.target.value);
                  setOr(m ? { model: m.id, inputPricePerM: m.in, outputPricePerM: m.out } : { model: e.target.value });
                }} />
                <datalist id="or-models">{MODEL_PRESETS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</datalist>
                <Button onClick={refresh} disabled={priceState.busy} title="Free public request to /models">
                  {priceState.busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Prices
                </Button>
              </div>
              {priceState.msg && <p className="mt-1 text-xs text-zinc-400">{priceState.msg}</p>}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div><Label htmlFor="or-in">$ / 1M in</Label><input id="or-in" type="number" step="0.01" min={0} className={`${inputCls} font-mono`} value={or.inputPricePerM} onChange={(e) => setOr({ inputPricePerM: Math.max(0, +e.target.value) })} /></div>
              <div><Label htmlFor="or-out">$ / 1M out</Label><input id="or-out" type="number" step="0.01" min={0} className={`${inputCls} font-mono`} value={or.outputPricePerM} onChange={(e) => setOr({ outputPricePerM: Math.max(0, +e.target.value) })} /></div>
              <div><Label htmlFor="or-budget">Session cap $</Label><input id="or-budget" type="number" step="0.5" min={0} className={`${inputCls} font-mono`} value={or.sessionBudgetUsd} onChange={(e) => setOr({ sessionBudgetUsd: Math.max(0, +e.target.value) })} /></div>
            </div>
          </section>

          {/* Video provider */}
          <section className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-200"><Film size={15} /> Video / media provider</h3>
            <div className="grid grid-cols-2 gap-2">
              <div><Label htmlFor="vp-name">Provider name</Label><input id="vp-name" className={inputCls} value={vp.name} onChange={(e) => setVp({ name: e.target.value })} /></div>
              <div><Label htmlFor="vp-model">Model</Label><input id="vp-model" className={`${inputCls} font-mono text-sm`} value={vp.model} onChange={(e) => setVp({ model: e.target.value })} placeholder="kling-v2 / runway-gen4 / …" /></div>
            </div>
            <div><Label htmlFor="vp-endpoint">Endpoint URL (POST)</Label><input id="vp-endpoint" className={`${inputCls} font-mono text-sm`} value={vp.endpoint} onChange={(e) => setVp({ endpoint: e.target.value.trim() })} placeholder="https://n8n.you.ch/webhook/storyforge-render" /></div>
            <div><Label htmlFor="vp-key">API key</Label><Secret id="vp-key" value={vp.apiKey} onChange={(apiKey) => setVp({ apiKey })} placeholder="optional if the webhook is private" /></div>
            <div><Label htmlFor="vp-proxy" hint="overrides endpoint">Proxy URL</Label><input id="vp-proxy" className={`${inputCls} font-mono text-sm`} value={vp.proxyUrl} onChange={(e) => setVp({ proxyUrl: e.target.value.trim() })} placeholder="https://storyforge-proxy.you.workers.dev" /></div>
            <div>
              <Label>Quality → provider value · $ per second</Label>
              <div className="grid grid-cols-3 gap-2">
                {(['draft', 'standard', 'cinema'] as QualityId[]).map((q) => (
                  <div key={q} className="rounded-lg border border-zinc-800 p-2">
                    <p className="mb-1 text-xs font-medium capitalize text-zinc-300">{q}</p>
                    <input aria-label={`${q} provider value`} className={`${inputCls} mb-1.5 font-mono text-sm`} value={vp.qualityMap[q]} onChange={(e) => setVp({ qualityMap: { ...vp.qualityMap, [q]: e.target.value } })} />
                    <input aria-label={`${q} price per second`} type="number" step="0.01" min={0} className={`${inputCls} font-mono text-sm`} value={vp.pricePerSecond[q]} onChange={(e) => setVp({ pricePerSecond: { ...vp.pricePerSecond, [q]: Math.max(0, +e.target.value) } })} />
                  </div>
                ))}
              </div>
            </div>
            <div className="w-40"><Label htmlFor="vp-max">Max seconds / clip</Label><input id="vp-max" type="number" min={1} max={60} className={`${inputCls} font-mono`} value={vp.maxSceneSeconds} onChange={(e) => setVp({ maxSceneSeconds: Math.max(1, +e.target.value) })} /></div>
            <details className="rounded-lg border border-zinc-800 p-3 text-xs text-zinc-400">
              <summary className="cursor-pointer text-zinc-300">Request contract</summary>
              <pre className="scroll-x mt-2 whitespace-pre font-mono text-[11px] leading-relaxed">{`POST endpoint
{ model, prompt, negative_prompt, duration,
  resolution, quality, aspect_ratio, fps,
  image?: "data:image/jpeg;base64,…", scene_id }
→ { video_url }               sync
→ { id, status }              async, then
GET endpoint/{id} → { status, video_url }`}</pre>
            </details>
          </section>

          {/* Spend log */}
          <section>
            <h3 className="mb-2 text-sm font-semibold text-zinc-200">Spend log · {fmtUsd(total)}</h3>
            {spend.length === 0 ? (
              <p className="text-sm text-zinc-500">No paid calls yet.</p>
            ) : (
              <ul className="max-h-40 divide-y divide-zinc-800 overflow-y-auto rounded-lg border border-zinc-800 text-xs">
                {[...spend].reverse().map((s, i) => (
                  <li key={i} className="flex justify-between gap-2 px-3 py-1.5">
                    <span className="truncate text-zinc-400">{new Date(s.at).toLocaleTimeString()} · {s.provider} · {s.detail}</span>
                    <span className="font-mono text-zinc-200">{fmtUsd(s.usd)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="flex items-center gap-2 border-t border-zinc-800 pt-4">
            {confirmClear ? (
              <>
                <span className="text-sm text-zinc-300">Delete all keys and the spend log?</span>
                <Button variant="danger" size="sm" onClick={() => { onClear(); setConfirmClear(false); }}>Yes, clear</Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>Cancel</Button>
              </>
            ) : (
              <Button variant="danger" onClick={() => setConfirmClear(true)}><Trash2 size={14} /> Clear keys & settings</Button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
