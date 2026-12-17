import { useMemo, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { ProjectInput, ProjectSettings, ReferenceImage, Storyboard } from '../core/types';
import { STYLES } from '../core/styles';
import { QUALITY } from '../core/quality';
import { planTiming } from '../core/storyboard';
import { buildUserPrompt } from '../providers/openrouter';
import { Button, Segmented } from './ui';

/** Показує системний промт і правила обраного стилю + точний user-prompt, що піде в LLM. */
export function StyleInspector({ input, settings, refImg }: { input: ProjectInput; settings: ProjectSettings; refImg: ReferenceImage | null }) {
  const st = STYLES[settings.styleId];
  const plan = planTiming(settings.totalSeconds, settings.sceneMin, settings.sceneMax);
  const user = buildUserPrompt(input, settings, plan, refImg);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Composition rules · {st.name}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-300">
            {st.composition.map((r) => <li key={r}>{r}</li>)}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Shot grammar by story beat</h3>
          <div className="scroll-x mt-2 rounded-lg border border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-950/60 text-zinc-400"><tr><th className="px-2 py-1.5">Beat</th><th className="px-2 py-1.5">Shot</th><th className="px-2 py-1.5">Camera</th><th className="px-2 py-1.5">Lens</th></tr></thead>
              <tbody className="divide-y divide-zinc-800 text-zinc-300">
                {Object.entries(st.shots).map(([b, s]) => (
                  <tr key={b}><td className="px-2 py-1.5 capitalize text-[var(--accent)]">{b}</td><td className="px-2 py-1.5">{s.type}</td><td className="px-2 py-1.5">{s.camera}</td><td className="whitespace-nowrap px-2 py-1.5 font-mono">{s.lens}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Negative prompt</h3>
          <p className="mt-1 rounded-lg bg-zinc-950/60 p-2.5 font-mono text-xs text-zinc-400">{st.negative}</p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">System prompt (LLM scriptwriter)</h3>
          <pre className="scroll-x mt-2 max-h-64 whitespace-pre-wrap rounded-lg bg-zinc-950/60 p-3 font-mono text-[11.5px] leading-relaxed text-zinc-300">{st.systemPrompt}</pre>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">User prompt that will be sent · {QUALITY[settings.qualityId].label}</h3>
          <pre className="scroll-x mt-2 max-h-72 whitespace-pre-wrap rounded-lg bg-zinc-950/60 p-3 font-mono text-[11.5px] leading-relaxed text-zinc-300">{user}</pre>
        </div>
      </div>
    </div>
  );
}

type Fmt = 'markdown' | 'json' | 'csv' | 'prompts';

function esc(v: string) {
  return `"${v.replace(/"/g, '""')}"`;
}

export function ExportPanel({ sb, settings }: { sb: Storyboard; settings: ProjectSettings }) {
  const [fmt, setFmt] = useState<Fmt>('markdown');
  const [copied, setCopied] = useState(false);
  const text = useMemo(() => {
    const st = STYLES[settings.styleId];
    const q = QUALITY[settings.qualityId];
    if (fmt === 'json') return JSON.stringify({ ...sb, settings, style: st.name, quality: q.label }, null, 2);
    if (fmt === 'csv')
      return ['scene,start,duration,beat,title,narration,shot,camera,lens,prompt,negative']
        .concat(sb.scenes.map((s) => [s.index + 1, s.start, s.duration, s.beat, esc(s.title), esc(s.narration), esc(s.shot.type), esc(s.shot.camera), esc(s.shot.lens), esc(s.prompt), esc(s.negative)].join(',')))
        .join('\n');
    if (fmt === 'prompts') return sb.scenes.map((s) => `### Scene ${s.index + 1} (${s.duration}s)\n${s.prompt}\n--neg ${s.negative}`).join('\n\n');
    return [
      `# ${sb.title}`,
      sb.logline && `_${sb.logline}_`,
      `Style: **${st.name}** · Quality: **${q.label}** · ${settings.aspect} · ${settings.totalSeconds}s · ${sb.scenes.length} scenes`,
      ...sb.scenes.map((s) => `\n## ${s.index + 1}. ${s.title} — ${s.beat} · ${s.start}s–${s.start + s.duration}s\n**VO:** ${s.narration}\n\n**Shot:** ${s.shot.type}, ${s.shot.camera}, ${s.shot.lens}\n\n\`\`\`\n${s.prompt}\n\`\`\`\nNegative: ${s.negative}`),
    ].filter(Boolean).join('\n');
  }, [fmt, sb, settings]);

  const ext = { markdown: 'md', json: 'json', csv: 'csv', prompts: 'txt' }[fmt];
  const download = () => {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `storyboard.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[260px] flex-1">
          <Segmented<Fmt> value={fmt} onChange={setFmt} options={[{ value: 'markdown', label: 'Shot list .md' }, { value: 'prompts', label: 'Prompts .txt' }, { value: 'csv', label: 'CSV' }, { value: 'json', label: 'JSON' }]} />
        </div>
        <Button onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}</Button>
        <Button onClick={download}><Download size={14} /> Download</Button>
      </div>
      <textarea readOnly aria-label="Export preview" className="mono h-96 w-full rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-[12px] leading-relaxed text-zinc-300" value={text} />
    </div>
  );
}
