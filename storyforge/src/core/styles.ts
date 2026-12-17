import type { AspectRatio, ReferenceImage, Scene, Shot, StyleId } from './types';
import { QUALITY, type QualityPreset } from './quality';

export type Beat = 'hook' | 'context' | 'development' | 'turn' | 'climax' | 'resolution';

export interface PromptContext {
  quality: QualityPreset;
  aspect: AspectRatio;
  ref: ReferenceImage | null;
  storyTitle: string;
  sceneCount: number;
  prev?: Scene; // для continuity
}

export interface BuiltPrompt {
  prompt: string;
  negative: string;
}

export interface StyleDef {
  id: StyleId;
  name: string;
  short: string;
  tagline: string;
  accent: string; // hex — акцент UI змінюється разом зі стилем
  swatches: string[];
  composition: string[]; // правила композиції (показуються в UI і йдуть у system prompt)
  narrationVoice: string;
  shots: Record<Beat, Shot>;
  variations: Shot[]; // ротація для повторюваних beat-ів
  systemPrompt: string; // для LLM-сценариста
  negative: string;
  build: (scene: Scene, ctx: PromptContext) => BuiltPrompt;
}

// ---------- helpers ----------
const sentence = (s: string) => s.trim().replace(/\s+/g, ' ').replace(/[.;,\s]+$/, '');
const join = (parts: (string | false | undefined | null)[], sep = ' ') =>
  parts.filter(Boolean).join(sep).replace(/\s+([.,;])/g, '$1');

function section(label: string, body: string, detail: number) {
  // detail 1 => без міток (компактний абзац), 2-3 => марковані секції
  return detail === 1 ? `${body}.` : `[${label}] ${body}.`;
}

function trimWords(text: string, budget: number) {
  const words = text.split(/\s+/);
  if (words.length <= budget * 1.6) return text; // мітки секцій не рахуємо суворо
  return words.slice(0, Math.round(budget * 1.6)).join(' ') + '…';
}

function framing(aspect: AspectRatio) {
  if (aspect === '9:16') return 'vertical 9:16 framing, subject centred in the upper two-thirds, safe zone for captions at the bottom';
  if (aspect === '1:1') return 'square 1:1 framing, centred symmetrical composition';
  return 'widescreen 16:9 framing, rule-of-thirds placement';
}

function refLine(ref: ReferenceImage | null, mode: string) {
  if (!ref) return '';
  const what = ref.note.trim() || (ref.role === 'character' ? 'the main character' : ref.role === 'object' ? 'the key object' : 'the location');
  const role = ref.role === 'character' ? 'Main character' : ref.role === 'object' ? 'Hero object' : 'Location';
  return `${role} must match the attached reference image (${what}), ${mode}; keep identity, proportions, colours and key details consistent across every shot`;
}

function continuity(ctx: PromptContext, scene: Scene) {
  if (ctx.quality.detail < 3 || !ctx.prev) return '';
  return `follows scene ${scene.index} ("${ctx.prev.title}"), match screen direction, lighting and wardrobe`;
}

function timing(scene: Scene, q: QualityPreset) {
  return `${scene.duration}s shot, ${q.fps} fps`;
}

