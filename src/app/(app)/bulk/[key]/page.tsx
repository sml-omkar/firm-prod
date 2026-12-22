import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { getBulk, getSpec } from "@/lib/bulk";
import { AccessDenied } from "@/lib/actor";
import { Card, PageHead, Pill } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { bulkApplyAction, bulkPreviewAction } from "@/app/actions";
import { fmtDateTime } from "@/lib/format";

export default async function BulkAction({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ u?: string }> }) {
  const a = await requireActor();
  const { key } = await params;
  const { u } = await searchParams;
  let spec;
  try { spec = getSpec(a, key); } catch (e) { if (e instanceof AccessDenied) notFound(); throw e; }
  const n = (await spec.eligible(a)).length;
  const up = u ? await getBulk(a, u) : null;
  const okRows = up?.rows.filter((r) => !r.errors.length) ?? [];
  const badRows = up?.rows.filter((r) => r.errors.length) ?? [];
  const res = new Map((up?.results ?? []).map((r) => [r.line, r]));
  return (
    <>
      <PageHead back={{ href: "/bulk", label: "Back" }} crumbs={[{ href: "/", label: "Dashboard" }, { href: "/bulk", label: "Bulk upload" }, { label: spec.title }]}
        title={spec.title} sub={spec.description} />

      <ol className="mb-6 grid gap-4 md:grid-cols-3">
        <li className="card p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Step 1</p>
          <h2 className="mt-1 font-semibold">Download the Excel</h2>
          <p className="mt-1 text-sm text-slate-500">{n ? `Pre-filled with the ${n} crane${n > 1 ? "s" : ""} waiting for you, with the facts you need to decide.` : "No cranes are waiting for this action right now."}</p>
          <a href={`/api/bulk/${key}`} className={`btn-secondary mt-4 ${n ? "" : "pointer-events-none opacity-50"}`}>Download Excel ({n})</a>
        </li>
        <li className="card p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Step 2</p>
          <h2 className="mt-1 font-semibold">Fill the yellow columns</h2>
          <p className="mt-1 text-sm text-slate-500">Grey columns are for information. Drop-downs show the allowed values. Leave a row blank to skip a crane.</p>
        </li>
        <li className="card p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Step 3</p>
          <h2 className="mt-1 font-semibold">Upload and check</h2>
          <ActionForm action={bulkPreviewAction} hidden={{ key }} submit="Upload and check" className="mt-3">
            <input type="file" name="file" accept=".xlsx" required className="ci-file" />
          </ActionForm>
        </li>
      </ol>

      {up && (
        <Card title={up.results ? "Result" : "Check before applying"} sub={`${up.fileName} · uploaded ${fmtDateTime(up.createdAt)}`}
          actions={!up.results && okRows.length > 0 ? (
            <ActionForm action={bulkApplyAction} hidden={{ key, token: up.token }} submit={`Apply ${okRows.length} row${okRows.length > 1 ? "s" : ""}`}
              confirm={`Apply ${okRows.length} row(s)? Each is checked again as it is saved.${badRows.length ? ` ${badRows.length} row(s) with problems will be skipped.` : ""}`} />
          ) : up.results ? <Link href={`/bulk/${key}`} className="btn-secondary">Upload another file</Link> : undefined} pad={false}>
          <div className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3 text-sm">
            {up.results ? <>
              <Pill tone="green">{up.results.filter((r) => r.ok).length} saved</Pill>
              {up.results.some((r) => !r.ok) && <Pill tone="red">{up.results.filter((r) => !r.ok).length} not saved</Pill>}
            </> : <>
              <Pill tone="green">{okRows.length} ready</Pill>{badRows.length > 0 && <Pill tone="red">{badRows.length} with problems – fix in Excel and upload again</Pill>}
            </>}
          </div>
          <div className="max-h-[60vh] overflow-auto">
            <table className="tbl">
              <thead><tr><th>Row</th><th>Equipment ID</th><th>What will be saved</th><th>{up.results ? "Result" : "Check"}</th></tr></thead>
              <tbody>{up.rows.map((r) => { const x = res.get(r.line); const bad = x ? !x.ok : r.errors.length > 0; return (
                <tr key={r.line} className={bad ? "bg-red-50/50" : ""}>
                  <td className="num text-xs text-slate-500">{r.line}</td><td className="font-medium">{r.equipmentId || "—"}</td>
                  <td className="text-xs text-slate-600">{r.summary}</td>
                  <td className={`text-xs ${bad ? "text-red-700" : "text-emerald-700"}`}>{x ? (x.ok ? "✓ " : "✕ ") + x.text : r.errors.length ? r.errors.join(" ") : "✓ Ready"}</td>
                </tr>); })}</tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
