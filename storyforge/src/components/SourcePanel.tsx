import { useState } from 'react';
import { FileText, Globe, Lightbulb, Loader2, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { ProjectInput, SourceMode } from '../core/types';
import { extractArticle } from '../providers/extract';
import { Button, Label, Panel, Segmented, inputCls } from './ui';
import { estimateTokens } from '../core/cost';

interface Props {
  input: ProjectInput;
  onChange: (patch: Partial<ProjectInput>) => void;
  proxyUrl: string;
}

const LANGS = ['English', 'Ukrainian', 'French', 'German', 'Italian', 'Spanish'];

export function SourcePanel({ input, onChange, proxyUrl }: Props) {
  const [state, setState] = useState<{ busy: boolean; error: string; via: string }>({ busy: false, error: '', via: '' });

  const fetchUrl = async () => {
    setState({ busy: true, error: '', via: '' });
    try {
      const r = await extractArticle(input.url.trim(), proxyUrl);
      onChange({ urlText: r.text, urlTitle: r.title });
      setState({ busy: false, error: '', via: r.via });
    } catch (e) {
      setState({ busy: false, error: (e as Error).message, via: '' });
    }
  };

  const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

  return (
    <Panel title="Source" icon={<Lightbulb size={15} className="text-[var(--accent)]" />}>
      <Segmented<SourceMode>
        id="source-mode"
        value={input.mode}
        onChange={(mode) => onChange({ mode })}
        options={[
          { value: 'topic', label: 'Topic / idea' },
          { value: 'text', label: 'Text' },
          { value: 'url', label: 'Article URL' },
        ]}
      />

      <div className="mt-3">
        {input.mode === 'topic' && (
          <>
            <Label htmlFor="topic">What is the video about?</Label>
            <textarea
              id="topic"
              rows={3}
              className={inputCls}
              value={input.topic}
              onChange={(e) => onChange({ topic: e.target.value })}
              placeholder="e.g. How a tiny lighthouse robot learns to guide ships through the fog"
            />
          </>
        )}

        {input.mode === 'text' && (
          <>
            <Label htmlFor="text" hint={`${words(input.text)} words · ~${estimateTokens(input.text)} tokens`}>
              Script, notes or article text
            </Label>
            <textarea id="text" rows={7} className={inputCls} value={input.text} onChange={(e) => onChange({ text: e.target.value })} placeholder="Paste any text. The studio picks the key sentences and splits them into scenes." />
          </>
        )}

        {input.mode === 'url' && (
          <>
            <Label htmlFor="url">Article or page URL</Label>
            <div className="flex gap-2">
              <input id="url" type="url" className={inputCls} value={input.url} onChange={(e) => onChange({ url: e.target.value })} placeholder="https://…" />
              <Button onClick={fetchUrl} disabled={state.busy || !/^https?:\/\/.+\..+/.test(input.url.trim())} aria-label="Extract article text">
                {state.busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                Extract
              </Button>
            </div>
            {state.error && (
              <p className="mt-2 flex gap-1.5 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-200">
                <AlertTriangle size={14} className="mt-px shrink-0" />
                {state.error}
              </p>
            )}
            {state.via && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-300">
                <CheckCircle2 size={14} /> Extracted via {state.via}. Edit below if needed.
              </p>
            )}
            <div className="mt-3">
              <Label htmlFor="url-title">Title</Label>
              <input id="url-title" className={inputCls} value={input.urlTitle} onChange={(e) => onChange({ urlTitle: e.target.value })} placeholder="Article title" />
            </div>
            <div className="mt-3">
              <Label htmlFor="url-text" hint={`${words(input.urlText)} words`}>
                Article text {state.error ? '(paste manually)' : '(extracted or pasted)'}
              </Label>
              <textarea id="url-text" rows={6} className={inputCls} value={input.urlText} onChange={(e) => onChange({ urlText: e.target.value })} placeholder="If the site blocks extraction (CORS, paywall), paste the article text here." />
            </div>
            <p className="mt-2 flex items-start gap-1.5 text-xs text-zinc-500">
              <Globe size={13} className="mt-0.5 shrink-0" /> Order: your proxy → r.jina.ai reader → direct fetch → manual paste.
            </p>
          </>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="lang">Narration language</Label>
          <select id="lang" className={inputCls} value={input.language} onChange={(e) => onChange({ language: e.target.value })}>
            {LANGS.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="aud">Audience</Label>
          <input id="aud" className={inputCls} value={input.audience} onChange={(e) => onChange({ audience: e.target.value })} placeholder="general" />
        </div>
      </div>
      {input.mode !== 'topic' && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-zinc-500">
          <FileText size={13} /> Demo mode keeps narration in the source language; live mode writes in the chosen one.
        </p>
      )}
    </Panel>
  );
}