// ---------- 1. Pixar-like 3D animation ----------
const pixar3d: StyleDef = {
  id: 'pixar3d',
  name: 'Vibrant 3D Animation',
  short: '3D Animated',
  tagline: 'Feature-animation look: juicy colour, expressive faces, soft volumetric light.',
  accent: '#ff8a3d',
  swatches: ['#ff8a3d', '#ffd23f', '#3ec1d3'],
  composition: [
    'Character performance first: every shot has a clear emotion readable from the face and silhouette.',
    'Strong silhouettes and shape language: round = friendly, angular = threat.',
    'Saturated complementary palette; warm key vs cool fill.',
    'Shallow depth of field to isolate the character; background slightly stylised.',
    'Squash & stretch, anticipation and follow-through in motion.',
  ],
  narrationVoice: 'warm, playful storyteller, short vivid sentences, gentle humour',
  shots: {
    hook: { type: 'wide establishing shot', camera: 'sweeping crane down into the scene', lens: '24mm' },
    context: { type: 'medium shot', camera: 'slow dolly-in', lens: '35mm' },
    development: { type: 'medium close-up', camera: 'gentle tracking alongside the character', lens: '50mm' },
    turn: { type: 'dutch-angle medium shot', camera: 'quick push-in', lens: '35mm' },
    climax: { type: 'dynamic low-angle hero shot', camera: 'orbiting 180° around the character', lens: '28mm' },
    resolution: { type: 'wide shot', camera: 'slow pull-back and crane up', lens: '24mm' },
  },
  variations: [
    { type: 'over-the-shoulder shot', camera: 'subtle handheld-feel float', lens: '50mm' },
    { type: 'close-up on the face', camera: 'static with micro push-in', lens: '85mm' },
    { type: 'insert shot of hands and object', camera: 'slow tilt', lens: '65mm macro' },
  ],
  systemPrompt: `You are a story artist at a top feature-animation studio. You turn source material into a storyboard for a short 3D animated film.
Rules:
- Find or invent an appealing main character (it may be an anthropomorphised object or concept) and give it a clear want.
- Every scene is driven by a visible emotion and a physical action, never by abstract explanation.
- Narration: warm, playful, short vivid sentences; respect the word budget per scene exactly.
- Visual descriptions focus on character acting (facial expression, gesture, posture), shape language and colour mood.
- Keep the same character design, outfit and colours in every scene.
- No camera or render jargon in "visual"; put shot info into "shot".`,
  negative:
    'photorealistic skin, uncanny valley, dead eyes, stiff pose, muddy colours, flat lighting, extra fingers, deformed face, text, watermark, logo',
  build(scene, ctx) {
    const q = ctx.quality;
    const d = q.detail;
    const parts = [
      section('Style', 'High-end 3D animated feature film still in motion, stylised appealing characters, rich saturated colour palette', d),
      section('Performance', sentence(scene.visual) + ', expressive face and clear readable emotion, exaggerated yet believable acting', d),
      refLine(ctx.ref, 'translated into a stylised 3D animated character while staying instantly recognisable') && section('Character', refLine(ctx.ref, 'translated into a stylised 3D animated character while staying instantly recognisable'), d),
      section('Camera', `${scene.shot.type}, ${scene.shot.camera}, ${scene.shot.lens} lens, ${framing(ctx.aspect)}`, d),
      section('Lighting', d >= 2
        ? 'soft volumetric key light, warm rim light separating the silhouette, subsurface scattering on skin and soft materials, bounce light, gentle god rays'
        : 'soft warm key light and rim light', d),
      d >= 2 && section('Depth', 'shallow depth of field, creamy bokeh, layered foreground/midground/background', d),
      section('Motion', `${q.motion}, squash and stretch, anticipation and follow-through`, d),
      d >= 3 && section('Render', `path-traced global illumination, detailed fur/fabric/hair simulation, ${q.render}, ${q.resolution[ctx.aspect]}, ${timing(scene, q)}, ${q.shutter}`, d),
      d < 3 && section('Render', `${q.render}, ${q.resolution[ctx.aspect]}, ${timing(scene, q)}`, d),
      continuity(ctx, scene) && section('Continuity', continuity(ctx, scene), d),
    ];
    return { prompt: trimWords(join(parts, d === 1 ? ' ' : '\n'), q.promptWordBudget), negative: this.negative };
  },
};

