import type { OpenRouterConfig, ProjectInput, ProjectSettings, ReferenceImage, Scene, Storyboard } from '../core/types';
import { STYLES, type Beat } from '../core/styles';
import { QUALITY } from '../core/quality';
import { planTiming, rebuildPrompts, shotFor, uid, type TimingPlan } from '../core/storyboard';
import { sourceText, sourceTitle } from '../core/mock';

export const MODEL_PRESETS: { id: string; label: string; in: number; out: number; vision: boolean }[] = [
  { id: 'google/gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (cheapest Gemini, vision)', in: 1.5, out: 7.5, vision: true },
  { id: 'google/gemini-4-neon', label: 'Gemini 4 Neon (balanced, vision)', in: 3, out: 15, vision: true },
  { id: 'google/gemini-4-carbon', label: 'Gemini 4 Carbon (strongest Gemini, vision)', in: 4, out: 20, vision: true },
];
export const DEFAULT_MODEL = MODEL_PRESETS[0];
/** Моделі, які OpenRouter уже прибрав: збережений вибір із них мігрує на дефолт. */
export const RETIRED_MODELS = new Set([
  'google/gemini-2.5-flash',
  'openai/gpt-4o-mini',
  'anthropic/claude-sonnet-4.5',
  'meta-llama/llama-3.3-70b-instruct',
]);
// Ціни — орієнтир. Кнопка "Refresh prices" бере актуальні з публічного /models (безкоштовний запит).

const MAX_SOURCE_CHARS = 12000;

export function buildUserPrompt(input: ProjectInput, settings: ProjectSettings, plan: TimingPlan, ref: ReferenceImage | null) {
  const q = QUALITY[settings.qualityId];
  const style = STYLES[settings.styleId];
  const src = sourceText(input).slice(0, MAX_SOURCE_CHARS);
  const timing = plan.durations
    .map((d, i) => `  ${i + 1}. beat=${plan.beats[i]}, duration=${d}s, narration ≤ ${plan.wordBudgets[i]} words`)
    .join('\n');
  return `SOURCE (${input.mode === 'url' ? `article from ${input.url}` : input.mode}):
"""
${src}
"""

TARGET
- Total length: ${settings.totalSeconds}s, exactly ${plan.count} scenes with this timing plan:
${timing}
- Aspect ratio: ${settings.aspect}. Render tier: ${q.label}.
- Narration language: ${input.language || 'English'}. Audience: ${input.audience || 'general'}.
- Narrator voice: ${style.narrationVoice}.
${ref ? `- Reference image attached (${ref.role}): ${ref.note || 'see image'}. The ${ref.role} must appear consistently and be described in "visual" where present.` : '- No reference image.'}

COMPOSITION RULES FOR THIS STYLE
${style.composition.map((r) => `- ${r}`).join('\n')}

Return ONLY valid JSON:
{"title": string, "logline": string, "scenes": [{"title": string, "beat": string, "narration": string, "visual": string, "shot": {"type": string, "camera": string, "lens": string}}]}
"visual" is written in English (it feeds video models). Exactly ${plan.count} scenes, in order.`;
}

export interface LlmResult {
  storyboard: Storyboard;
  usage: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
}

