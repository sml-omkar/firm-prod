"use client";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { bulkDocsAction } from "@/app/actions";

export function DocsUpload() {
  const [state, action] = useActionState(bulkDocsAction, null);
  const [names, setNames] = useState<string[]>([]);
  return (
    <form action={action} className="space-y-4">
      <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-brand/50">
        <svg viewBox="0 0 24 24" className="h-8 w-8 text-slate-500" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
        <span className="mt-2 text-sm font-medium text-slate-700">{names.length ? `${names.length} file${names.length > 1 ? "s" : ""} chosen` : "Choose files (PDF, PNG, JPG)"}</span>
        <span className="text-xs text-slate-500">{names.slice(0, 6).join(", ")}{names.length > 6 ? ` +${names.length - 6} more` : ""}</span>
        <input type="file" name="files" multiple accept=".pdf,.png,.jpg,.jpeg" className="sr-only" onChange={(e) => setNames([...(e.target.files ?? [])].map((f) => f.name))} />
      </label>
      {state?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <Btn disabled={!names.length} />
      {state?.results && (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="tbl"><thead><tr><th>File</th><th>Crane</th><th>Result</th></tr></thead>
            <tbody>{state.results.map((r, i) => (
              <tr key={i}><td className="text-xs">{r.file}</td><td className="text-xs font-medium">{r.crane ?? "—"}</td>
                <td className={`text-xs ${r.ok ? "text-emerald-700" : "text-red-700"}`}>{r.ok ? "✓ " : "✕ "}{r.text}</td></tr>))}</tbody></table>
        </div>
      )}
    </form>
  );
}
function Btn({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <button className="btn-primary" disabled={pending || disabled}>{pending ? "Uploading…" : "Upload and match"}</button>;
}
