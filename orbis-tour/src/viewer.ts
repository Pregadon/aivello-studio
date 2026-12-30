import * as THREE from 'three';
import type { HotspotKind, TileMeta, View } from './types';
import { tileKey, tilePlane } from './tiles';

export interface TileSource { meta: TileMeta; get: (key: string) => string | undefined }

const D2R = Math.PI / 180;
export const dirFrom = (yaw: number, pitch: number) => {
  const y = yaw * D2R, p = pitch * D2R;
  return new THREE.Vector3(Math.cos(p) * Math.sin(y), Math.sin(p), -Math.cos(p) * Math.cos(y));
};
const wrap = (a: number) => ((a % 360) + 540) % 360 - 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export interface Marker { id: string; kind: HotspotKind; el: HTMLElement; yaw: number; pitch: number }

/** 360°-рушій: equirectangular-сфера, керування мишею/тачем/колесом, гіроскоп, WebXR, HTML-маркери. */
export class PanoViewer {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private vrGroup = new THREE.Group();
  private tileGroup = new THREE.Group();
  private tileSrc: TileSource | null = null;
  private tiles = new Map<string, { mesh: THREE.Mesh; used: number; level: number }>();
  private tileLoading = new Set<string>();
  private tileGeo = new Map<number, THREE.PlaneGeometry>();
  private lastLod = 0;
  private markers: Marker[] = [];
  private anim: { from: View; to: View; t0: number; dur: number; done: () => void } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private down: { x: number; y: number; moved: boolean } | null = null;
  private pinch0 = 0; private fov0 = 75;
  private last = performance.now();
  private lastInteract = performance.now();
  private gyro: { a0: number; yaw0: number } | null = null;
  private gyroOn = false;
  private ro: ResizeObserver;
  private loadToken = 0;
  yaw = 0; pitch = 0; fov = 75;
  autoRotate = 0;       // град/с, завжди (автотур)
  idleRotate = 0;       // град/с після 4 с бездіяльності
  onClick?: (yaw: number, pitch: number) => void;
  onFrame?: (yaw: number, pitch: number, fov: number) => void;
  onVRSelect?: (id: string) => void;
  onUserInput?: () => void;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.xr.enabled = true;
    const c = this.renderer.domElement;
    c.className = 'pano-canvas';
    host.prepend(c);
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1100);
    const geo = new THREE.SphereGeometry(500, 96, 64); geo.scale(-1, 1, 1);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x111111 }));
    this.scene.add(this.mesh, this.tileGroup, this.vrGroup);
    this.bind(c);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    this.resize();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  get maxTexture() { return this.renderer.capabilities.maxTextureSize; }

  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  private touch() { this.lastInteract = performance.now(); this.anim = null; this.onUserInput?.(); }

  private bind(c: HTMLCanvasElement) {
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.down = { x: e.clientX, y: e.clientY, moved: false };
      if (this.pointers.size === 2) { this.pinch0 = this.pinchDist(); this.fov0 = this.fov; if (this.down) this.down.moved = true; }
      this.touch();
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId); if (!p) return;
      if (this.pointers.size === 2) {
        p.x = e.clientX; p.y = e.clientY;
        const d = this.pinchDist(); if (this.pinch0 > 0) this.fov = clamp(this.fov0 * this.pinch0 / d, 25, 100);
      } else {
        const k = this.fov / (this.host.clientHeight || 1);
        this.yaw = wrap(this.yaw - (e.clientX - p.x) * k);
        this.pitch = clamp(this.pitch + (e.clientY - p.y) * k, -85, 85);
        p.x = e.clientX; p.y = e.clientY;
        if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 5) this.down.moved = true;
      }
      this.touch();
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.down && !this.down.moved && this.pointers.size === 0 && e.type === 'pointerup') {
        const [y, p] = this.screenToYawPitch(e.clientX, e.clientY); this.onClick?.(y, p);
      }
      if (this.pointers.size === 0) this.down = null;
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.fov = clamp(this.fov + e.deltaY * 0.04, 25, 100); this.touch(); }, { passive: false });
    c.tabIndex = 0;
    c.addEventListener('keydown', (e) => {
      const s = 4; let used = true;
      if (e.key === 'ArrowLeft') this.yaw = wrap(this.yaw - s); else if (e.key === 'ArrowRight') this.yaw = wrap(this.yaw + s);
      else if (e.key === 'ArrowUp') this.pitch = clamp(this.pitch + s, -85, 85); else if (e.key === 'ArrowDown') this.pitch = clamp(this.pitch - s, -85, 85);
      else if (e.key === '+' || e.key === '=') this.fov = clamp(this.fov - 5, 25, 100); else if (e.key === '-') this.fov = clamp(this.fov + 5, 25, 100);
      else used = false;
      if (used) { e.preventDefault(); this.touch(); }
    });
  }
  private pinchDist() { const [a, b] = [...this.pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; }

  screenToYawPitch(cx: number, cy: number): [number, number] {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector3(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1, 0.5)
      .unproject(this.camera).sub(this.camera.position).normalize();
    return [Math.atan2(v.x, -v.z) / D2R, Math.asin(clamp(v.y, -1, 1)) / D2R];
  }

  getView(): View { return { yaw: +this.yaw.toFixed(2), pitch: +this.pitch.toFixed(2), fov: +this.fov.toFixed(1) }; }
  setView(v: View) { this.anim = null; this.yaw = v.yaw; this.pitch = v.pitch; this.fov = v.fov; }

  animateTo(to: View, dur = 600): Promise<void> {
    return new Promise((done) => {
      const from = this.getView();
      const dy = wrap(to.yaw - from.yaw);
      this.anim = { from, to: { ...to, yaw: from.yaw + dy }, t0: performance.now(), dur, done };
    });
  }

  private loadTexture(url: string) {
    return new Promise<THREE.Texture>((res, rej) => new THREE.TextureLoader().load(url, (t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
      t.anisotropy = this.renderer.capabilities.getMaxAnisotropy(); res(t);
    }, undefined, rej));
  }

  /** Показати панораму (equirect URL або multires-тайли); з transition — затемнення + легкий zoom. */
  async show(src: string | TileSource, view: View, transition = true) {
    const token = ++this.loadToken;
    const isTiles = typeof src !== 'string';
    const texP = isTiles ? null : this.loadTexture(src);
    if (transition) { this.host.style.opacity = '0'; await new Promise((r) => setTimeout(r, 260)); }
    if (isTiles) {
      this.clearTiles(); this.tileSrc = src;
      await Promise.all([0, 1, 2, 3, 4, 5].map((f) => this.loadTile(0, f, 0, 0, token)));
      if (token !== this.loadToken) return;
      this.mesh.visible = false;
    } else {
      const tex = await texP!; if (token !== this.loadToken) { tex.dispose(); return; }
      this.clearTiles(); this.tileSrc = null;
      const old = this.mesh.material.map;
      this.mesh.material.dispose();
      this.mesh.material = new THREE.MeshBasicMaterial({ map: tex });
      old?.dispose(); this.mesh.visible = true;
    }
    this.setView({ ...view, fov: transition ? Math.min(100, view.fov + 12) : view.fov });
    this.host.style.opacity = '1';
    if (transition) this.animateTo(view, 700);
  }

  private clearTiles() {
    for (const t of this.tiles.values()) { (t.mesh.material as THREE.MeshBasicMaterial).map?.dispose(); (t.mesh.material as THREE.Material).dispose(); }
    this.tiles.clear(); this.tileLoading.clear(); this.tileGroup.clear();
  }

  private loadTile(level: number, face: number, i: number, j: number, token = this.loadToken): Promise<void> {
    const src = this.tileSrc; if (!src) return Promise.resolve();
    const key = tileKey(src.meta, level, face, i, j);
    if (this.tiles.has(key) || this.tileLoading.has(key)) return Promise.resolve();
    const url = src.get(key); if (!url) return Promise.resolve();
    this.tileLoading.add(key);
    return this.loadTexture(url).then((tex) => {
      this.tileLoading.delete(key);
      if (token !== this.loadToken || this.tileSrc !== src) { tex.dispose(); return; }
      tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.needsUpdate = true;
      const n = src.meta.levels[level] / src.meta.tile, D = 200;
      const { matrix, size } = tilePlane(face, n, i, j, D);
      let geo = this.tileGeo.get(n); if (!geo) { geo = new THREE.PlaneGeometry(size * 1.004, size * 1.004); this.tileGeo.set(n, geo); }
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, depthTest: false, depthWrite: false }));
      mesh.matrixAutoUpdate = false; mesh.matrix.copy(matrix); mesh.matrixWorldNeedsUpdate = true; mesh.renderOrder = level;
      this.tileGroup.add(mesh);
      this.tiles.set(key, { mesh, used: performance.now(), level });
    }).catch(() => { this.tileLoading.delete(key); });
  }

  /** Рівень деталізації за FOV і висотою екрана; вантажимо лише тайли в кадрі; LRU-вивантаження. */
  private updateTiles() {
    const src = this.tileSrc; if (!src) return;
    const lv = src.meta.levels;
    const h = this.host.clientHeight * this.renderer.getPixelRatio();
    const need = h / Math.tan((this.fov * D2R) / 2);
    let L = lv.findIndex((f) => f >= need * 0.85); if (L < 0) L = lv.length - 1;
    this.camera.updateMatrixWorld();
    const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const now = performance.now(), sph = new THREE.Sphere();
    for (let l = 1; l <= L; l++) {
      const n = lv[l] / src.meta.tile;
      for (let f = 0; f < 6; f++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const { matrix, size } = tilePlane(f, n, i, j, 200);
        sph.center.setFromMatrixPosition(matrix); sph.radius = size * 0.72;
        if (!fr.intersectsSphere(sph)) continue;
        const k = tileKey(src.meta, l, f, i, j); const t = this.tiles.get(k);
        if (t) t.used = now; else if (this.tileLoading.size < 6) this.loadTile(l, f, i, j);
      }
    }
    if (this.tiles.size > 160) {
      const old = [...this.tiles.entries()].filter(([, t]) => t.level > 0).sort((a, b) => a[1].used - b[1].used).slice(0, this.tiles.size - 140);
      for (const [k, t] of old) { this.tileGroup.remove(t.mesh); (t.mesh.material as THREE.MeshBasicMaterial).map?.dispose(); (t.mesh.material as THREE.Material).dispose(); this.tiles.delete(k); }
    }
  }
  get tileStats() { return { loaded: this.tiles.size, loading: this.tileLoading.size }; }

  setMarkers(list: Marker[]) {
    this.markers = list;
    // 3D-спрайти для VR (HTML-маркери в шоломі не видно)
    this.vrGroup.clear();
    for (const m of list) {
      const mat = new THREE.SpriteMaterial({ map: spriteTexture(m.kind), depthTest: false, transparent: true });
      const s = new THREE.Sprite(mat); s.position.copy(dirFrom(m.yaw, m.pitch).multiplyScalar(60)); s.scale.set(7, 7, 1);
      s.userData.id = m.id; this.vrGroup.add(s);
    }
  }

  private tick() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    if (this.anim) {
      const a = this.anim, t = clamp((now - a.t0) / a.dur, 0, 1), k = ease(t);
      this.yaw = wrap(a.from.yaw + (a.to.yaw - a.from.yaw) * k);
      this.pitch = a.from.pitch + (a.to.pitch - a.from.pitch) * k;
      this.fov = a.from.fov + (a.to.fov - a.from.fov) * k;
      if (t >= 1) { this.anim = null; a.done(); }
    } else if (!this.pointers.size && !this.gyroOn) {
      const idle = now - this.lastInteract > 4000;
      const sp = this.autoRotate || (idle ? this.idleRotate : 0);
      if (sp) { this.yaw = wrap(this.yaw + sp * dt); this.pitch *= 1 - Math.min(1, dt * 0.6); }
    }
    const xr = this.renderer.xr.isPresenting;
    this.vrGroup.visible = xr;
    if (!xr) {
      this.camera.fov = this.fov; this.camera.updateProjectionMatrix();
      this.camera.lookAt(dirFrom(this.yaw, this.pitch));
    }
    this.renderer.render(this.scene, this.camera);
    if (this.tileSrc && now - this.lastLod > 150) { this.lastLod = now; this.updateTiles(); }
    if (!xr) this.placeMarkers();
    this.onFrame?.(this.yaw, this.pitch, this.fov);
  }

  private placeMarkers() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const fwd = dirFrom(this.yaw, this.pitch);
    for (const m of this.markers) {
      const d = dirFrom(m.yaw, m.pitch);
      if (d.dot(fwd) < 0.05) { m.el.style.display = 'none'; continue; }
      const p = d.multiplyScalar(100).project(this.camera);
      const x = (p.x + 1) / 2 * w, y = (1 - p.y) / 2 * h;
      if (x < -80 || x > w + 80 || y < -80 || y > h + 80) { m.el.style.display = 'none'; continue; }
      m.el.style.display = '';
      m.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  async enableGyro(on: boolean) {
    const DOE = (window as any).DeviceOrientationEvent;
    if (on && DOE?.requestPermission) { const r = await DOE.requestPermission(); if (r !== 'granted') return false; }
    this.gyroOn = on; this.gyro = null;
    if (on) window.addEventListener('deviceorientation', this.onOrient); else window.removeEventListener('deviceorientation', this.onOrient);
    return on;
  }
  private onOrient = (e: DeviceOrientationEvent) => {
    if (e.alpha == null || e.beta == null) return;
    if (!this.gyro) this.gyro = { a0: e.alpha, yaw0: this.yaw };
    this.yaw = wrap(this.gyro.yaw0 + (this.gyro.a0 - e.alpha));
    this.pitch = clamp(e.beta - 90, -85, 85);
  };

  static async vrSupported() {
    try { return !!(await (navigator as any).xr?.isSessionSupported('immersive-vr')); } catch { return false; }
  }
  async enterVR() {
    const session = await (navigator as any).xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
    await this.renderer.xr.setSession(session);
    const ray = new THREE.Raycaster();
    for (let i = 0; i < 2; i++) {
      const ctrl = this.renderer.xr.getController(i);
      ctrl.addEventListener('select', () => {
        const m = new THREE.Matrix4().extractRotation(ctrl.matrixWorld);
        ray.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
        ray.ray.direction.set(0, 0, -1).applyMatrix4(m);
        const hit = ray.intersectObjects(this.vrGroup.children)[0];
        if (hit) this.onVRSelect?.(hit.object.userData.id);
      });
      this.scene.add(ctrl);
    }
  }

  snapshot(w = 480): string {
    const c = this.renderer.domElement, h = Math.round(w * c.height / c.width);
    const o = document.createElement('canvas'); o.width = w; o.height = h;
    o.getContext('2d')!.drawImage(c, 0, 0, w, h); return o.toDataURL('image/jpeg', 0.82);
  }

  dispose() {
    this.renderer.setAnimationLoop(null); this.ro.disconnect();
    window.removeEventListener('deviceorientation', this.onOrient);
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
}

const spriteCache = new Map<string, THREE.Texture>();
function spriteTexture(kind: HotspotKind) {
  if (spriteCache.has(kind)) return spriteCache.get(kind)!;
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 8; g.beginPath(); g.arc(64, 64, 50, 0, 7); g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 56px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(kind === 'scene' ? '➜' : kind === 'info' ? 'i' : '•', 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; spriteCache.set(kind, t); return t;
}
