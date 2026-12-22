"use client";
// Closing steps that come from SAP: Fetch SO (sale / scrap / claim-back rental) and Transfer in SAP (BU award).
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { sapAction, type SapKind, type FormState } from "@/app/actions";
import type { RegisterRow } from "@/lib/queries";
import { SelectionBar } from "./SelectionBar";
import { ConfirmDialog } from "./ConfirmDialog";
import { useBuName } from "./BuNames";
import { fmtDate, inr, todayIST, quoteMoney } from "@/lib/format";

const L: Record<SapKind, { title: string; sub: string; btn: string; confirm: string }> = {
  "rental-so": { title: "Claim-backs approved – fetch rental SO", sub: "Create the rental SO in SAP, then fetch it here. The crane closes as retained (rented domestically).", btn: "Fetch SO", confirm: "Fetch the rental SO from SAP and close" },
  retire: { title: "Prices approved – retire asset in SAP", sub: "Posts the asset retirement (sale or scrap) to SAP for the approved buyer and price, and closes the crane as sold or scrapped.", btn: "Retire in SAP", confirm: "Post the asset retirement in SAP and close" },
  transfer: { title: "Awarded to BUs – transfer in SAP", sub: "Posts the asset transfer to the BU in SAP and closes the crane. Not possible before the current SO ends.", btn: "Transfer in SAP", confirm: "Post the asset transfer in SAP and close" },
};
const blockedTransfer = (r: RegisterRow) => !!r.x.available && r.x.available > todayIST();

function Facts({ kind, r }: { kind: SapKind; r: RegisterRow }) {
  const buName = useBuName();
  if (kind === "rental-so") { const c = r.x.claim; return (<>
    <td><b className="text-slate-900">{c?.customer ?? "—"}</b><div className="text-xs text-slate-500">{c ? `${inr(c.rate)}/m · ${c.months} months` : ""}</div></td>
    <td className="text-xs text-slate-600">{fmtDate(c?.expectedSoDate ?? null)}</td>
    <td className="text-xs">{c?.dueDate ? <span className={c.dueDate < todayIST() ? "font-semibold text-red-600" : "text-slate-600"}>{fmtDate(c.dueDate)}</span> : "—"}</td>
  </>); }
  if (kind === "retire") { const q = r.x.bestQuote ?? r.x.quote; return (<>
    <td><span className={`text-xs font-medium ${r.x.saleMode === "SCRAP" ? "text-red-700" : "text-sky-700"}`}>{r.x.saleMode === "SCRAP" ? "Scrap" : "Sale"}</span><div className="text-slate-700">{q?.buyer ?? "—"}</div></td>
    <td className="num text-right font-semibold">{q ? quoteMoney(q) : "—"}</td>
    <td className="text-xs text-slate-500">{r.daysInStage} d since approval</td>
  </>); }
  const b = r.x.bids.find((x) => x.bu === r.x.awardBu);
  return (<>
    <td><b className="text-slate-900">{buName(r.x.awardBu)}</b><div className="text-xs text-slate-500">{b ? `${b.currency} ${b.rate?.toLocaleString("en-IN")}/m · ${b.months} m` : ""}</div></td>
    <td className="text-xs">{blockedTransfer(r) ? <span className="text-amber-700">From {fmtDate(r.x.available)} (available from)</span> : <span className="text-emerald-700">Ready now</span>}</td>
    <td className="text-xs text-slate-500">{b?.customer ?? ""}</td>
  </>);
}
const HEAD: Record<SapKind, [string, boolean?][]> = {
  "rental-so": [["Customer"], ["Expected SO"], ["SO due by"]],
  retire: [["Mode · buyer"], ["Approved price", true], ["Waiting"]],
  transfer: [["Awarded to"], ["Can transfer"], ["BU customer"]],
};

export function SapList({ kind, rows }: { kind: SapKind; rows: RegisterRow[] }) {
  const t = L[kind];
  const [state, action] = useActionState<FormState, FormData>(sapAction, null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [ask, setAsk] = useState<number[] | null>(null);
  const key = rows.map((r) => r.id).join(",");
  useEffect(() => { setSel(new Set()); setAsk(null); }, [key]);
  useEffect(() => { setAsk(null); }, [state]);
  const canDo = (r: RegisterRow) => kind !== "transfer" || !blockedTransfer(r);
  const all = rows.filter(canDo);
  const toggle = (id: number) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div><h2 className="text-[15px] font-semibold">{t.title}</h2><p className="mt-0.5 text-xs text-slate-500">{t.sub}</p></div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-500">SAP</span>
      </div>
      {state?.error && <p role="alert" className="mx-5 mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <div className="overflow-x-auto border-t border-slate-100">
        <table className="tbl">
          <thead><tr>
            <th className="w-10"><input type="checkbox" className="chk" checked={all.length > 0 && sel.size === all.length} onChange={() => setSel(sel.size === all.length ? new Set() : new Set(all.map((r) => r.id)))} aria-label="Select all" /></th>
            <th>Crane</th>{HEAD[kind].map(([h, right]) => <th key={h} className={right ? "text-right" : ""}>{h}</th>)}<th className="w-36 text-right"></th>
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : ""}>
              <td><input type="checkbox" className="chk" disabled={!canDo(r)} checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.equipmentId}`} /></td>
              <td className="min-w-[170px]"><Link href={`/cranes/${r.id}`} className="font-mono text-[13.5px] font-semibold tracking-tight text-slate-900 hover:text-brand">{r.equipmentId}</Link>
                <div className="text-xs text-slate-500">{r.x.make} {r.x.model} · {r.x.capacityT} T · {r.yom}</div>
                <button type="button" disabled={!canDo(r)} onClick={() => setAsk([r.id])} className="mt-2 rounded-md bg-brand-light px-2.5 py-1 text-xs font-medium text-brand disabled:opacity-40 md:hidden">{t.btn}</button></td>
              <Facts kind={kind} r={r} />
              <td className="text-right"><button type="button" disabled={!canDo(r)} onClick={() => setAsk([r.id])} className="rounded-md px-2.5 py-1 text-xs font-medium text-brand hover:bg-brand-light disabled:text-slate-300 disabled:hover:bg-transparent">{t.btn}</button></td>
            </tr>))}</tbody>
        </table>
      </div>
      {!ask && <SelectionBar count={sel.size} onClear={() => setSel(new Set())}>
        <button type="button" onClick={() => setAsk([...sel])} className="bar-btn bar-btn-primary">{t.btn} ({sel.size})</button>
      </SelectionBar>}
      <form action={action}>
        <input type="hidden" name="kind" value={kind} />{(ask ?? []).map((i) => <input key={i} type="hidden" name="ids" value={i} />)}
        <ConfirmDialog open={!!ask && ask.length > 0} onCancel={() => setAsk(null)}
          title={`${t.confirm} – ${ask?.length ?? 0} crane${ask?.length === 1 ? "" : "s"}?`}
          items={rows.filter((r) => ask?.includes(r.id)).map((r) => r.equipmentId)}
          message="The SAP document number is saved on each crane and the crane is closed. This can't be undone."
          confirmLabel={`${t.btn} (${ask?.length ?? 0})`} />
      </form>
    </section>
  );
}