// ---------- 2. Documentary ----------
const documentary: StyleDef = {
  id: 'documentary',
  name: 'Documentary · Docu-Cinema',
  short: 'Documentary',
  tagline: 'Real camera work, natural light, authentic detail. Journalistic credibility.',
  accent: '#d9b26f',
  swatches: ['#d9b26f', '#6b7f6a', '#2f3b45'],
  composition: [
    'Observe, don’t stage: subjects are caught mid-activity, never posing for the lens.',
    'Natural or practical light only; motivated sources (windows, lamps, sun).',
    'Authentic environment detail: textures, wear, real objects, true-to-life scale.',
    'Mix of observational handheld, steady tripod interviews-style framing and B-roll inserts.',
    'Neutral, honest colour grade; no fantasy or exaggerated saturation.',
  ],
  narrationVoice: 'calm, precise, journalistic narrator; concrete facts, measured pace',
  shots: {
    hook: { type: 'observational medium-wide shot', camera: 'handheld, slight natural sway, following the action', lens: '35mm' },
    context: { type: 'locked-off wide establishing shot', camera: 'static tripod, people move through frame', lens: '24mm' },
    development: { type: 'B-roll medium shot', camera: 'slow gimbal push', lens: '50mm' },
    turn: { type: 'tight close-up on hands / detail', camera: 'handheld, rack focus', lens: '85mm' },
    climax: { type: 'interview-style medium close-up', camera: 'static, eye level, subject slightly off-centre', lens: '50mm' },
    resolution: { type: 'aerial or high wide shot', camera: 'slow drone pull-away', lens: '24mm' },
  },
  variations: [
    { type: 'B-roll insert of environment detail', camera: 'static with shallow focus', lens: '100mm macro' },
    { type: 'walking follow shot from behind', camera: 'steadicam-style follow', lens: '28mm' },
    { type: 'archival-style still with slow parallax', camera: 'slow push-in', lens: '50mm' },
  ],
  systemPrompt: `You are a documentary director and researcher. You turn source material into a factual short documentary storyboard.
Rules:
- Stay faithful to the source; never invent facts, numbers, names or quotes. If something is uncertain, phrase it neutrally.
- Each scene shows a real, filmable situation: a place, a person at work, an object, a process, data shown on a real surface.
- Narration: calm, precise, journalistic; concrete facts; respect the word budget per scene exactly.
- Visual descriptions are observational: who/what is in frame, what they are doing, the environment and natural light source.
- Prefer B-roll that proves the narration (show, don't tell).
- No stylisation, no fantasy elements, no on-screen text inside "visual".`,
  negative:
    'cartoon, CGI look, 3D render, oversaturated, fantasy lighting, posed models, stock-photo smile, plastic skin, text, watermark, logo, lens flare overload',
  build(scene, ctx) {
    const q = ctx.quality;
    const d = q.detail;
    const parts = [
      section('Format', 'Documentary footage, cinéma vérité realism, shot on a cinema camera by an observational crew', d),
      section('Subject & action', sentence(scene.visual) + ', unposed, people unaware of the camera', d),
      refLine(ctx.ref, 'as a real-world subject exactly as in the reference photo, no stylisation') && section('Subject reference', refLine(ctx.ref, 'as a real-world subject exactly as in the reference photo, no stylisation'), d),
      section('Environment', d >= 2 ? 'authentic location with lived-in details, real textures and wear, true scale, background activity' : 'authentic real location', d),
      section('Camera', `${scene.shot.type}, ${scene.shot.camera}, ${scene.shot.lens} lens, ${framing(ctx.aspect)}`, d),
      section('Light', d >= 2 ? 'natural available light, motivated practical sources, soft window light, realistic contrast and shadows' : 'natural available light', d),
      d >= 2 && section('Look', 'neutral documentary colour grade, accurate skin tones, subtle film grain', d),
      d >= 3 && section('Technical', `large-sensor cinema camera, ${q.shutter}, slight handheld micro-shake where noted, ${q.render}, ${q.resolution[ctx.aspect]}, ${timing(scene, q)}`, d),
      d < 3 && section('Technical', `${q.render}, ${q.resolution[ctx.aspect]}, ${timing(scene, q)}`, d),
      d >= 2 && section('Sound cue', 'room tone and diegetic ambience, no music sting', d),
      continuity(ctx, scene) && section('Continuity', continuity(ctx, scene), d),
    ];
    return { prompt: trimWords(join(parts, d === 1 ? ' ' : '\n'), q.promptWordBudget), negative: this.negative };
  },
};

