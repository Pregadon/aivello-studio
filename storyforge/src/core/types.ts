export type StyleId = 'pixar3d' | 'documentary' | 'scifi' | 'editorial2d' | 'archival';
export type QualityId = 'draft' | 'standard' | 'cinema';
export type AspectRatio = '16:9' | '9:16' | '1:1';
export type SourceMode = 'topic' | 'text' | 'url';

export interface ReferenceImage {
  name: string;
  mime: string;
  dataUrl: string; // base64 — для превʼю та передачі в мультимодальні моделі
  width: number;
  height: number;
  note: string; // що саме на картинці: "персонаж", "обʼєкт", "локація"
  role: 'character' | 'object' | 'location';
}

export interface ProjectInput {
  mode: SourceMode;
  topic: string;
  text: string;
  url: string;
  urlText: string; // витягнутий або вручну вставлений текст статті
  urlTitle: string;
  language: string; // мова закадрового тексту
  audience: string;
}

export interface ProjectSettings {
  styleId: StyleId;
  qualityId: QualityId;
  totalSeconds: number;
  sceneMin: number; // секунди
  sceneMax: number;
  aspect: AspectRatio;
}

export interface Shot {
  type: string; // wide / medium / close-up ...
  camera: string; // рух камери
  lens: string;
}

export interface Scene {
  id: string;
  index: number;
  start: number;
  duration: number;
  beat: string; // драматургічна роль: hook / context / ...
  title: string;
  narration: string;
  visual: string; // опис дії в кадрі (стилє-незалежний)
  shot: Shot;
  prompt: string; // фінальний промт для відеомоделі
  negative: string;
  promptEdited: boolean;
  status: 'idle' | 'queued' | 'rendering' | 'done' | 'error';
  progress: number;
  resultUrl?: string;
  error?: string;
}

export interface Storyboard {
  title: string;
  logline: string;
  scenes: Scene[];
  source: 'mock' | 'openrouter';
  createdAt: number;
}

export interface OpenRouterConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  proxyUrl: string; // якщо задано — запити йдуть через ваш proxy, ключ лишається на сервері
  inputPricePerM: number; // USD за 1M input-токенів
  outputPricePerM: number;
  sessionBudgetUsd: number;
}

export interface VideoProviderConfig {
  name: string;
  apiKey: string;
  endpoint: string; // POST endpoint / webhook
  model: string;
  proxyUrl: string;
  pricePerSecond: Record<QualityId, number>; // USD за секунду відео
  qualityMap: Record<QualityId, string>; // напр. "720p", "1080p"
  maxSceneSeconds: number;
}

export interface ProvidersState {
  openrouter: OpenRouterConfig;
  video: VideoProviderConfig;
  forceDemo: boolean;
}

export interface SpendEntry {
  at: number;
  kind: 'script' | 'video';
  provider: string;
  usd: number;
  detail: string;
}
