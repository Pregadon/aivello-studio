import type { ProjectInput, ProjectSettings, ReferenceImage, Scene, Storyboard, StyleId } from './types';
import type { Beat } from './styles';
import { capWords, planTiming, rebuildPrompts, shotFor, splitSentences, uid } from './storyboard';

/**
 * Demo/Mock-сценарист: детермінований, без мережі. Дає реалістичний storyboard,
 * щоб застосунок повністю працював без API-ключа.
 */

const STOP = new Set(
  `a an the and or but if of to in on at for with from by as is are was were be been being it its this that these those
  there their they them he she his her we our you your i me my not no so than then too very can will would could should
  about into over under after before more most such also just only other some any each which who whom what when where why how
  has have had do does did up out new one two three many much like make made use used using said says may might
  і й та або але що як це цей ця ці той та ті в у на до з із за від по для про при не ні так також вже ще був була було були є
  le la les un une des et ou de du en dans sur pour par avec est sont qui que ce cette ces au aux il elle ils elles nous vous`
    .split(/\s+/)
    .filter(Boolean),
);

export function keywords(text: string, n = 8): string[] {
  const freq = new Map<string, number>();
  const words = text.toLowerCase().match(/[\p{L}][\p{L}\-']{2,}/gu) ?? [];
  for (const w of words) if (!STOP.has(w)) freq.set(w, (freq.get(w) ?? 0) + 1);
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, n)
    .map(([w]) => w);
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

const pick = <T,>(arr: T[], seed: number) => arr[seed % arr.length];

// Голос оповідача під стиль (для режиму "тема")
const TOPIC_LINES: Record<StyleId, Record<Beat, string[]>> = {
  pixar3d: {
    hook: ['Meet {S}. It has no idea today will change everything.', 'Everyone walks past {S}. Nobody notices it. Yet.'],
    context: ['Every day looks the same in this little world of {S}.', 'Here, {S} has one job, and it does it with all its heart.'],
    development: ['But {S} wants something more, and that means trying something new.', 'Step by step, {S} figures out how things really work.'],
    turn: ['Then — uh-oh. Something goes very, very wrong.', 'Just when it seems easy, the plan falls apart.'],
    climax: ['Now it is all or nothing. {S} takes the leap!', 'With everything on the line, {S} finally shines.'],
    resolution: ['And that is how {S} made the whole world a little brighter.', 'Small hero, big heart. The end — or maybe the beginning.'],
  },
  documentary: {
    hook: ['{S} shapes more of our daily lives than most of us realise.', 'It starts quietly, often unnoticed: {S}.'],
    context: ['To understand {S}, we first need to see where it happens and who it affects.', 'The setting is ordinary. The implications are not.'],
    development: ['Up close, the process behind {S} is precise and surprisingly human.', 'Those who work with {S} every day describe a steady, deliberate routine.'],
    turn: ['But the data points to a less comfortable reality.', 'Not everyone agrees on what {S} really means.'],
    climax: ['This is the moment where {S} stops being abstract and becomes personal.', 'The evidence is now hard to ignore.'],
    resolution: ['What happens next with {S} depends on choices still being made.', 'The story of {S} is still being written.'],
  },
  scifi: {
    hook: ['In a distant future, {S} is the last thing humanity still believes in.', 'The signal came from beyond the edge of the map: {S}.'],
    context: ['The colony was built around {S}. Every light, every breath depends on it.', 'Megastructures stretch to the horizon, all serving {S}.'],
    development: ['Deep inside the core, engineers study what {S} truly is.', 'The deeper they look, the stranger {S} becomes.'],
    turn: ['Then the readings change. Something inside {S} is awake.', 'The system flickers. For the first time, {S} fails.'],
    climax: ['One choice remains: control {S}, or let it reshape everything.', 'Light floods the horizon as {S} reveals its purpose.'],
    resolution: ['A new dawn rises over a world changed by {S}.', 'And the stars, for once, seem a little closer.'],
  },
  editorial2d: {
    hook: ['Ever wondered how {S} actually works? Let’s break it down.', '{S} in under a minute. Ready?'],
    context: ['First, the big picture: {S} connects a few simple parts.', 'Think of {S} as a system with inputs and outputs.'],
    development: ['Here is the key step: one part feeds the next.', 'Now compare the two options side by side.'],
    turn: ['But here is the catch most people miss.', 'Plot twist: the obvious answer is not the right one.'],
    climax: ['Put it all together and {S} suddenly makes sense.', 'This one diagram explains {S}.'],
    resolution: ['So next time you hear about {S}, you will know exactly what it means.', 'That is {S} — simple, once you see it.'],
  },
  archival: {
    hook: ['It was a different time, and {S} was the talk of the town.', 'The footage is faded now, but the memory of {S} remains.'],
    context: ['In those years, life moved slower, and {S} was part of every street.', 'Families gathered, and {S} was always somewhere in the frame.'],
    development: ['Men and women worked long hours to make {S} possible.', 'Week after week, {S} became part of the routine.'],
    turn: ['Then, almost overnight, everything began to change.', 'Few at the time understood what was coming.'],
    climax: ['On that day, crowds gathered to witness {S} with their own eyes.', 'It was the moment {S} entered history.'],
    resolution: ['Decades later, {S} lives on in these flickering frames.', 'The film ends here. The story of {S} does not.'],
  },
};

const TOPIC_VISUAL: Record<Beat, string[]> = {
  hook: ['{H} revealed for the first time, small against a vast atmospheric world, curiosity in every movement', 'An intriguing close detail of {H} that hints at a bigger story, then the full figure is revealed'],
  context: ['{H} in its everyday world: the place where the story happens, its routine and surroundings', 'Wide view of the world of {H}, showing the scale of the challenge ahead'],
  development: ['{H} makes a first determined attempt to {A}; it does not quite work yet', '{H} studies the problem up close, testing, adjusting, trying again', 'A small win: {H} gets one step closer to the goal'],
  turn: ['Things go wrong for {H}: an obstacle appears and the mood darkens', 'A sudden setback forces {H} to stop and rethink'],
  climax: ['The decisive moment: {H} gives everything to {A}, full intensity', '{H} at the peak of the story, succeeding against the odds'],
  resolution: ['{H} after the change, a calm wide view of a world made a little better', 'Quiet final image of {H}, the journey complete, looking toward what comes next'],
};

const LEAD: Record<Beat, string> = {
  hook: 'Opening image that shows',
  context: 'Establishing the setting around',
  development: 'A concrete on-screen moment showing',
  turn: 'A visible shift in mood revealing',
  climax: 'The decisive image of',
  resolution: 'Closing image reflecting on',
};

const sentenceCase = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const TITLE: Record<Beat, string[]> = {
  hook: ['Cold open', 'The hook', 'First glimpse'],
  context: ['The world', 'Setting the scene', 'Big picture'],
  development: ['How it works', 'Up close', 'In practice', 'Going deeper'],
  turn: ['The twist', 'Complication', 'Turning point'],
  climax: ['The moment', 'Peak', 'Revelation'],
  resolution: ['Aftermath', 'Closing image', 'What it means'],
};

function fill(t: string, map: Record<string, string>) {
  return t.replace(/\{(\w+)\}/g, (_, k) => map[k] ?? '');
}

const CONNECTOR = /\s+(?:who|that|which|where|when|whose|learns?|tries|discovers?|finds?|becomes?|is|are|was|were|with|in|on|at|through|to|from|how|why)\b|[,:;—–-]\s/i;

/** Тема -> герой ("the tiny lighthouse robot") + дія ("learns to guide lost ships home through the fog"). */
export function parseTopic(topic: string): { hero: string; action: string } {
  const t = topic.trim().replace(/[.!?]+$/, '');
  const q = t.match(/^(how|why|what|when|where)\s+(?:do|does|did|is|are|can)?\s*(.+)$/i);
  if (q) {
    const w = q[2].split(/\s+/);
    const verb = w.length >= 3 ? w.pop()! : '';
    return { hero: `the ${w.join(' ').replace(/^(a|an|the)\s+/i, '')}`, action: verb ? `${verb}` : 'reveal how it works' };
  }
  const m = t.match(CONNECTOR);
  const head = (m && m.index! > 2 ? t.slice(0, m.index) : capWords(t, 5)).trim();
  let action = m && m.index! > 2 ? t.slice(m.index!).replace(/^\s*(?:who|that|which|,|:|;|—|–|-)\s*/i, '').trim() : '';
  const hero = head.replace(/^(a|an|the|one)\s+/i, '');
  return { hero: `the ${hero.charAt(0).toLowerCase()}${hero.slice(1)}`, action };
}

export function sourceText(input: ProjectInput): string {
  if (input.mode === 'topic') return input.topic.trim();
  if (input.mode === 'text') return input.text.trim();
  return input.urlText.trim();
}

export function sourceTitle(input: ProjectInput): string {
  if (input.mode === 'url' && input.urlTitle) return input.urlTitle;
  const src = sourceText(input);
  if (input.mode === 'topic') {
    const { hero } = parseTopic(src);
    return hero.replace(/^the /, 'The ').replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 80);
  }
  return capWords(splitSentences(src)[0] ?? 'Untitled story', 8);
}

export function mockStoryboard(
  input: ProjectInput,
  settings: ProjectSettings,
  ref: ReferenceImage | null,
): Storyboard {
  const plan = planTiming(settings.totalSeconds, settings.sceneMin, settings.sceneMax);
  const src = sourceText(input);
  const seed = hash(src + settings.styleId);
  const kw = keywords(src + ' ' + (ref?.note ?? ''), 10);
  const parsed = input.mode === 'topic' ? parseTopic(input.topic) : null;
  const subject = parsed ? parsed.hero : kw.slice(0, 2).join(' and ') || 'the subject';
  const action = parsed?.action || 'face the challenge';
  const sents = input.mode === 'topic' ? [] : splitSentences(src).filter((s) => s.split(/\s+/).length >= 4);

  // Вибираємо найінформативніші речення (щільність ключових слів), зберігаючи порядок
  const scored = sents.map((s, i) => ({
    s,
    i,
    score: kw.reduce((acc, k) => acc + (s.toLowerCase().includes(k) ? 1 : 0), 0) + (i === 0 ? 1.5 : 0),
  }));
  const chosen = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, plan.count)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s);

  const ordinals: Record<string, number> = {};
  const scenes: Scene[] = plan.beats.map((beat, i) => {
    const ord = ordinals[beat] ?? 0;
    ordinals[beat] = ord + 1;
    const local = chosen[i] ? keywords(chosen[i], 3) : [];
    const K1 = local[0] ?? kw[i % Math.max(1, kw.length)] ?? subject;
    const K2 = local[1] ?? kw[(i + 1) % Math.max(1, kw.length)] ?? 'its surroundings';
    let narration: string;
    if (chosen[i]) narration = capWords(chosen[i], plan.wordBudgets[i] + 2);
    else {
      // беремо варіант, що вміщається в бюджет слів; інакше — найкоротший (без обрізання)
      const variants = TOPIC_LINES[settings.styleId][beat].map((t) => sentenceCase(fill(t, { S: subject })));
      const ordered = [...variants.slice((seed + i) % variants.length), ...variants.slice(0, (seed + i) % variants.length)];
      const wc = (t: string) => t.split(/\s+/).length;
      narration = ordered.find((t) => wc(t) <= plan.wordBudgets[i] + 2) ?? [...variants].sort((a, b) => wc(a) - wc(b))[0];
    }
    let visual = parsed
      ? sentenceCase(fill(pick(TOPIC_VISUAL[beat], seed + i * 7), { H: subject, A: action }))
      : `${LEAD[beat]}: ${capWords(chosen[i] ?? `${K1} and ${K2}`, 16).replace(/[.…]+$/, '')}`;
    if (ref && (beat === 'hook' || beat === 'climax' || beat === 'resolution' || ref.role !== 'character')) {
      visual += `, featuring ${ref.note.trim() || (ref.role === 'character' ? 'the main character' : ref.role === 'object' ? 'the hero object' : 'the reference location')}`;
    } else if (ref && ref.role === 'character') {
      visual += ', the main character present in frame';
    }
    return {
      id: uid(),
      index: i,
      start: plan.starts[i],
      duration: plan.durations[i],
      beat,
      title: pick(TITLE[beat], seed + ord),
      narration,
      visual,
      shot: shotFor(settings.styleId, beat, i, ord),
      prompt: '',
      negative: '',
      promptEdited: false,
      status: 'idle',
      progress: 0,
    };
  });

  const title = sourceTitle(input);
  const sb: Storyboard = {
    title,
    logline: `About ${capWords(subject, 10)}`,
    scenes,
    source: 'mock',
    createdAt: Date.now(),
  };
  return rebuildPrompts(sb, settings, ref);
}