// ---------- 3. Cinematic Sci-Fi ----------
const scifi: StyleDef = {
  id: 'scifi',
  name: 'Cinematic Sci-Fi · Concept Art',
  short: 'Sci-Fi',
  tagline: 'Epic scale, atmospheric haze, hard light and futuristic production design.',
  accent: '#5ad1ff',
  swatches: ['#5ad1ff', '#7b5cff', '#0b1020'],
  composition: [
    'Sell scale: tiny human figures against massive structures or landscapes.',
    'Atmospheric perspective: haze, volumetric beams, particles in the air.',
    'Limited palette: teal/cyan vs. orange or magenta accent, deep blacks.',
    'Strong leading lines and symmetry for monumental shots.',
    'Futuristic but grounded production design: believable materials and wear.',
  ],
  narrationVoice: 'epic, contemplative narrator; sense of wonder and stakes',
  shots: {
    hook: { type: 'extreme wide establishing shot of a vast environment', camera: 'slow forward drift', lens: '18mm anamorphic' },
    context: { type: 'wide shot with tiny figure for scale', camera: 'slow lateral truck', lens: '24mm anamorphic' },
    development: { type: 'medium shot, silhouette against light', camera: 'slow push-in', lens: '40mm anamorphic' },
    turn: { type: 'close-up, face lit by screen or energy source', camera: 'static, subtle rack focus', lens: '75mm anamorphic' },
    climax: { type: 'epic low-angle wide shot', camera: 'rising crane with parallax through debris', lens: '24mm anamorphic' },
    resolution: { type: 'extreme wide shot at dawn/dusk', camera: 'very slow pull-back', lens: '18mm anamorphic' },
  },
  variations: [
    { type: 'insert shot of interface / technology detail', camera: 'macro slide', lens: '100mm macro' },
    { type: 'tracking shot alongside a vehicle', camera: 'fast parallel tracking', lens: '32mm anamorphic' },
    { type: 'symmetrical corridor shot', camera: 'steady dolly forward', lens: '24mm' },
  ],
  systemPrompt: `You are a sci-fi film director and concept artist. You turn source material into a cinematic science-fiction storyboard.
Rules:
- Translate the topic into a grounded speculative-future world; metaphors become physical places, machines or phenomena.
- Every scene communicates scale and atmosphere (haze, light beams, weather, particles).
- Narration: epic and contemplative, sense of wonder; respect the word budget per scene exactly.
- Visual descriptions focus on environment design, scale relationships, light sources and silhouettes.
- Keep production design consistent (materials, colour palette, technology) across scenes.`,
  negative:
    'cartoon, low-poly, cheap CGI, flat lighting, oversharpened, plastic materials, cluttered composition, text, watermark, logo',
  build(scene, ctx) {
    const q = ctx.quality;
    const d = q.detail;
    const parts = [
      section('Look', 'Cinematic science-fiction film frame, photoreal concept art, grounded futuristic production design', d),
      section('Scene', sentence(scene.visual) + ', monumental sense of scale', d),
      refLine(ctx.ref, 'rendered as a photoreal sci-fi concept-art version') && section('Reference', refLine(ctx.ref, 'rendered as a photoreal sci-fi concept-art version'), d),
      section('Camera', `${scene.shot.type}, ${scene.shot.camera}, ${scene.shot.lens} lens, ${framing(ctx.aspect)}`, d),
      section('Atmosphere', d >= 2 ? 'volumetric haze, light shafts, floating particles, atmospheric perspective, distant structures fading into fog' : 'volumetric haze and light shafts', d),
      section('Light & colour', d >= 2 ? 'hard key light, teal-and-orange palette, deep crushed blacks, emissive practical lights, anamorphic lens flares (subtle)' : 'teal-and-orange palette, hard key light', d),
      section('Motion', q.motion, d),
      d >= 3 && section('Technical', `anamorphic 2.39 look inside ${ctx.aspect} frame, ${q.shutter}, fine film grain, ${q.render}, ${q.resolution[ctx.aspect]}, ${timing(scene, q)}`, d),
      d < 3 && section('Technical', `${q.render}, ${q.resolution[ctx.aspect]}, ${timing(scene, q)}`, d),
      continuity(ctx, scene) && section('Continuity', continuity(ctx, scene), d),
    ];
    return { prompt: trimWords(join(parts, d === 1 ? ' ' : '\n'), q.promptWordBudget), negative: this.negative };
  },
};

