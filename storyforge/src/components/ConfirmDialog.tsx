import { CircleDollarSign, ShieldAlert, X } from 'lucide-react';
import { fmtUsd } from '../core/cost';
import { Button } from './ui';

export interface ConfirmRequest {
  title: string;
  provider: string;
  lines: { label: string; value: string }[];
  usd: number;
  spent: number;
  budget: number;
  onConfirm: () => void;
}

/** Обовʼязкове підтвердження перед КОЖНИМ платним викликом. */
export function ConfirmDialog({ req, onClose }: { req: ConfirmRequest | null; onClose: () => void }) {
  if (!req) return null;
  const overBudget = req.budget > 0 && req.spent + req.usd > req.budget;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="w-full max-w-md rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <h3 id="confirm-title" className="flex items-center gap-2 text-lg font-semibold text-zinc-100">
            <CircleDollarSign size={20} className="text-[var(--accent)]" /> {req.title}
          </h3>
          <button onClick={onClose} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <p className="mt-1 text-sm text-zinc-400">This is a paid call to {req.provider}. Nothing is sent until you confirm.</p>
        <dl className="mt-4 divide-y divide-zinc-800 rounded-lg border border-zinc-800 text-sm">
          {req.lines.map((l) => (
            <div key={l.label} className="flex justify-between gap-3 px-3 py-2">
              <dt className="text-zinc-400">{l.label}</dt>
              <dd className="text-right font-mono text-zinc-200">{l.value}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-3 bg-zinc-950/60 px-3 py-2.5">
            <dt className="font-medium text-zinc-200">Estimated cost</dt>
            <dd className="font-mono text-base font-semibold text-[var(--accent)]">≈ {fmtUsd(req.usd)}</dd>
          </div>
          <div className="flex justify-between gap-3 px-3 py-2">
            <dt className="text-zinc-400">Session spent / budget</dt>
            <dd className="font-mono text-zinc-200">{fmtUsd(req.spent)} / {req.budget > 0 ? fmtUsd(req.budget) : '∞'}</dd>
          </div>
        </dl>
        {overBudget && (
          <p className="mt-3 flex gap-2 rounded-lg bg-red-500/10 p-2.5 text-sm text-red-200">
            <ShieldAlert size={16} className="mt-0.5 shrink-0" /> This would exceed the session budget. Raise it in API & Billing to continue.
          </p>
        )}
        <p className="mt-3 text-xs text-zinc-500">Estimate from token count and your price settings; the provider’s invoice is final.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} autoFocus>Cancel</Button>
          <Button variant="primary" disabled={overBudget} onClick={() => { req.onConfirm(); onClose(); }}>
            Confirm & run
          </Button>
        </div>
      </div>
    </div>
  );
}
