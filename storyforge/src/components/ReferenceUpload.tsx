import { useRef, useState } from 'react';
import { ImagePlus, Trash2, UploadCloud } from 'lucide-react';
import type { ReferenceImage } from '../core/types';
import { Button, Label, Panel, Segmented, inputCls } from './ui';

const MAX_SIDE = 1280; // зменшуємо великі фото: менше токенів у vision-моделей і менше localStorage

async function fileToRef(file: File): Promise<ReferenceImage> {
  const src = await new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(fr.error);
    fr.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('Not an image'));
    i.src = src;
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(img, 0, 0, w, h);
  const dataUrl = c.toDataURL('image/jpeg', 0.86);
  return { name: file.name, mime: 'image/jpeg', dataUrl, width: w, height: h, note: '', role: 'character' };
}

export function ReferenceUpload({ value, onChange }: { value: ReferenceImage | null; onChange: (r: ReferenceImage | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState('');

  const take = async (f?: File | null) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return setErr('Please choose an image file (JPG, PNG, WebP).');
    if (f.size > 15 * 1024 * 1024) return setErr('Image is larger than 15 MB.');
    setErr('');
    try {
      onChange(await fileToRef(f));
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <Panel title="Reference image" icon={<ImagePlus size={15} className="text-[var(--accent)]" />} right={value && <span className="text-[11px] text-zinc-500">{value.width}×{value.height}</span>}>
      {!value ? (
        <button
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            take(e.dataTransfer.files?.[0]);
          }}
          className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-4 py-6 text-sm transition ${drag ? 'accent-line bg-zinc-800/60' : 'border-zinc-700 hover:border-zinc-500'}`}
        >
          <UploadCloud size={22} className="text-zinc-400" />
          <span className="text-zinc-300">Drop or choose a character, object or scene</span>
          <span className="text-xs text-zinc-500">Used for consistency in every scene prompt</span>
        </button>
      ) : (
        <div className="flex gap-3">
          <img src={value.dataUrl} alt="Reference" className="h-28 w-28 shrink-0 rounded-lg object-cover ring-1 ring-zinc-700" />
          <div className="flex flex-1 flex-col gap-2">
            <Segmented
              value={value.role}
              onChange={(role) => onChange({ ...value, role })}
              options={[
                { value: 'character', label: 'Character' },
                { value: 'object', label: 'Object' },
                { value: 'location', label: 'Location' },
              ]}
            />
            <div>
              <Label htmlFor="ref-note">Describe it (goes into prompts)</Label>
              <input id="ref-note" className={inputCls} value={value.note} onChange={(e) => onChange({ ...value, note: e.target.value })} placeholder="a small red robot with one round eye" />
            </div>
          </div>
        </div>
      )}
      {value && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={() => inputRef.current?.click()}>
            <ImagePlus size={14} /> Replace
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            <Trash2 size={14} /> Remove
          </Button>
        </div>
      )}
      {err && <p className="mt-2 text-xs text-red-300">{err}</p>}
      <input ref={inputRef} type="file" accept="image/*" hidden onChange={(e) => take(e.target.files?.[0])} />
    </Panel>
  );
}
