import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { requireActor } from "@/lib/auth";
import { getDb, schema } from "@/db";
import { cycleEvents, stageCounts } from "@/lib/queries";
import { canSeeInactive } from "@/lib/access";
import { getImport } from "@/lib/workflow";
import { Card, PageHead, StageChip, Empty } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { closeCycleAction, commitImportAction, previewImportAction } from "../../../actions";
import { STAGES, OUTCOME_LABEL, type Outcome } from "@/lib/stages";
import { fmtDate, fmtDateTime } from "@/lib/format";

export default async function CyclePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const a = await requireActor();
  if (a.role === "BU") notFound();
  const { id } = await params;
  const sp = await searchParams;
  const db = await getDb();
  const [cy] = await db.select().from(schema.cycles).where(eq(schema.cycles.id, Number(id)));
  if (!cy) notFound();
  const counts = await stageCounts(cy.id, a);
  const n = (st: string) => counts.filter((x) => x.stage === st).reduce((s, x) => s + x.n, 0);
  const fp = a.role === "FPNA";
  const open = cy.status === "OPEN";
  const imp = fp && sp.import ? await getImport(a, sp.import).catch(() => null) : null;
  const routeVisible = [eq(schema.cranes.cycleId, cy.id), ...(canSeeInactive(a) ? [] : [eq(schema.cranes.active, true)])];
  const all = await db.select({ route: schema.cranes.route }).from(schema.cranes).where(and(...routeVisible));
  const routes = { BU: all.filter((x) => x.route === "BU").length, SALE: all.filter((x) => x.route === "SALE").length, KEEP: all.filter((x) => x.route === "KEEP").length };
  const log = await cycleEvents(cy.id);

  return (
    <>
      <PageHead crumbs={[{ href: "/", label: "Dashboard" }, { href: "/cycles", label: "Cycles" }, { label: cy.name }]} title={cy.name} sub={`${cy.code} · ${fmtDate(cy.startDate)} – ${fmtDate(cy.endDate)} · ${open ? "Open" : `Closed ${fmtDate(cy.closedAt)}`}`}
        actions={<Link href={`/cranes?view=all&cycle=${cy.id}`} className="btn-secondary">All cranes in this cycle</Link>} />

      <Card title="Where the cranes are" sub="Click a stage to see its cranes." className="mb-6">
        <div className="flex flex-wrap gap-3">
          {STAGES.filter((s) => s !== "CLOSED").map((s) => (
            <Link key={s} href={`/cranes?cycle=${cy.id}&stage=${s}`} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"><StageChip stage={s} /><b className="tabular-nums">{n(s)}</b></Link>
          ))}
          {counts.filter((x) => x.stage === "CLOSED").map((x) => (
            <Link key={x.outcome} href={`/cranes?view=closed&cycle=${cy.id}`} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50"><StageChip stage="CLOSED" outcome={x.outcome} /><b className="tabular-nums">{x.n}</b></Link>
          ))}
        </div>
      </Card>

      {fp && open && (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <Card title="Add cranes" actions={<a className="text-sm text-brand underline" href="/api/template">Download template</a>}>
            {sp.imported && <p className="mb-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Imported: {sp.imported.split("-")[0]} cranes under review. Young RG cranes require Maintenance before the Not in FIRM decision.</p>}
            <ActionForm action={previewImportAction} hidden={{ cycleId: cy.id }} submit="Check file">
              <p className="text-sm text-slate-600">Upload the fleet Excel. FIRM checks every row first; nothing is added until you confirm. RG cranes under the Old Fleet age require Maintenance; deployable ones are then marked Not in FIRM.</p>
              <label className="field"><span>Fleet file (.xlsx, up to 500 cranes)</span><input type="file" name="file" accept=".xlsx" required /></label>
            </ActionForm>
          </Card>
          <Card title="Close cycle">
            <p className="mb-3 text-sm text-slate-600">{counts.filter((x) => x.stage !== "CLOSED").reduce((s, x) => s + x.n, 0)} crane(s) still open will be marked <b>Carried forward</b>.</p>
            <ActionForm action={closeCycleAction} hidden={{ cycleId: cy.id }} submit="Close cycle" tone="danger" confirm="Close this cycle? Open cranes are carried forward and no more actions are possible in this cycle." />
          </Card>
        </div>
      )}

      {imp && !imp.usedAt && (() => {
        const ok = imp.rows.filter((r) => r.errors.length === 0);
        const bad = imp.rows.filter((r) => r.errors.length > 0);
        return (
          <Card title={`Check: ${imp.fileName}`} className="mb-6">
            <p className="mb-3 text-sm"><b className="text-emerald-700">{ok.length} ready</b> · <b className={bad.length ? "text-red-700" : ""}>{bad.length} with errors</b> (not imported – fix in Excel and upload again)</p>
            <div className="mb-4 max-h-96 overflow-auto rounded-lg border border-slate-200">
              <table className="tbl"><thead><tr><th>Row</th><th>Equipment ID</th><th>Result</th><th>Notes</th></tr></thead>
                <tbody>{imp.rows.map((r) => (
                  <tr key={r.row} className={r.errors.length ? "bg-red-50" : ""}><td>{r.row}</td><td>{r.equipmentId || "—"}</td>
                    <td className="text-xs">{r.errors.length ? "Error" : r.data!.active === false ? "Inactive → Maintenance review" : r.data!.rg && !r.data!.oldFleet ? "RG, not old → Maintenance review" : `${r.data!.rg ? "RG" : "NRG"}${r.data!.oldFleet ? " · Old Fleet" : ""} → review`}</td>
                    <td className="text-xs">{[...r.errors, ...r.warnings].join(" ")}</td></tr>))}
                </tbody></table>
            </div>
            {ok.length > 0 && <ActionForm action={commitImportAction} hidden={{ token: imp.token, cycleId: cy.id }} submit={`Import ${ok.length} crane${ok.length > 1 ? "s" : ""}`} />}
          </Card>
        );
      })()}

      <Card title="Routes set automatically" sub="Set as soon as the required Sales (NRG) and Maintenance reviews finish. BU-routed cranes complete these documents before Strategy. Young RG cranes close as Not in FIRM only when Maintenance marks them deployable. FP&A can change a route on the crane page or via Bulk upload → Change route." className="mb-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[["Under review", n("IN_REVIEW"), "IN_REVIEW"], ["Offer to BUs", routes.BU, ""], ["Sale / scrap", routes.SALE, ""], ["Retained in fleet", routes.KEEP, ""]].map(([l, v]) => (
            <div key={String(l)} className="rounded-xl border border-slate-200 px-4 py-3"><div className="text-xs text-slate-500">{l}</div><div className="mt-1 text-xl font-semibold num">{v}</div></div>))}
        </div>
      </Card>

      <Card title="Cycle log">
        {log.length === 0 ? <p className="text-sm text-slate-500">Nothing yet.</p> : (
          <ul className="space-y-2 text-sm">{log.map((e) => <li key={e.id}><b>{e.action}</b>{e.detail ? ` – ${e.detail}` : ""} <span className="text-xs text-slate-500">· {e.actorName} · {fmtDateTime(e.createdAt)}</span></li>)}</ul>
        )}
      </Card>
      <p className="mt-4 text-xs text-slate-500">Outcomes: {Object.values(OUTCOME_LABEL as Record<Outcome, string>).join(" · ")}</p>
    </>
  );
}