// ---------- 4. 2D Editorial / Motion Explainer ----------
const editorial2d: StyleDef = {
  id: 'editorial2d',
  name: '2D Editorial · Motion Explainer',
  short: '2D Explainer',
  tagline: 'Flat vector illustration, bold shapes, clean transitions that explain ideas.',
  accent: '#7ee081',
  swatches: ['#7ee081', '#ff5c8a', '#1e2a78'],
  composition: [
    'One idea per scene: a single clear visual metaphor in the centre.',
    'Flat vector shapes, limited 3–4 colour palette, generous negative space.',
    'Grid-based layout; elements enter with purposeful motion (slide, scale, morph).',
    'Icons and diagrams instead of realistic detail; data shown as simple charts.',
    'Shape-morph transitions connect scenes into one continuous explanation.',
  ],
  narrationVoice: 'clear, friendly explainer; one idea per sentence, plain words',
  shots: {
    hook: { type: 'centred title-card composition', camera: 'static frame, elements pop in with overshoot', lens: 'flat orthographic' },
    context: { type: 'isometric overview', camera: 'slow zoom out revealing the system', lens: 'flat orthographic' },
    development: { type: 'split-screen comparison', camera: 'static, elements slide in from sides', lens: 'flat orthographic' },
    turn: { type: 'single metaphor object centred', camera: 'morph transition from previous shape', lens: 'flat orthographic' },
    climax: { type: 'animated diagram / chart', camera: 'step-by-step build-up', lens: 'flat orthographic' },
    resolution: { type: 'clean summary composition', camera: 'elements gather into one icon, slow zoom in', lens: 'flat orthographic' },
  },
  variations: [
    { type: 'timeline layout left-to-right', camera: 'horizontal pan along the timeline', lens: 'flat orthographic' },
    { type: 'character icon with speech bubble', camera: 'static, bouncy entrances', lens: 'flat orthographic' },
    { type: 'zoom-through transition into a detail', camera: 'fast zoom-through', lens: 'flat orthographic' },
  ],
  systemPrompt: `You are a motion-design explainer writer. You turn source material into a 2D animated explainer storyboard.
Rules:
- One idea per scene. Each scene has exactly one central visual metaphor, icon or simple diagram.
- Narration: clear, friendly, plain words, one idea per sentence; respect the word budget per scene exactly.
- Visual descriptions name concrete flat-vector elements (icons, shapes, arrows, simple charts) and how they move or morph.
- Plan transitions: each scene's last shape should morph into the next scene's first shape.
- Never describe realistic textures or photographic detail.`,
  negative:
    'photorealistic, 3D render, gradients overload, cluttered, tiny unreadable details, realistic textures, misspelled text, distorted typography, watermark, logo',
  build(scene, ctx) {
    const q = ctx.quality;
    const d = q.detail;
    const parts = [
      section('Style', 'Flat 2D vector motion-graphics explainer, editorial illustration, bold geometric shapes, clean lines', d),
      section('Idea', sentence(scene.visual) + ', one central visual metaphor', d),
      refLine(ctx.ref, 'simplified into a flat vector illustration with the same key colours and silhouette') && section('Reference', refLine(ctx.ref, 'simplified into a flat vector illustration with the same key colours and silhouette'), d),
      section('Layout', `${scene.shot.type}, ${framing(ctx.aspect)}, grid-aligned, generous negative space`, d),
      section('Animation', `${scene.shot.camera}, eased motion curves, ${d >= 2 ? 'staggered entrances, shape morphing, kinetic arrows, subtle parallax layers' : 'simple shape morphs'}`, d),
      section('Palette', d >= 2 ? 'limited palette: off-white background, deep indigo, mint green, hot pink accent; flat fills, no texture' : 'limited 3–4 colour flat palette', d),
      d >= 2 && section('Typography', 'no text rendered in the frame (captions are added in edit)', d),
      section('Output', `crisp vector edges, ${q.resolution[ctx.aspect]}, ${timing(scene, q)}${d >= 3 ? ', 60 fps-smooth easing feel, perfectly stable shapes, no boiling lines' : ''}`, d),
      continuity(ctx, scene) && section('Transition', `${continuity(ctx, scene)}; morph from the previous scene's final shape`, d),
    ];
    return { prompt: trimWords(join(parts, d === 1 ? ' ' : '\n'), q.promptWordBudget), negative: this.negative };
  },
};

