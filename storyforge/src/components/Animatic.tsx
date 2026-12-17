import { useEffect, useRef, useState } from 'react';
import { Pause, Play, SkipBack, Volume2, VolumeX } from 'lucide-react';
import type { ReferenceImage, Storyboard, StyleId } from '../core/types';
import { SceneFrame, Timeline } from './Scenes';
import { Button, fmtTime } from './ui';

/** Аніматик: програє storyboard у реальному хронометражі з субтитрами та (опційно) браузерним TTS — безкоштовно. */
export function Animatic({ sb, styleId, refImg, aspect, total, language }: { sb: Storyboard; styleId: StyleId; refImg: ReferenceImage | null; aspect: string; total: number; language: string }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tts, setTts] = useState(false);
  const raf = useRef(0);
  const last = useRef(0);
  const spoken = useRef(-1);

  const idx = Math.max(0, sb.scenes.findIndex((s) => t >= s.start && t < s.start + s.duration));
  const scene = sb.scenes[idx] ?? sb.scenes[0];

  useEffect(() => {
    if (!playing) return;
    last.current = performance.now();
    const loop = (now: number) => {
      const dt = (now - last.current) / 1000;
      last.current = now;
      setT((prev) => {
        const n = prev + dt;
        if (n >= total) {
          setPlaying(false);
          return total;
        }
        return n;
      });
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, total]);

  useEffect(() => {
    if (!playing || !tts || spoken.current === idx) return;
    spoken.current = idx;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(scene.narration);
      const code: Record<string, string> = { English: 'en', Ukrainian: 'uk', French: 'fr', German: 'de', Italian: 'it', Spanish: 'es' };
      u.lang = code[language] ?? 'en';
      u.rate = 1.05;
      speechSynthesis.speak(u);
    } catch {
      /* TTS недоступний */
    }
  }, [idx, playing, tts, scene, language]);

  useEffect(() => {
    if (!playing) {
      spoken.current = -1;
      try {
        speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }, [playing]);

  const toggle = () => {
    if (t >= total) setT(0);
    setPlaying((p) => !p);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="relative mx-auto w-full max-w-3xl">
        <SceneFrame scene={scene} styleId={styleId} refImg={refImg} aspect={aspect} large />
        <p className="pointer-events-none absolute inset-x-6 bottom-14 text-center text-[15px] font-medium leading-snug text-white [text-shadow:0_1px_3px_#000,0_0_12px_#000]">{scene.narration}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={toggle} aria-label={playing ? 'Pause' : 'Play animatic'}>
          {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? 'Pause' : 'Play animatic'}
        </Button>
        <Button variant="ghost" onClick={() => { setT(0); setPlaying(false); }} aria-label="Back to start">
          <SkipBack size={15} />
        </Button>
        <Button variant="ghost" onClick={() => setTts((v) => !v)} aria-pressed={tts} title="Browser text-to-speech (free, local)">
          {tts ? <Volume2 size={15} /> : <VolumeX size={15} />} Voice {tts ? 'on' : 'off'}
        </Button>
        <span className="ml-auto font-mono text-sm text-zinc-300">
          {fmtTime(t)} / {fmtTime(total)} · scene {idx + 1}/{sb.scenes.length}
        </span>
      </div>
      <Timeline scenes={sb.scenes} total={total} active={idx} playhead={t} onSelect={(i) => setT(sb.scenes[i].start + 0.01)} />
    </div>
  );
}
