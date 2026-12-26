"use client";
import { useActionState, useEffect, useState } from "react";
import type { FormState } from "@/app/actions";
import { ConfirmDialog } from "./ConfirmDialog";

type Action = (s: FormState, f: FormData) => Promise<FormState>;

/** Treasury NOC decision: hypothecation is always answered, and a hypothecated issue needs a NOC file. */
export function NocDecision({ action, hidden }: { action: Action; hidden: Record<string, string | number> }) {
  const [state, formAction] = useActionState(action, null);
  const [mode, setMode] = useState<null | "approve" | "reject">(null);
  const [hypothecated, setHypothecated] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => { setMode(null); setLocal(null); }, [state]);

  const start = (m: "approve" | "reject") => {
    if (!hypothecated) { setLocal("Select whether the crane is hypothecated before continuing."); return; }
    if (m === "approve" && hypothecated === "yes" && !file) {
      setLocal("Upload the NOC document before issuing NOC for a hypothecated crane.");
      return;
    }
    setLocal(null);
    setMode(m);
  };

  return (
    <form action={formAction} encType="multipart/form-data" className="space-y-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
      {mode && <input type="hidden" name="decision" value={mode} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field"><span>Is the crane hypothecated?</span>
          <select name="hypothecated" required value={hypothecated} onChange={(e) => { setHypothecated(e.target.value); setFile(null); setLocal(null); }}>
            <option value="">Select yes or no</option><option value="yes">Yes</option><option value="no">No</option>
          </select>
        </label>
        {hypothecated === "yes" && <label className="field"><span>NOC document (required to issue; optional for hold)</span>
          <input name="nocFile" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <small className="text-xs text-slate-500">PDF, PNG or JPG, up to 20 MB.</small>
        </label>}
      </div>
      {hypothecated === "no" && <p className="text-xs text-slate-500">Not hypothecated: NOC can be issued without an upload.</p>}
      {local && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{local}</p>}
      {state?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.ok}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => start("approve")} className="btn-primary !bg-emerald-600 hover:!bg-emerald-700">Give NOC</button>
        <button type="button" onClick={() => start("reject")} className="btn-danger-outline">Put on hold</button>
      </div>
      <ConfirmDialog open={mode === "approve"} title="Give NOC?" message={hypothecated === "yes" ? "The NOC document will be saved with this decision." : "The crane is marked as not hypothecated, so no NOC upload is required."} confirmLabel="Give NOC" tone="approve" onCancel={() => setMode(null)} />
      <ConfirmDialog open={mode === "reject"} title="Put NOC on hold?" reasonName="comment" reasonLabel="What must be cleared (needed to put on hold)" confirmLabel="Put on hold" tone="danger" onCancel={() => setMode(null)} />
    </form>
  );
}