// ---------- 5. Vintage / Archival ----------
const archival: StyleDef = {
  id: 'archival',
  name: 'Vintage · Archival Film',
  short: 'Archival',
  tagline: 'Found-footage feel: 16mm grain, faded colour, period detail and gate weave.',
  accent: '#e3a587',
  swatches: ['#e3a587', '#b7a57a', '#3a2f28'],
  composition: [
    'Period accuracy: costumes, objects, vehicles and signage match the chosen era.',
    'Shot like the era’s cameras: static or simple pans, little stabilisation.',
    'Film artefacts as texture: grain, dust, scratches, light leaks, gate weave.',
    'Faded or monochrome palette; halation around highlights.',
    'Frame like a newsreel or home movie: subjects centred, often acknowledging the camera.',
  ],
  narrationVoice: 'nostalgic, newsreel-tinged narrator; reflective, time-anchored',
  shots: {
    hook: { type: 'newsreel-style medium-wide shot', camera: 'slightly shaky hand-cranked feel', lens: '25mm' },
    context: { type: 'static wide street or landscape shot', camera: 'slow pan left to right', lens: '25mm' },
    development: { type: 'home-movie medium shot', camera: 'handheld amateur framing', lens: '16mm' },
    turn: { type: 'close-up of a period object', camera: 'static, slight focus breathing', lens: '50mm' },
    climax: { type: 'crowd or event wide shot', camera: 'quick whip pan into static framing', lens: '25mm' },
    resolution: { type: 'fading wide shot', camera: 'static, fade to black with flicker', lens: '25mm' },
  },
  variations: [
    { type: 'photograph-on-table insert', camera: 'slow push-in (Ken Burns)', lens: '50mm' },
    { type: 'portrait looking into lens', camera: 'static', lens: '35mm' },
    { type: 'through-window shot', camera: 'slow tilt', lens: '25mm' },
  ],
  systemPrompt: `You are an archival documentary editor. You turn source material into a storyboard that looks like recovered vintage film footage.
Rules:
- Pick a plausible era for the topic (state it implicitly through objects, clothing and places) and keep it consistent.
- Every scene could exist as real archival footage: newsreel, home movie, industrial film or photographs.
- Narration: nostalgic and reflective, anchored in time; respect the word budget per scene exactly.
- Visual descriptions include period-accurate details (clothing, vehicles, signage, technology).
- Never include modern objects (smartphones, LED screens) unless the source demands it.`,
  negative:
    'modern objects, smartphones, LED lighting, digital sharpness, clean 4K look, HDR, CGI, anachronisms, text, watermark, logo',
  build(scene, ctx) {
    const q = ctx.quality;
    const d = q.detail;
    const parts = [
      section('Medium', 'Authentic vintage archival film footage, 16mm film stock, mid-century look', d),
      section('Scene', sentence(scene.visual) + ', period-accurate clothing, objects and environment', d),
      refLine(ctx.ref, 'as if photographed on period film stock in that era') && section('Reference', refLine(ctx.ref, 'as if photographed on period film stock in that era'), d),
      section('Camera', `${scene.shot.type}, ${scene.shot.camera}, ${scene.shot.lens} lens, ${framing(ctx.aspect)}`, d),
      section('Film texture', d >= 2 ? 'heavy organic grain, dust and scratches, gate weave, light leaks, halation on highlights, subtle frame flicker' : 'film grain, dust, gate weave', d),
      section('Colour', d >= 2 ? 'faded Kodachrome-like colour with lifted blacks and warm highlights (or silver-gelatin monochrome for older eras)' : 'faded warm colour', d),
      section('Motion', `${q.fps === 24 ? '18–24 fps cadence feel' : 'period cadence'}, slightly uneven exposure`, d),
      d >= 3 && section('Technical', `scanned from original negative, ${q.render.replace('film-grade ', '')}, ${q.resolution[ctx.aspect]} scan, ${timing(scene, q)}`, d),
      d < 3 && section('Technical', `${q.resolution[ctx.aspect]} scan, ${timing(scene, q)}`, d),
      continuity(ctx, scene) && section('Continuity', continuity(ctx, scene), d),
    ];
    return { prompt: trimWords(join(parts, d === 1 ? ' ' : '\n'), q.promptWordBudget), negative: this.negative };
  },
};

export const STYLES: Record<StyleId, StyleDef> = { pixar3d, documentary, scifi, editorial2d, archival };
export const STYLE_ORDER: StyleId[] = ['pixar3d', 'documentary', 'scifi', 'editorial2d', 'archival'];

export function buildScenePrompt(styleId: StyleId, scene: Scene, ctx: PromptContext): BuiltPrompt {
  return STYLES[styleId].build(scene, ctx);
}

export { QUALITY };
