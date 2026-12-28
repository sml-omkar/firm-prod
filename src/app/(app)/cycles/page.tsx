import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { listCycles } from "@/lib/queries";
import { Card, Empty, PageHead } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { createCycleAction } from "../../actions";
import { fmtDate, todayIST, addDays } from "@/lib/format";

export default async function Cycles() {
  const a = await requireActor();
  if (a.role === "BU") notFound();
  const cycles = await listCycles(a);
  const open = cycles.find((c) => c.status === "OPEN");
  return (
    <>
      <PageHead crumbs={[{ href: "/", label: "Dashboard" }, { label: "Cycles" }]} title="Cycles" sub="One cycle open at a time. Cranes still open when a cycle closes are carried forward." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {cycles.length === 0 ? <Empty>No cycles yet.</Empty> : (
            <div className="overflow-x-auto card">
              <table className="tbl"><thead><tr><th>Cycle</th><th>Dates</th><th>Cranes</th><th>Open</th><th>Exited</th><th>Status</th></tr></thead>
                <tbody>{cycles.map((c) => (
                  <tr key={c.id}><td><Link href={`/cycles/${c.id}`} className="font-medium hover:text-brand">{c.name}</Link><div className="text-xs text-slate-500">{c.code}</div></td>
                    <td className="text-slate-600">{fmtDate(c.startDate)} – {fmtDate(c.endDate)}</td><td>{c.total}</td><td>{c.open}</td><td>{c.exited}</td>
                    <td>{c.status === "OPEN" ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">Open</span> : <span className="text-xs text-slate-500">Closed {fmtDate(c.closedAt)}</span>}</td></tr>))}
                </tbody></table>
            </div>
          )}
        </div>
        {a.role === "FPNA" && !open && (
          <Card title="Start a cycle">
            <ActionForm action={createCycleAction} submit="Create cycle">
              <label className="field"><span>Name</span><input name="name" required minLength={3} maxLength={80} placeholder="FY27 H1 Fleet Exit" /></label>
              <label className="field"><span>Start</span><input name="startDate" type="date" required defaultValue={todayIST()} /></label>
              <label className="field"><span>End</span><input name="endDate" type="date" required defaultValue={addDays(todayIST(), 180)} /></label>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
