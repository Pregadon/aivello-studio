import type { ProjectSettings, ReferenceImage, Scene, VideoProviderConfig } from '../core/types';
import { QUALITY } from '../core/quality';

/**
 * Універсальний адаптер відео-провайдера.
 * Контракт (рекомендовано реалізувати через n8n webhook або ваш proxy, який мапить на fal.ai / Runway / Kling / Luma тощо):
 *
 * POST {endpoint}
 *   { model, prompt, negative_prompt, duration, resolution, quality, aspect_ratio, fps, image?: dataURL, scene_id }
 * Відповідь — одна з:
 *   { video_url }                      — синхронно готово
 *   { id, status: "queued"|"running" } — асинхронно; тоді GET {endpoint}/{id} до { status: "succeeded", video_url }
 */

export interface RenderCallbacks {
  onProgress: (sceneId: string, progress: number, status: Scene['status']) => void;
}

function url(cfg: VideoProviderConfig, suffix = '') {
  const base = cfg.proxyUrl ? `${cfg.proxyUrl.replace(/\/$/, '')}/video` : cfg.endpoint.replace(/\/$/, '');
  return base + suffix;
}

function headers(cfg: VideoProviderConfig) {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!cfg.proxyUrl && cfg.apiKey) h.Authorization = `Bearer ${cfg.apiKey}`;
  return h;
}

const pickUrl = (j: any): string | undefined =>
  j?.video_url ?? j?.url ?? j?.output?.video_url ?? (Array.isArray(j?.output) ? j.output[0] : undefined) ?? j?.video?.url;

/** ПЛАТНИЙ виклик. Тільки після підтвердження. */
export async function renderSceneLive(
  cfg: VideoProviderConfig,
  scene: Scene,
  settings: ProjectSettings,
  ref: ReferenceImage | null,
  cb: RenderCallbacks,
  signal?: AbortSignal,
): Promise<string> {
  const q = QUALITY[settings.qualityId];
  cb.onProgress(scene.id, 5, 'queued');
  const res = await fetch(url(cfg), {
    method: 'POST',
    headers: headers(cfg),
    signal,
    body: JSON.stringify({
      model: cfg.model,
      prompt: scene.prompt,
      negative_prompt: scene.negative,
      duration: Math.min(scene.duration, cfg.maxSceneSeconds),
      resolution: q.resolution[settings.aspect],
      quality: cfg.qualityMap[settings.qualityId],
      aspect_ratio: settings.aspect,
      fps: q.fps,
      image: ref?.dataUrl,
      scene_id: scene.id,
    }),
  });
  if (!res.ok) throw new Error(`${cfg.name} ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  let j = await res.json();
  let done = pickUrl(j);
  if (done) {
    cb.onProgress(scene.id, 100, 'done');
    return done;
  }
  const id = j?.id ?? j?.request_id;
  if (!id) throw new Error('Provider response has neither video_url nor id');
  for (let i = 0; i < 180; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    if (signal?.aborted) throw new Error('Cancelled');
    const p = await fetch(url(cfg, `/${encodeURIComponent(id)}`), { headers: headers(cfg), signal });
    j = await p.json();
    const st = String(j?.status ?? '').toLowerCase();
    if (st === 'failed' || st === 'error') throw new Error(j?.error ?? 'Render failed');
    done = pickUrl(j);
    if (done) {
      cb.onProgress(scene.id, 100, 'done');
      return done;
    }
    cb.onProgress(scene.id, Math.min(95, 10 + i * 3), 'rendering');
  }
  throw new Error('Render timed out');
}

/** Demo-рендер: симулює чергу й прогрес без мережі. Тривалість залежить від якості та довжини сцени. */
export function renderSceneMock(scene: Scene, settings: ProjectSettings, cb: RenderCallbacks, signal?: AbortSignal) {
  const factor = settings.qualityId === 'draft' ? 0.35 : settings.qualityId === 'standard' ? 0.7 : 1.3;
  const totalMs = Math.max(1200, scene.duration * 260 * factor);
  return new Promise<string>((resolve, reject) => {
    const t0 = performance.now();
    cb.onProgress(scene.id, 2, 'queued');
    const tick = () => {
      if (signal?.aborted) return reject(new Error('Cancelled'));
      const p = Math.min(100, ((performance.now() - t0) / totalMs) * 100);
      if (p >= 100) {
        cb.onProgress(scene.id, 100, 'done');
        resolve('mock://' + scene.id);
      } else {
        cb.onProgress(scene.id, Math.round(p), 'rendering');
        setTimeout(tick, 120);
      }
    };
    setTimeout(tick, 250);
  });
}
