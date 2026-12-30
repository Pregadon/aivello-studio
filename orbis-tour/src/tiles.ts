import * as THREE from 'three';
import type { TileMeta } from './types';

/** 6 граней куба: напрям погляду + «верх». Однакові для запікання і показу. */
export const FACES: { d: THREE.Vector3; u: THREE.Vector3 }[] = [
  { d: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 1, 0) },
  { d: new THREE.Vector3(-1, 0, 0), u: new THREE.Vector3(0, 1, 0) },
  { d: new THREE.Vector3(0, 0, 1), u: new THREE.Vector3(0, 1, 0) },
  { d: new THREE.Vector3(0, 0, -1), u: new THREE.Vector3(0, 1, 0) },
  { d: new THREE.Vector3(0, 1, 0), u: new THREE.Vector3(0, 0, 1) },
  { d: new THREE.Vector3(0, -1, 0), u: new THREE.Vector3(0, 0, -1) },
];
export const tileKey = (m: TileMeta, level: number, face: number, i: number, j: number) => `${m.prefix}/${level}/${face}/${i}_${j}`;

export function levelsFor(srcWidth: number, tile = 512) {
  const maxFace = Math.min(4096, Math.pow(2, Math.floor(Math.log2(Math.max(tile, srcWidth / 4)))));
  const levels: number[] = []; for (let f = tile; f <= maxFace; f *= 2) levels.push(f);
  return levels;
}

/** Тайл (i,j) рівня розміром face: площина на відстані D у тій самій перспективі, що й запікання. */
export function tilePlane(face: number, n: number, i: number, j: number, D: number) {
  const { d, u } = FACES[face]; const r = new THREE.Vector3().crossVectors(d, u);
  const s = (2 * D) / n;
  const c = d.clone().multiplyScalar(D)
    .addScaledVector(r, D * (-1 + (2 * i + 1) / n))
    .addScaledVector(u, D * (1 - (2 * j + 1) / n));
  const m = new THREE.Matrix4().makeBasis(r, u, d.clone().negate()).setPosition(c);
  return { matrix: m, size: s };
}

/** Запікання equirect → кубічні тайли на GPU (окремий рендерер). Дає 16K-панорами на телефонах з лімітом 4096. */
export async function bakeTiles(file: Blob, prefix: string, onProgress?: (done: number, total: number) => void) {
  const T = 512;
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  try {
    const maxTex = renderer.capabilities.maxTextureSize;
    const url = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
    URL.revokeObjectURL(url);
    let src: TexImageSource = img; let srcW = img.naturalWidth;
    if (srcW > maxTex) { // GPU не вміщує — зменшуємо до ліміту
      const c = document.createElement('canvas'); c.width = maxTex; c.height = maxTex / 2;
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); src = c; srcW = maxTex;
    }
    const tex = new THREE.Texture(src as any);
    tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); tex.needsUpdate = true;
    const geo = new THREE.SphereGeometry(500, 128, 96); geo.scale(-1, 1, 1);
    const scene = new THREE.Scene(); scene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex })));
    const cam = new THREE.PerspectiveCamera(90, 1, 0.1, 1100);
    const rt = new THREE.WebGLRenderTarget(T, T, { colorSpace: THREE.NoColorSpace });
    const levels = levelsFor(srcW, T);
    const meta: TileMeta = { prefix, tile: T, levels, srcWidth: srcW };
    const out: Record<string, string> = {};
    const buf = new Uint8Array(T * T * 4);
    const cv = document.createElement('canvas'); cv.width = cv.height = T; const g = cv.getContext('2d')!;
    const idata = g.createImageData(T, T);
    const total = levels.reduce((a, f) => a + 6 * (f / T) ** 2, 0); let done = 0;
    for (let l = 0; l < levels.length; l++) {
      const F = levels[l], n = F / T;
      for (let f = 0; f < 6; f++) {
        const { d, u } = FACES[f];
        cam.up.copy(u); cam.position.set(0, 0, 0); cam.lookAt(d);
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          cam.setViewOffset(F, F, i * T, j * T, T, T); cam.updateProjectionMatrix();
          renderer.setRenderTarget(rt); renderer.render(scene, cam);
          renderer.readRenderTargetPixels(rt, 0, 0, T, T, buf);
          for (let y = 0; y < T; y++) idata.data.set(buf.subarray((T - 1 - y) * T * 4, (T - y) * T * 4), y * T * 4);
          g.putImageData(idata, 0, 0);
          out[tileKey(meta, l, f, i, j)] = cv.toDataURL('image/jpeg', 0.86);
          if (++done % 6 === 0) { onProgress?.(done, total); await new Promise((r) => setTimeout(r)); }
        }
      }
    }
    renderer.setRenderTarget(null); rt.dispose(); tex.dispose(); geo.dispose();
    return { meta, tiles: out };
  } finally { renderer.dispose(); renderer.forceContextLoss(); }
}
