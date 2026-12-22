"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/actions";
import { ConfirmDialog } from "./ConfirmDialog";

type Action = (s: FormState, f: FormData) => Promise<FormState>;

/** Every action in FIRM is one of these: a form, one primary button, an inline result. */
export function ActionForm({
  action, children, submit, confirm, tone = "primary", className = "", hidden = {}, resetOnOk = true,
}: {
  action: Action; children?: React.ReactNode; submit: string; confirm?: string; tone?: "primary" | "danger" | "secondary";
  className?: string; hidden?: Record<string, string | number>; resetOnOk?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => { if (state?.ok && resetOnOk) ref.current?.reset(); setAsking(false); }, [state, resetOnOk]);
  return (
    <form ref={ref} action={formAction} className={`space-y-3 ${className}`}>
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
      {children}
      {state?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.ok}</p>}
      {confirm ? (<>
        <button type="button" className={tone === "danger" ? "btn-danger" : tone === "secondary" ? "btn-secondary" : "btn-primary"}
          onClick={() => { if (ref.current?.reportValidity()) setAsking(true); }}>{submit}</button>
        <ConfirmDialog open={asking} title={`${submit}?`} message={confirm} confirmLabel={submit} tone={tone === "danger" ? "danger" : "primary"} onCancel={() => setAsking(false)} />
      </>) : (
        <Submit label={submit} tone={tone} />
      )}
    </form>
  );
}

function Submit({ label, tone }: { label: string; tone: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={tone === "danger" ? "btn-danger" : tone === "secondary" ? "btn-secondary" : "btn-primary"}>
      {pending ? "Saving…" : label}
    </button>
  );
}

/** Approve / Reject on one crane – same dialog as the lists: rejecting asks for the reason there. */
export function Decision({ action, hidden, approveLabel = "Approve", rejectLabel = "Reject", reasonLabel = "Reason", confirm, title }: {
  action: Action; hidden: Record<string, string | number>; approveLabel?: string; rejectLabel?: string; reasonLabel?: string; confirm?: string; title?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const [mode, setMode] = useState<null | "approve" | "reject">(null);
  useEffect(() => setMode(null), [state]);
  return (
    <form action={formAction} className="space-y-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
      {mode && <input type="hidden" name="decision" value={mode} />}
      {state?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.ok}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setMode("approve")} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">{approveLabel}</button>
        <button type="button" onClick={() => setMode("reject")} className="btn-danger-outline">{rejectLabel}</button>
      </div>
      <ConfirmDialog open={mode === "approve"} title={`${approveLabel}${title ? ` – ${title}` : ""}?`} message={confirm} confirmLabel={approveLabel} tone="approve" onCancel={() => setMode(null)} />
      <ConfirmDialog open={mode === "reject"} title={`${rejectLabel}${title ? ` – ${title}` : ""}`} reasonName="comment" reasonLabel={reasonLabel} confirmLabel={rejectLabel} tone="danger" onCancel={() => setMode(null)} />
    </form>
  );
}
