import type { ProjectSettings, ReferenceImage, Scene, Shot, StyleId, Storyboard } from './types';
import { STYLES, buildScenePrompt, type Beat } from './styles';
import { QUALITY } from './quality';

/** Середній темп закадрового тексту (слів/сек). EN ≈ 2.5, UK/FR ≈ 2.2. */
export const WORDS_PER_SECOND = 2.3;

export interface TimingPlan {
  count: number;
  durations: number[];
  starts: number[];
  beats: Beat[];
  wordBudgets: number[];
}

/** Ділить загальну тривалість на сцени в межах [min, max], сума рівно = total. Крок 0.5с. */
export function planTiming(total: number, min: number, max: number): TimingPlan {
  const lo = Math.max(1, Math.min(min, max));
  const hi = Math.max(lo, max);
  const target = (lo + hi) / 2;
  let count = Math.max(1, Math.round(total / target));
  // гарантуємо, що total / count вміщається в [lo, hi]
  while (count > 1 && total / count < lo) count--;
  while (total / count > hi) count++;

  const halfSteps = Math.round(total * 2);
  const base = Math.floor(halfSteps / count);
  let rest = halfSteps - base * count;
  const durations: number[] = [];
  for (let i = 0; i < count; i++) {
    // залишок віддаємо першій і кульмінаційним сценам — hook і climax довші
    const extra = rest > 0 ? 1 : 0;
    rest -= extra;
    durations.push((base + extra) / 2);
  }
  const beats = beatsFor(count);
  // кульмінація трохи довша, якщо діапазон дозволяє
  const ci = beats.indexOf('climax');
  const ri = beats.indexOf('context');
  if (ci > -1 && ri > -1 && durations[ci] + 0.5 <= hi && durations[ri] - 0.5 >= lo) {
    durations[ci] += 0.5;
    durations[ri] -= 0.5;
  }
  const starts: number[] = [];
  let t = 0;
  for (const d of durations) {
    starts.push(Math.round(t * 10) / 10);
    t += d;
  }
  return { count, durations, starts, beats, wordBudgets: durations.map((d) => Math.max(4, Math.floor(d * WORDS_PER_SECOND))) };
}

export function beatsFor(n: number): Beat[] {
  if (n === 1) return ['hook'];
  if (n === 2) return ['hook', 'resolution'];
  if (n === 3) return ['hook', 'development', 'resolution'];
  if (n === 4) return ['hook', 'context', 'climax', 'resolution'];
  const mid = n - 4; // між context і climax
  const middle: Beat[] = [];
  for (let i = 0; i < mid; i++) middle.push(i === mid - 1 && mid >= 2 ? 'turn' : 'development');
  return ['hook', 'context', ...middle, 'climax', 'resolution'];
}

export function shotFor(styleId: StyleId, beat: Beat, index: number, sameBeatOrdinal: number): Shot {
  const s = STYLES[styleId];
  if (beat === 'development' && sameBeatOrdinal > 0) return s.variations[(sameBeatOrdinal - 1 + index) % s.variations.length];
  return s.shots[beat];
}

export function uid() {
  return Math.random().toString(36).slice(2, 10);
}

/** Перебудовує промти (крім вручну відредагованих) під поточний стиль/якість/картинку. */
export function rebuildPrompts(
  sb: Storyboard,
  settings: ProjectSettings,
  ref: ReferenceImage | null,
  opts: { force?: boolean; restyleShots?: boolean } = {},
): Storyboard {
  const q = QUALITY[settings.qualityId];
  const ordinals: Record<string, number> = {};
  const scenes: Scene[] = [];
  sb.scenes.forEach((sc, i) => {
    const ord = ordinals[sc.beat] ?? 0;
    ordinals[sc.beat] = ord + 1;
    const shot = opts.restyleShots ? shotFor(settings.styleId, sc.beat as Beat, i, ord) : sc.shot;
    const next: Scene = { ...sc, index: i, shot };
    if (!sc.promptEdited || opts.force) {
      const built = buildScenePrompt(settings.styleId, next, {
        quality: q,
        aspect: settings.aspect,
        ref,
        storyTitle: sb.title,
        sceneCount: sb.scenes.length,
        prev: scenes[i - 1],
      });
      next.prompt = built.prompt;
      next.negative = built.negative;
      next.promptEdited = false;
    }
    scenes.push(next);
  });
  return { ...sb, scenes };
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?…])\s+(?=[A-ZА-ЯЇІЄҐÀ-Ý"«])/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function capWords(text: string, n: number) {
  const w = text.split(/\s+/).filter(Boolean);
  if (w.length <= n) return text.trim();
  return w.slice(0, n).join(' ').replace(/[,;:]$/, '') + '…';
}

/**
 * Локальний re-time: змінює кількість/тривалість сцен під нові налаштування, НЕ викликаючи LLM.
 * Менше сцен → зливаємо сусідні; більше → ділимо найдовші за реченнями.
 */
export function retime(sb: Storyboard, settings: ProjectSettings, ref: ReferenceImage | null): Storyboard {
  const plan = planTiming(settings.totalSeconds, settings.sceneMin, settings.sceneMax);
  let scenes = sb.scenes.map((s) => ({ ...s }));
  while (scenes.length > plan.count && scenes.length > 1) {
    // зливаємо пару з найкоротшим сумарним текстом (не чіпаємо першу та останню, якщо можна)
    let best = 1;
    let bestLen = Infinity;
    for (let i = 1; i < scenes.length - 1; i++) {
      const len = scenes[i].narration.length + (scenes[i + 1]?.narration.length ?? 0);
      if (i + 1 < scenes.length - 1 && len < bestLen) {
        bestLen = len;
        best = i;
      }
    }
    if (bestLen === Infinity) best = Math.max(0, scenes.length - 2);
    const a = scenes[best];
    const b = scenes[best + 1];
    scenes.splice(best, 2, {
      ...a,
      title: a.title,
      narration: `${a.narration} ${b.narration}`.trim(),
      visual: `${a.visual.replace(/[.\s]+$/, '')}; then ${b.visual.charAt(0).toLowerCase()}${b.visual.slice(1)}`,
      promptEdited: false,
    });
  }
  while (scenes.length < plan.count) {
    let li = 0;
    scenes.forEach((s, i) => {
      if (s.narration.length > scenes[li].narration.length) li = i;
    });
    const s = scenes[li];
    const sents = splitSentences(s.narration);
    const half = Math.max(1, Math.ceil(sents.length / 2));
    const n1 = sents.length > 1 ? sents.slice(0, half).join(' ') : capWords(s.narration, Math.ceil(s.narration.split(/\s+/).length / 2));
    const n2 = sents.length > 1 ? sents.slice(half).join(' ') : s.narration.split(/\s+/).slice(Math.ceil(s.narration.split(/\s+/).length / 2)).join(' ');
    scenes.splice(li, 1, { ...s, narration: n1, promptEdited: false }, {
      ...s,
      id: uid(),
      title: `${s.title} (cont.)`,
      narration: n2 || s.narration,
      visual: `Continuation: a closer, more detailed angle on the same moment, ${s.visual.charAt(0).toLowerCase()}${s.visual.slice(1)}`,
      promptEdited: false,
    });
  }
  scenes = scenes.map((s, i) => ({
    ...s,
    index: i,
    beat: plan.beats[i],
    start: plan.starts[i],
    duration: plan.durations[i],
    status: 'idle',
    progress: 0,
    resultUrl: undefined,
  }));
  return rebuildPrompts({ ...sb, scenes }, settings, ref, { restyleShots: true });
}
