"use client";
import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/app/actions";

type Action = (s: FormState, f: FormData) => Promise<FormState>;

/** Business Team review with forecast fields enabled only for a marketable crane. */
export function SalesReviewForm({ action, hidden, submit, marketable, months, expectedYieldPct, expectedUtilPct }: {
  action: Action; hidden: Record<string, string | number>; submit: string;
  marketable: boolean | null; months?: number | null; expectedYieldPct?: number | string | null; expectedUtilPct?: number | string | null;
}) {
  const [state, formAction] = useActionState(action, null);
  const [decision, setDecision] = useState(marketable === null ? "" : marketable ? "yes" : "no");
  const [monthsValue, setMonthsValue] = useState(months === null || months === undefined ? "" : String(months));
  const [yieldValue, setYieldValue] = useState(expectedYieldPct === null || expectedYieldPct === undefined ? "" : String(expectedYieldPct));
  const [utilValue, setUtilValue] = useState(expectedUtilPct === null || expectedUtilPct === undefined ? "" : String(expectedUtilPct));
  const [noteValue, setNoteValue] = useState("");
  useEffect(() => { if (state?.ok) setNoteValue(""); }, [state]);
  useEffect(() => {
    setDecision(marketable === null ? "" : marketable ? "yes" : "no");
    setMonthsValue(months === null || months === undefined ? "" : String(months));
    setYieldValue(expectedYieldPct === null || expectedYieldPct === undefined ? "" : String(expectedYieldPct));
    setUtilValue(expectedUtilPct === null || expectedUtilPct === undefined ? "" : String(expectedUtilPct));
  }, [marketable, months, expectedYieldPct, expectedUtilPct]);
  const yes = decision === "yes";

  return (
    <form action={formAction} className="space-y-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
      <p className="text-sm text-slate-600">Can Business Team rent this crane out in the coming months?</p>
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="radio" name="marketable" value="yes" required checked={decision === "yes"} onChange={(e) => setDecision(e.target.value)} /> Marketable</label>
        <label className="flex items-center gap-2"><input type="radio" name="marketable" value="no" checked={decision === "no"} onChange={(e) => setDecision(e.target.value)} /> Not marketable</label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="field"><span>Expected rental (months)</span>
          <input name="months" type="number" min={1} step={1} required={yes} disabled={!yes} value={monthsValue} onChange={(e) => setMonthsValue(e.target.value)} />
        </label>
        <label className="field"><span>Expected yield (%)</span>
          <input name="expectedYieldPct" type="number" min={0} max={100} step="any" required={yes} disabled={!yes} value={yieldValue} onChange={(e) => setYieldValue(e.target.value)} />
          <small className="text-xs text-slate-500">Required if Marketable · 0–100</small>
        </label>
        <label className="field"><span>Expected utilisation (%)</span>
          <input name="expectedUtilPct" type="number" min={0} max={100} step="any" required={yes} disabled={!yes} value={utilValue} onChange={(e) => setUtilValue(e.target.value)} />
          <small className="text-xs text-slate-500">Required if Marketable · 0–100</small>
        </label>
      </div>
      <label className="field"><span>{marketable === null ? "Note (optional)" : "Reason for change"}</span><input name="note" maxLength={300} value={noteValue} onChange={(e) => setNoteValue(e.target.value)} /></label>
      {state?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.ok}</p>}
      <Submit label={submit} />
    </form>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className="btn-primary">{pending ? "Saving…" : label}</button>;
}