function endpoint(cfg: OpenRouterConfig) {
  if (cfg.proxyUrl) return `${cfg.proxyUrl.replace(/\/$/, '')}/openrouter/chat/completions`;
  return `${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;
}

/** ПЛАТНИЙ виклик. Викликається тільки після підтвердження в ConfirmDialog. */
export async function generateStoryboardLLM(
  cfg: OpenRouterConfig,
  input: ProjectInput,
  settings: ProjectSettings,
  ref: ReferenceImage | null,
  sendImage: boolean,
  signal?: AbortSignal,
): Promise<LlmResult> {
  const plan = planTiming(settings.totalSeconds, settings.sceneMin, settings.sceneMax);
  const style = STYLES[settings.styleId];
  const userText = buildUserPrompt(input, settings, plan, ref);
  const userContent: unknown =
    ref && sendImage
      ? [
          { type: 'text', text: userText },
          { type: 'image_url', image_url: { url: ref.dataUrl } },
        ]
      : userText;

  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Title': 'StoryForge Studio' };
  if (!cfg.proxyUrl) headers.Authorization = `Bearer ${cfg.apiKey}`;
  try {
    headers['HTTP-Referer'] = location.origin;
  } catch {
    /* ignore */
  }

  const res = await fetch(endpoint(cfg), {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: cfg.model,
      messages: [
        { role: 'system', content: style.systemPrompt },
        { role: 'user', content: userContent },
      ],
      temperature: 0.8,
      max_tokens: 400 + plan.count * 260,
      response_format: { type: 'json_object' },
      usage: { include: true },
    }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`OpenRouter ${res.status}: ${t.slice(0, 300)}`);
  }
  const json = await res.json();
  const raw: string = json?.choices?.[0]?.message?.content ?? '';
  const parsed = parseJson(raw);
  const scenesRaw: any[] = Array.isArray(parsed?.scenes) ? parsed.scenes : [];
  if (!scenesRaw.length) throw new Error('Model returned no scenes. Try another model or Demo mode.');

  const ordinals: Record<string, number> = {};
  const scenes: Scene[] = plan.beats.map((beat: Beat, i) => {
    const r = scenesRaw[i] ?? scenesRaw[scenesRaw.length - 1];
    const ord = ordinals[beat] ?? 0;
    ordinals[beat] = ord + 1;
    const fallbackShot = shotFor(settings.styleId, beat, i, ord);
    return {
      id: uid(),
      index: i,
      start: plan.starts[i],
      duration: plan.durations[i],
      beat,
      title: String(r?.title ?? `Scene ${i + 1}`),
      narration: String(r?.narration ?? ''),
      visual: String(r?.visual ?? ''),
      shot: {
        type: String(r?.shot?.type ?? fallbackShot.type),
        camera: String(r?.shot?.camera ?? fallbackShot.camera),
        lens: String(r?.shot?.lens ?? fallbackShot.lens),
      },
      prompt: '',
      negative: '',
      promptEdited: false,
      status: 'idle',
      progress: 0,
    };
  });
  const sb: Storyboard = {
    title: String(parsed?.title ?? sourceTitle(input)),
    logline: String(parsed?.logline ?? ''),
    scenes,
    source: 'openrouter',
    createdAt: Date.now(),
  };
  return { storyboard: rebuildPrompts(sb, settings, ref), usage: json?.usage ?? {} };
}

function parseJson(raw: string): any {
  try {
    return JSON.parse(raw);
  } catch {
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {
        /* fallthrough */
      }
    }
    throw new Error('Could not parse JSON from model output.');
  }
}

/** Безкоштовний публічний endpoint зі списком моделей і цін (USD за токен). */
export async function fetchModelPrice(baseUrl: string, model: string) {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/models`);
  if (!res.ok) throw new Error(`models ${res.status}`);
  const json = await res.json();
  const m = (json?.data ?? []).find((x: any) => x.id === model);
  if (!m) throw new Error(`Model ${model} not found`);
  return {
    inPerM: Number(m.pricing?.prompt ?? 0) * 1_000_000,
    outPerM: Number(m.pricing?.completion ?? 0) * 1_000_000,
    vision: (m.architecture?.input_modalities ?? []).includes('image'),
  };
}

export type ModelCheck = { id: string; inPerM: number; outPerM: number; vision: boolean; replaced: boolean };

/**
 * Перевіряє, що модель ще є в публічному /models (безкоштовно).
 * Якщо зникла: дефолт, інакше найдешевша Gemini з vision, інакше перша модель з vision.
 */
export async function ensureModelAvailable(baseUrl: string, model: string): Promise<ModelCheck | null> {
  let list: any[];
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/models`);
    if (!res.ok) return null;
    list = (await res.json())?.data ?? [];
  } catch {
    return null; // офлайн / CORS: нічого не міняємо
  }
  if (!list.length) return null;
  const info = (m: any, replaced: boolean): ModelCheck => ({
    id: m.id,
    inPerM: Number(m.pricing?.prompt ?? 0) * 1_000_000,
    outPerM: Number(m.pricing?.completion ?? 0) * 1_000_000,
    vision: (m.architecture?.input_modalities ?? []).includes('image'),
    replaced,
  });
  const hit = list.find((m) => m.id === model);
  if (hit) return info(hit, false);
  const vision = (m: any) => (m.architecture?.input_modalities ?? []).includes('image');
  const price = (m: any) => Number(m.pricing?.prompt ?? 0) + Number(m.pricing?.completion ?? 0);
  const real = list.filter((m) => !String(m.id).startsWith('~') && !String(m.id).endsWith(':batch') && !String(m.id).endsWith(':free') && price(m) > 0);
  const pick =
    MODEL_PRESETS.map((p) => real.find((m) => m.id === p.id)).find(Boolean) ??
    real.filter((m) => String(m.id).startsWith('google/gemini') && vision(m)).sort((a, b) => price(a) - price(b))[0] ??
    real.filter(vision).sort((a, b) => price(a) - price(b))[0];
  return pick ? info(pick, true) : null;
}
