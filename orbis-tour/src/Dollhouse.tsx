import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { X } from 'lucide-react';
import type { Scene, Tour } from './types';

export async function assetBytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    const b = atob(url.slice(url.indexOf(',') + 1)); const u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer;
  }
  return (await fetch(url)).arrayBuffer();
}

/** Dollhouse: GLB-модель об'єкта (Polycam, Matterport-експорт, Blender…) або 3D-план із плану поверху; піни сцен у 3D. */
export function Dollhouse({ tour, assets, current, onPick, onClose, placeFor, onPlace, labels }: {
  tour: Tour; assets: Record<string, string>; current?: string; onPick: (id: string) => void; onClose?: () => void;
  placeFor?: Scene; onPlace?: (p: [number, number, number]) => void; labels: { loading: string; err: string; hint: string; close: string };
}) {
  const host = useRef<HTMLDivElement>(null);
  const pinEls = useRef<Record<string, HTMLButtonElement | null>>({});
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading');
  const posRef = useRef<Record<string, THREE.Vector3>>({});
  const placeRef = useRef<{ placeFor?: Scene; onPlace?: (p: [number, number, number]) => void }>({});
  placeRef.current = { placeFor, onPlace };
  const planDims = useRef<{ w: number; h: number } | null>(null);

  // позиції пінів: явні pos3d або з плану поверху
  const computePins = () => {
    const out: Record<string, THREE.Vector3> = {};
    for (const s of tour.scenes) {
      if (s.pos3d) out[s.id] = new THREE.Vector3(...s.pos3d);
      else if (!tour.model && s.pin && planDims.current) { const { w, h } = planDims.current; out[s.id] = new THREE.Vector3((s.pin.x - 0.5) * w, 0.35, (s.pin.y - 0.5) * h); }
    }
    posRef.current = out;
  };
  useEffect(computePins, [tour.scenes, tour.model]);

  useEffect(() => {
    const el = host.current!; let alive = true;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.prepend(renderer.domElement); renderer.domElement.className = 'dh-canvas';
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(6, 12, 8); scene.add(sun);
    const ctr = new OrbitControls(cam, renderer.domElement);
    ctr.enableDamping = true; ctr.autoRotate = !onPlace; ctr.autoRotateSpeed = 0.8; ctr.maxPolarAngle = Math.PI * 0.49;
    ctr.addEventListener('start', () => { ctr.autoRotate = false; });
    const pickables: THREE.Object3D[] = [];

    const fit = (obj: THREE.Object3D) => {
      const box = new THREE.Box3().setFromObject(obj); const size = box.getSize(new THREE.Vector3()); const c = box.getCenter(new THREE.Vector3());
      const k = 10 / Math.max(size.x, size.z, 0.001);
      obj.scale.multiplyScalar(k); obj.position.sub(c.multiplyScalar(k)); obj.position.y += (size.y * k) / 2;
      cam.position.set(9, 10, 11); ctr.target.set(0, (size.y * k) / 3, 0); ctr.update();
    };

    (async () => {
      try {
        if (tour.model && assets[tour.model]) {
          const gltf = await new GLTFLoader().parseAsync(await assetBytes(assets[tour.model]), '');
          const root = gltf.scene; scene.add(root); fit(root); pickables.push(root);
        } else if (tour.floorplan && assets[tour.floorplan]) {
          const img = await new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = assets[tour.floorplan!]; });
          const w = 10, h = (10 * img.naturalHeight) / img.naturalWidth; planDims.current = { w, h };
          const tex = new THREE.Texture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.needsUpdate = true;
          const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, h), [
            ...Array(2).fill(new THREE.MeshStandardMaterial({ color: 0xd9d2c5 })),
            new THREE.MeshStandardMaterial({ map: tex }), new THREE.MeshStandardMaterial({ color: 0xb9b2a5 }),
            ...Array(2).fill(new THREE.MeshStandardMaterial({ color: 0xd9d2c5 })),
          ]);
          slab.position.y = 0.15; scene.add(slab); pickables.push(slab);
          cam.position.set(0, 9, 9); ctr.target.set(0, 0, 0); ctr.update();
          computePins();
        } else throw new Error('none');
        if (alive) setState('ok');
      } catch { if (alive) setState('err'); }
    })();

    const resize = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / Math.max(1, h); cam.updateProjectionMatrix(); };
    const ro = new ResizeObserver(resize); ro.observe(el); resize();
    let down: { x: number; y: number } | null = null;
    const c = renderer.domElement;
    c.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    c.addEventListener('pointerup', (e) => {
      const p = placeRef.current; if (!down || !p.onPlace || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const r = c.getBoundingClientRect();
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
      const hit = ray.intersectObjects(pickables, true)[0];
      if (hit) { const q = hit.point.clone().add(new THREE.Vector3(0, 0.3, 0)); p.onPlace([+q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3)]); }
    });
    const v = new THREE.Vector3();
    renderer.setAnimationLoop(() => {
      ctr.update(); renderer.render(scene, cam);
      const w = el.clientWidth, h = el.clientHeight;
      for (const [id, b] of Object.entries(pinEls.current)) {
        if (!b) continue; const pos = posRef.current[id];
        if (!pos) { b.style.display = 'none'; continue; }
        v.copy(pos).project(cam);
        if (v.z > 1) { b.style.display = 'none'; continue; }
        b.style.display = ''; b.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
      }
    });
    return () => { alive = false; renderer.setAnimationLoop(null); ro.disconnect(); ctr.dispose(); renderer.dispose(); renderer.domElement.remove(); };
  }, [tour.model, tour.floorplan, assets[tour.model ?? ''], !!onPlace]);

  return (
    <div className={`dollhouse ${onPlace ? 'editable' : ''}`} ref={host}>
      <div className="dh-pins">
        {tour.scenes.map((s) => (
          <button key={s.id} ref={(el) => { pinEls.current[s.id] = el; }} className={`dh-pin ${s.id === current ? 'active' : ''}`}
            style={{ display: 'none' }} onClick={() => onPick(s.id)}>
            <img src={assets[s.thumb]} alt="" /><span>{s.name}</span>
          </button>
        ))}
      </div>
      {state !== 'ok' && <div className="dh-msg">{state === 'loading' ? labels.loading : labels.err}</div>}
      {onPlace && placeFor && state === 'ok' && <div className="dh-msg top">{labels.hint} <b>{placeFor.name}</b></div>}
      {onClose && <button className="cb dh-close" onClick={onClose} aria-label={labels.close}><X size={18} /></button>}
    </div>
  );
}
