export type HotspotKind = 'scene' | 'info' | 'image' | 'video' | 'link' | 'lead';
export interface View { yaw: number; pitch: number; fov: number }
export interface Hotspot {
  id: string; kind: HotspotKind; yaw: number; pitch: number;
  title: string; text: string; target?: string; url?: string; image?: string; color?: string;
}
export interface Scene {
  id: string; name: string; image: string; thumb: string; initial: View;
  hotspots: Hotspot[]; pin?: { x: number; y: number }; north: number;
  /** multires: кубічні грані, рівні 512→faceMax, тайли 512 px; ключі ассетів `${prefix}/${level}/${face}/${i}_${j}` */
  tiles?: TileMeta;
  audio?: string;       // ассет MP3/OGG для аудіогіда
  narration?: string;   // текст для озвучки голосом браузера, якщо немає файлу
  pos3d?: [number, number, number]; // точка сцени в 3D-моделі (dollhouse)
}
export interface TileMeta { prefix: string; tile: number; levels: number[]; srcWidth: number }
export interface Tour {
  title: string; brand: string; logo?: string; start: string; scenes: Scene[];
  floorplan?: string; autoSeconds: number; rotateSpeed: number; idleRotate: boolean;
  webhook: string; trackEvents: boolean;
  music?: string;        // фонова музика (ассет)
  liveServer?: string;   // wss://… Cloudflare Worker для live-турів через інтернет
  model?: string;        // GLB-модель для dollhouse
}
/** assets: id -> dataURL (панорами, мініатюри, логотип, план, картинки хотспотів) */
export interface Project { version: 1; tour: Tour; assets: Record<string, string> }
