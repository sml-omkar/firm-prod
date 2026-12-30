"use client";
// The one confirmation window used everywhere in FIRM (approvals, rejections, bulk actions, SAP steps, closing a cycle…).
// It is rendered inside the form that submits, so its confirm button simply submits that form.
import { useEffect } from "react";
import { useFormStatus } from "react-dom";

export type ConfirmTone = "primary" | "approve" | "danger";

export function ConfirmDialog({ open, title, items, message, reasonName, reasonLabel, confirmLabel, tone = "primary", onCancel }: {
  open: boolean; title: string; items?: string[]; message?: React.ReactNode;
  /** when set, a required reason box with this field name is shown */
  reasonName?: string; reasonLabel?: string;
  confirmLabel: string; tone?: ConfirmTone; onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-3 sm:items-center" onClick={onCancel} role="presentation">
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white p-5 text-left shadow-2xl">
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        {items && items.length > 0 && <p className="mt-1 text-sm text-slate-500">{items.slice(0, 12).join(", ")}{items.length > 12 ? ` +${items.length - 12} more` : ""}</p>}
        {message && <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{message}</div>}
        {reasonName && (
          <label className="field mt-4"><span>{reasonLabel ?? "Reason"}</span>
            <textarea name={reasonName} rows={3} required minLength={5} maxLength={300} autoFocus /></label>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-secondary">Cancel</button>
          <ConfirmButton label={confirmLabel} tone={tone} />
        </div>
      </div>
    </div>
  );
}

function ConfirmButton({ label, tone }: { label: string; tone: ConfirmTone }) {
  const { pending } = useFormStatus();
  const cls = tone === "danger" ? "btn-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2" : tone === "approve" ? "btn-primary !bg-emerald-600 hover:!bg-emerald-700" : "btn-primary";
  return <button type="submit" disabled={pending} className={cls}>{pending ? "Saving…" : label}</button>;
}
