import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Panel({ title, icon, right, children, className = '' }: { title?: string; icon?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-zinc-800 bg-zinc-900/60 ${className}`}>
      {title && (
        <header className="flex items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-zinc-200">
            {icon}
            {title}
          </h2>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'outline' | 'danger'; size?: 'sm' | 'md' };

export function Button({ variant = 'outline', size = 'md', className = '', children, ...rest }: BtnProps) {
  const base = 'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap';
  const sizes = size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-10 px-3.5 text-sm';
  const variants = {
    primary: 'bg-[var(--accent)] text-zinc-950 hover:brightness-110 active:brightness-95',
    ghost: 'text-zinc-300 hover:bg-zinc-800 active:bg-zinc-700',
    outline: 'border border-zinc-700 text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800/60',
    danger: 'border border-red-500/40 text-red-300 hover:bg-red-500/10',
  }[variant];
  return (
    <button className={`${base} ${sizes} ${variants} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Label({ children, htmlFor, hint }: { children: ReactNode; htmlFor?: string; hint?: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between gap-2 text-xs font-medium text-zinc-400">
      <span>{children}</span>
      {hint && <span className="font-normal text-zinc-500">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'w-full rounded-lg border border-zinc-700 bg-zinc-950/70 px-3 py-2 text-[15px] text-zinc-100 placeholder:text-zinc-600 focus:border-[var(--accent)] focus:outline-none';

export function Segmented<T extends string | number>({ value, options, onChange, id }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; id?: string }) {
  return (
    <div id={id} role="radiogroup" className="flex flex-wrap gap-1 rounded-lg border border-zinc-800 bg-zinc-950/60 p-1">
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`min-h-[34px] flex-1 rounded-md px-2.5 text-xs font-medium transition ${o.value === value ? 'bg-[var(--accent)] text-zinc-950' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Badge({ children, tone = 'zinc' }: { children: ReactNode; tone?: 'zinc' | 'accent' | 'green' | 'amber' | 'red' }) {
  const t = {
    zinc: 'bg-zinc-800 text-zinc-300',
    accent: 'accent-soft text-[var(--accent)]',
    green: 'bg-emerald-500/15 text-emerald-300',
    amber: 'bg-amber-500/15 text-amber-300',
    red: 'bg-red-500/15 text-red-300',
  }[tone];
  return <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${t}`}>{children}</span>;
}

export const fmtTime = (s: number) => {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(r % 1 ? 1 : 0).padStart(r % 1 ? 4 : 2, '0')}`;
};
