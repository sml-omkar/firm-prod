import Link from "next/link";
import { requireActor } from "@/lib/auth";
import { listCranes, listCycles } from "@/lib/queries";
import { CraneTable } from "@/components/CraneTable";
import { Card, Empty, PageHead } from "@/components/ui";
import { STAGES, STAGE_LABEL } from "@/lib/stages";

type View = "open" | "all" | "closed";

export default async function Cranes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const a = await requireActor();
  const sp = await searchParams;
  const view = (["open", "all", "closed"].includes(sp.view ?? "") ? sp.view : "open") as View;
  const onlyMine = sp.mine === "1";
  const bu = a.role === "BU";
  const cycles = bu ? [] : await listCycles(a);
  const cycleId = sp.cycle === "all" ? "all" : sp.cycle ? Number(sp.cycle) : undefined;
  const filters = { q: sp.q, stage: sp.stage, cycleId, cls: sp.cls, old: sp.old, deploy: sp.deploy } as const;
  let rows = await listCranes(a, { ...filters, view });
  if (onlyMine) rows = rows.filter((r) => r.mine);
  // Tab counts ignore the other filters, so one all-view read can supply all three.
  const countRows = await listCranes(a, { cycleId, view: "all" });
  const counts: Record<View, number> = {
    open: countRows.filter((r) => r.stage !== "CLOSED").length,
    closed: countRows.filter((r) => r.stage === "CLOSED").length,
    all: countRows.length,
  };
  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/cranes${p.size ? `?${p}` : ""}`;
  };
  const tabs: [View, string][] = bu ? [["open", "Open"], ["all", "All"]] : [["open", "In progress"], ["closed", "Closed"], ["all", "All"]];
  const anyFilter = sp.q || sp.stage || sp.cls || sp.old || sp.deploy;
  return (
    <>
      <PageHead crumbs={[{ href: "/", label: "Dashboard" }, { label: "Cranes" }]} title="Crane register"
        sub={bu ? "Cranes offered to your BU (including ones now heading to sale, which you can claim back) and cranes transferred to you." : "Every crane in the cycle, with the facts your role decides on."}
        actions={<a href={`/api/export${sp.cycle ? `?cycle=${sp.cycle}` : ""}`} className="btn-secondary">Download Excel</a>} />

      <form className="card mb-4 grid grid-cols-2 gap-2 p-3 sm:flex sm:flex-wrap sm:items-center">
        {view !== "open" && <input type="hidden" name="view" value={view} />}
        {onlyMine && <input type="hidden" name="mine" value="1" />}
        <div className="relative col-span-2 sm:w-72">
          <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input name="q" defaultValue={sp.q} placeholder="Search cranes…" className="input !pl-9" />
        </div>
        {!bu && <>
          <select name="stage" defaultValue={sp.stage ?? ""} className="input sm:!w-auto" aria-label="Stage"><option value="">Stage: all</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}</select>
          <select name="cls" defaultValue={sp.cls ?? ""} className="input sm:!w-auto" aria-label="Class"><option value="">Class: RG and NRG</option><option value="NRG">NRG only</option><option value="RG">RG only</option></select>
          <select name="old" defaultValue={sp.old ?? ""} className="input sm:!w-auto" aria-label="Age"><option value="">Age: any</option><option value="yes">Old fleet only</option></select>
          <select name="deploy" defaultValue={sp.deploy ?? ""} className="input sm:!w-auto" aria-label="Condition"><option value="">Condition: any</option><option value="yes">Deployable</option><option value="no">Non-Deployable</option><option value="pending">Not reviewed</option></select>
          {cycles.length > 1 && (
            <select name="cycle" defaultValue={sp.cycle ?? ""} className="input sm:!w-auto" aria-label="Cycle"><option value="">Current cycle</option><option value="all">All cycles</option>
              {cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)}
        </>}
        <button className="btn-secondary">Apply</button>
        {anyFilter && <Link href={href({ q: undefined, stage: undefined, cls: undefined, old: undefined, deploy: undefined })} className="btn-ghost">Clear filters</Link>}
      </form>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1">
            {tabs.map(([v, l]) => (
              <Link key={v} href={href({ view: v === "open" ? undefined : v })} className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm ${view === v ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
                {l} <span className="ml-1 text-xs text-slate-500">{counts[v]}</span>
              </Link>))}
          </div>
          <span className="text-sm text-slate-500">{rows.length} crane{rows.length === 1 ? "" : "s"}</span>
        </div>
        {a.role !== "ADMIN" && (
          <Link href={href({ mine: onlyMine ? undefined : "1" })} className="flex items-center gap-2 text-sm text-slate-600" role="switch" aria-checked={onlyMine}>
            <span className={`relative inline-flex h-5 w-9 rounded-full transition ${onlyMine ? "bg-brand" : "bg-slate-300"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${onlyMine ? "left-[18px]" : "left-0.5"}`} /></span>
            Only cranes waiting for me
          </Link>
        )}
      </div>


      {rows.length ? <Card pad={false}><CraneTable rows={rows} role={a.role} /></Card> : <Empty>No cranes match these filters.</Empty>}
    </>
  );
}
