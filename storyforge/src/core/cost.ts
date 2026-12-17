import type { OpenRouterConfig, QualityId, ReferenceImage, Scene, VideoProviderConfig } from './types';

/** Груба оцінка токенів: ~4 символи на токен для EN, ~3 для кирилиці. */
export function estimateTokens(text: string) {
  const cyr = (text.match(/[Ѐ-ӿ]/g) ?? []).length;
  const ratio = cyr > text.length * 0.3 ? 3 : 4;
  return Math.ceil(text.length / ratio);
}

export const IMAGE_TOKENS = 1100; // типова вартість однієї картинки у vision-моделях (орієнтир)

export interface ScriptEstimate {
  inputTokens: number;
  outputTokens: number;
  usd: number;
}

export function estimateScriptCost(
  cfg: OpenRouterConfig,
  systemPrompt: string,
  userPrompt: string,
  sceneCount: number,
  ref: ReferenceImage | null,
  sendImage: boolean,
): ScriptEstimate {
  const inputTokens = estimateTokens(systemPrompt) + estimateTokens(userPrompt) + (ref && sendImage ? IMAGE_TOKENS : 0);
  const outputTokens = 220 + sceneCount * 170;
  const usd = (inputTokens * cfg.inputPricePerM + outputTokens * cfg.outputPricePerM) / 1_000_000;
  return { inputTokens, outputTokens, usd };
}

export interface VideoEstimate {
  seconds: number;
  scenes: number;
  usd: number;
  perScene: { id: string; usd: number }[];
}

export function estimateVideoCost(cfg: VideoProviderConfig, scenes: Scene[], quality: QualityId): VideoEstimate {
  const price = cfg.pricePerSecond[quality] ?? 0;
  const perScene = scenes.map((s) => ({ id: s.id, usd: s.duration * price }));
  return {
    seconds: scenes.reduce((a, s) => a + s.duration, 0),
    scenes: scenes.length,
    usd: perScene.reduce((a, s) => a + s.usd, 0),
    perScene,
  };
}

export const fmtUsd = (v: number) => (v < 0.01 && v > 0 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`);
