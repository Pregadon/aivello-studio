import { createRoot } from 'react-dom/client';
import App, { DATA_ID } from './App';
import { validProject } from './store';
import type { Project } from './types';
import './styles.css';

// Тур, вбудований експортом, читаємо й прибираємо з DOM ДО знімка сторінки,
// щоб знімок (основа наступного експорту) був «чистим» плеєром-редактором.
const el = document.getElementById(DATA_ID);
let initial: Project | null = null;
if (el) { try { const p = JSON.parse(el.textContent || ''); if (validProject(p)) initial = p; } catch { /* пошкоджено */ } el.remove(); }
// ZIP-сайт: <meta name="orbis-tour" content="tour.json"> — тур і файли лежать поруч
const meta = document.querySelector('meta[name="orbis-tour"]');
const tourUrl = meta?.getAttribute('content'); meta?.remove();
const selfHtml = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
const root = createRoot(document.getElementById('root')!);

(async () => {
  if (!initial && tourUrl) {
    try { const p = await (await fetch(tourUrl)).json(); if (validProject(p)) initial = p; }
    catch { document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;inset:auto 0 20px;text-align:center;color:#fff">tour.json: open this site over http(s)</p>'); }
  }
  const playOnly = !!initial && !new URLSearchParams(location.search).has('edit');
  if (initial) document.title = initial.tour.title;
  root.render(<App initial={initial} playOnly={playOnly} selfHtml={selfHtml} />);
})();
