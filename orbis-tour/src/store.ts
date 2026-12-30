import type { Project, TileMeta } from './types';
import { tileKey } from './tiles';

export function tileKeys(m: TileMeta) {
  const out: string[] = [];
  m.levels.forEach((F, l) => { const n = F / m.tile; for (let f = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push(tileKey(m, l, f, i, j)); });
  return out;
}
const DB = 'orbis-tour-studio', ST = 'kv', KEY = 'project';

function open() {
  return new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
export async function loadProject(): Promise<Project | null> {
  try {
    const db = await open();
    return await new Promise((res) => { const q = db.transaction(ST).objectStore(ST).get(KEY); q.onsuccess = () => res(q.result ?? null); q.onerror = () => res(null); });
  } catch { return null; }
}
export async function saveProject(p: Project) {
  try {
    const db = await open();
    await new Promise<void>((res, rej) => { const tx = db.transaction(ST, 'readwrite'); tx.objectStore(ST).put(p, KEY); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
    return true;
  } catch { return false; }
}

/** Прибрати ассети, на які вже ніщо не посилається. */
export function prune(p: Project): Project {
  const used = new Set<string>();
  const t = p.tour; if (t.logo) used.add(t.logo); if (t.floorplan) used.add(t.floorplan);
  if (t.music) used.add(t.music); if (t.model) used.add(t.model);
  for (const s of t.scenes) {
    used.add(s.image); used.add(s.thumb); if (s.audio) used.add(s.audio);
    for (const h of s.hotspots) if (h.image) used.add(h.image);
    if (s.tiles) for (const k of tileKeys(s.tiles)) used.add(k);
  }
  const assets: Record<string, string> = {};
  for (const k of used) if (p.assets[k]) assets[k] = p.assets[k];
  return { ...p, assets };
}

export function validProject(x: any): x is Project {
  return x && x.tour && Array.isArray(x.tour.scenes) && x.assets && typeof x.assets === 'object';
}
