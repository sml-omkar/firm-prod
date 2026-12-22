import Link from "next/link";
import { BackButton } from "./Nav";
import type { Stage } from "@/lib/stages";
import { STAGE_LABEL, STAGE_TONE, STAGE_DOT, OUTCOME_LABEL, type Outcome } from "@/lib/stages";

const LOCK = <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
export function StageChip({ stage, outcome }: { stage: Stage; outcome?: string | null }) {
  const label = stage === "CLOSED" && outcome ? OUTCOME_LABEL[outcome as Outcome] : STAGE_LABEL[stage];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${STAGE_TONE[stage]}`}>
      {stage === "CLOSED" ? LOCK : <span className={`h-1.5 w-1.5 rounded-full ${STAGE_DOT[stage]}`} />}{label}
    </span>
  );
}
/** Soft coloured pill (status words, flags). */
export function Pill({ tone = "slate", children }: { tone?: "slate" | "green" | "red" | "amber" | "blue" | "violet"; children: React.ReactNode }) {
  const t = {
    slate: "bg-slate-50 text-slate-700 ring-slate-200", green: "bg-emerald-50 text-emerald-700 ring-emerald-200", red: "bg-red-50 text-red-700 ring-red-200",
    amber: "bg-amber-50 text-amber-800 ring-amber-200", blue: "bg-sky-50 text-sky-700 ring-sky-200", violet: "bg-violet-50 text-violet-700 ring-violet-200",
  }[tone];
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${t}`}>{children}</span>;
}
export function Card({ title, sub, children, actions, className = "", pad = true }: { title?: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode; actions?: React.ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`card ${pad ? "p-5" : "overflow-hidden"} ${className}`}>
      {(title || actions) && (
        <div className={`flex flex-wrap items-start justify-between gap-3 ${pad ? "mb-3" : "px-5 pb-3 pt-5"}`}>
          <div className="min-w-0"><h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900"><span className="h-4 w-1 rounded-full bg-brand" aria-hidden="true" />{title}</h2>{sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}</div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
export function KV({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
      {items.filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => (
        <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium text-slate-900">{v}</dd></div>
      ))}
    </dl>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-12 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">✓</span>
      <p className="mt-3 text-sm text-slate-600">{children}</p>
    </div>
  );
}
export function Stat({ label, value, hint, tone, href }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "red" | "green"; href?: string }) {
  const body = (
    <div className="card h-full p-5 transition hover:shadow-md">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-1.5 text-3xl font-semibold tracking-tight num ${tone === "red" ? "text-red-700" : tone === "green" ? "text-emerald-700" : "text-slate-900"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}
export function PageHead({ title, sub, back, crumbs, actions, eyebrow }: {
  title: React.ReactNode; sub?: React.ReactNode; back?: { href: string; label: string }; crumbs?: { href?: string; label: string }[]; actions?: React.ReactNode; eyebrow?: React.ReactNode;
}) {
  void crumbs; // the top bar shows where you are
  return (
    <div className="mb-6">
      {back && <div className="mb-3"><BackButton fallback={back.href} label={back.label} /></div>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand"><span className="h-1.5 w-1.5 rounded-full bg-brand" />{eyebrow ?? "FIRM cycle"}</p>
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-slate-900">{title}</h1>
          {sub && <p className="mt-1.5 text-sm text-slate-500">{sub}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}
