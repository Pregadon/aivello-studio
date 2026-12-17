import type { ProvidersState, SpendEntry } from '../core/types';
import { DEFAULT_MODEL, RETIRED_MODELS } from '../providers/openrouter';

const KEY = 'storyforge.providers.v1';
const SPEND = 'storyforge.spend.v1';
const PROJECT = 'storyforge.project.v1';

export const DEFAULT_PROVIDERS: ProvidersState = {
  forceDemo: false,
  openrouter: {
    apiKey: '',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: DEFAULT_MODEL.id,
    proxyUrl: '',
    inputPricePerM: DEFAULT_MODEL.in,
    outputPricePerM: DEFAULT_MODEL.out,
    sessionBudgetUsd: 2,
  },
  video: {
    name: 'Custom / n8n webhook',
    apiKey: '',
    endpoint: '',
    model: '',
    proxyUrl: '',
    pricePerSecond: { draft: 0.05, standard: 0.1, cinema: 0.4 },
    qualityMap: { draft: '720p', standard: '1080p', cinema: '4k' },
    maxSceneSeconds: 10,
  },
};

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* приватний режим / sandbox — працюємо без збереження */
  }
}
function safeDel(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function loadProviders(): ProvidersState {
  const raw = safeGet(KEY);
  if (!raw) return structuredClone(DEFAULT_PROVIDERS);
  try {
    const p = JSON.parse(raw) as Partial<ProvidersState>;
    const openrouter = { ...DEFAULT_PROVIDERS.openrouter, ...p.openrouter };
    if (!openrouter.model || RETIRED_MODELS.has(openrouter.model)) {
      openrouter.model = DEFAULT_MODEL.id;
      openrouter.inputPricePerM = DEFAULT_MODEL.in;
      openrouter.outputPricePerM = DEFAULT_MODEL.out;
    }
    return {
      forceDemo: p.forceDemo ?? false,
      openrouter,
      video: {
        ...DEFAULT_PROVIDERS.video,
        ...p.video,
        pricePerSecond: { ...DEFAULT_PROVIDERS.video.pricePerSecond, ...p.video?.pricePerSecond },
        qualityMap: { ...DEFAULT_PROVIDERS.video.qualityMap, ...p.video?.qualityMap },
      },
    };
  } catch {
    return structuredClone(DEFAULT_PROVIDERS);
  }
}

export const saveProviders = (p: ProvidersState) => safeSet(KEY, JSON.stringify(p));
export function clearProviders() {
  safeDel(KEY);
  safeDel(SPEND);
}

export function loadSpend(): SpendEntry[] {
  try {
    return JSON.parse(safeGet(SPEND) ?? '[]') as SpendEntry[];
  } catch {
    return [];
  }
}
export const saveSpend = (s: SpendEntry[]) => safeSet(SPEND, JSON.stringify(s.slice(-200)));

export function loadProject<T>(): T | null {
  try {
    const raw = safeGet(PROJECT);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
export const saveProject = (v: unknown) => safeSet(PROJECT, JSON.stringify(v));
