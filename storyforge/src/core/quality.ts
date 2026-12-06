import type { AspectRatio, QualityId } from './types';

export interface QualityPreset {
  id: QualityId;
  label: string;
  hint: string;
  fps: number;
  shutter: string;
  detail: 1 | 2 | 3; // впливає на обсяг і деталізацію промту
  resolution: Record<AspectRatio, string>;
  motion: string;
  render: string;
  promptWordBudget: number;
}

export const QUALITY: Record<QualityId, QualityPreset> = {
  draft: {
    id: 'draft',
    label: 'Draft · Fast preview',
    hint: '720p, 24 fps, compact prompts. For checking pacing and composition cheaply.',
    fps: 24,
    shutter: 'standard shutter',
    detail: 1,
    resolution: { '16:9': '1280x720', '9:16': '720x1280', '1:1': '960x960' },
    motion: 'simple, readable motion, minimal secondary animation',
    render: 'preview quality, clean shapes, low texture detail',
    promptWordBudget: 60,
  },
  standard: {
    id: 'standard',
    label: 'Standard HD',
    hint: '1080p, 24 fps, full prompt sections. Good default for publishing.',
    fps: 24,
    shutter: '180-degree shutter, natural motion blur',
    detail: 2,
    resolution: { '16:9': '1920x1080', '9:16': '1080x1920', '1:1': '1440x1440' },
    motion: 'smooth, physically plausible motion with secondary action',
    render: 'high detail, coherent textures, stable temporal consistency',
    promptWordBudget: 120,
  },
  cinema: {
    id: 'cinema',
    label: 'High · Cinema',
    hint: '4K, 24 fps, technical block (shutter, grade, continuity). Most expensive.',
    fps: 24,
    shutter: '180-degree shutter, cinematic motion blur, no judder',
    detail: 3,
    resolution: { '16:9': '3840x2160', '9:16': '2160x3840', '1:1': '2880x2880' },
    motion: 'nuanced, weighted motion with anticipation, follow-through and micro-movements',
    render: 'ultra-detailed, film-grade textures, perfect temporal coherence, no flicker',
    promptWordBudget: 200,
  },
};

export const QUALITY_ORDER: QualityId[] = ['draft', 'standard', 'cinema'];
