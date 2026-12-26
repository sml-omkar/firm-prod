"use client";
// Clean approval screen: a list with the facts to decide on, tick cranes, then Approve selected / Reject selected.
// Each row also has its own Approve / Reject. Rejecting always asks for one reason.
import Link from "next/link";
import { useActionState, useEffect, useId, useState } from "react";
import { decideAction, type DecisionKind, type FormState } from "@/app/actions";
import type { RegisterRow } from "@/lib/queries";
import { SelectionBar } from "./SelectionBar";
import { Pill } from "./ui";
import { ConfirmDialog } from "./ConfirmDialog";
import { useBuName } from "./BuNames";
import { fmtDate, inr, pct, signedPct } from "@/lib/format";

const LABELS: Record<DecisionKind, { title: string; sub: string; yes: string; no: string; reason: string; excel: string }> = {
  noc: { title: "NOC – loans and hypothecation", sub: "Answer hypothecation for each crane. A hypothecated issue needs a NOC file; a hold needs what must be cleared.", yes: "Issue NOC", no: "Hold NOC", reason: "What must be cleared?", excel: "noc" },
  price: { title: "Prices to approve", sub: "Quotes sent by SCM. Sale benchmark is the higher of MPP and MRP; scrap benchmark is the Max scrap value.", yes: "Approve", no: "Reject", reason: "Why reject?", excel: "prices" },
  cso: { title: "BU awards to approve", sub: "Strategy proposes an award that isn't the best bid or is below the yield threshold.", yes: "Approve award", no: "Reject award", reason: "Why reject?", excel: "cso" },
  cbo: { title: "Claim-backs to decide", sub: "Business Team wants to rent these out instead of transfer or sale. Claims marked “Joint” compete with a BU bid and need both CBO and CSO.", yes: "Approve claim-back", no: "Reject", reason: "Why reject?", excel: "cbo" },
  claim: { title: "Claim-backs to decide", sub: "International claim-backs by a BU or Strategy, and domestic claims that compete with a BU bid (joint with CBO).", yes: "Approve claim-back", no: "Reject", reason: "Why reject?", excel: "claims" },
};

function Facts({ kind, r, formId, nocHyp, onNocHyp, onNocFile }: {
  kind: DecisionKind; r: RegisterRow; formId: string;
  nocHyp: Record<number, string>; onNocHyp: (id: number, value: string) => void; onNocFile: (id: number, file: File | null) => void;
}) {
  const buName = useBuName();
  const x = r.x;
  if (kind === "noc") return (<>
    <td className="text-slate-600">{x.registrationNo ?? "—"}<div className="text-xs text-slate-500">{x.serialNo ?? ""}</div></td>
    <td className="text-slate-600">{r.location ?? "—"}<div className="text-xs text-slate-500">{x.state ?? ""}</div></td>
    <td className="text-xs">
      {x.docs?.noc === "REJECTED" ? <span className="text-amber-700">On hold: {x.nocComment}</span> : <span className="text-slate-500">Catalogue {x.docs?.catalogue ? "✓" : "–"} · RC {x.docs?.rc ? "✓" : "–"}</span>}
      <div className="mt-2 space-y-1">
        <select name={`hypothecated_${r.id}`} form={formId} className="ci w-full" value={nocHyp[r.id] ?? ""} onChange={(e) => onNocHyp(r.id, e.target.value)} aria-label={`Hypothecated for ${r.equipmentId}`}>
          <option value="">Hypothecated?</option><option value="yes">Yes</option><option value="no">No</option>
        </select>
        {nocHyp[r.id] === "yes" && <input name={`nocFile_${r.id}`} form={formId} type="file" accept=".pdf,.png,.jpg,.jpeg" className="ci-file" onChange={(e) => onNocFile(r.id, e.target.files?.[0] ?? null)} aria-label={`NOC file for ${r.equipmentId}`} />}
        {nocHyp[r.id] === "no" && <div className="text-[11px] text-slate-500">No NOC upload needed to issue</div>}
      </div>
    </td>
  </>);
  if (kind === "price") {
    const scrap = x.saleMode === "SCRAP";
    const bench = scrap ? x.scrapBenchmark : x.saleBenchmark;
    const v = x.quote?.variance ?? null;
    const q = x.quote?.value ?? null;
    const gain = q !== null && x.wdv !== null ? q - x.wdv : null;
    return (<>
      <td><span className={`text-xs font-medium ${scrap ? "text-red-700" : "text-sky-700"}`}>{scrap ? "Scrap" : "Sale"}</span><div className="text-slate-700">{x.quote?.buyer}</div></td>
      <td className="num text-right text-xs text-slate-500">{scrap ? <>Max scrap {inr(x.maxScrap)}<br />Min scrap {inr(x.minScrap)}</> : <>MPP {inr(x.mpp)}<br />MRP {inr(x.mrp)}</>}</td>
      <td className="num text-right font-semibold text-slate-900">{inr(q)}{x.quote && x.quote.currency !== "INR" && x.quote.amount !== null && <div className="text-xs font-normal text-sky-700">{x.quote.currency} {x.quote.amount.toLocaleString("en-IN")} · International</div>}<div className="text-xs font-normal text-slate-500">vs {inr(bench)}</div></td>
      <td className={`num text-right font-semibold ${v === null ? "" : v < 0 ? "text-red-600" : "text-emerald-600"}`}>{v === null ? "—" : signedPct(v)}</td>
      <td className="num text-right text-xs">{x.wdv === null ? <span className="text-slate-500">—</span> : <><span className="text-slate-500">{inr(x.wdv)}</span><div className={gain === null ? "" : gain < 0 ? "text-red-600" : "text-emerald-600"}>{gain === null ? "" : `${gain < 0 ? "Loss" : "Gain"} ${inr(Math.abs(gain))}`}</div></>}</td>
    </>);
  }
  if (kind === "cso") {
    const live = x.bids.filter((b) => b.interested && (b.status === "ACTIVE"));
    const pick = live.find((b) => b.bu === x.awardBu);
    const best = live.filter((b) => b.yieldPct !== null).sort((a, b) => b.yieldPct! - a.yieldPct!)[0];
    return (<>
      <td><b className="text-slate-900">{buName(x.awardBu)}</b><div className="text-xs text-slate-500">{pick ? `${pick.currency} ${pick.rate?.toLocaleString("en-IN")}/m · ${pick.months} m · ${pct(pick.yieldPct, 2)}` : ""}</div></td>
      <td className="text-xs text-slate-600">{best && best.bu !== x.awardBu ? `${buName(best.bu)} · ${pct(best.yieldPct, 2)}` : "This is the best bid"}</td>
      <td className="max-w-[260px] text-xs text-slate-600">“{x.awardReason}”</td>
    </>);
  }
  const c = x.claim;
  const intl = c?.kind === "INTERNATIONAL";
  const left = (x.approverRole ?? "").split(",").filter(Boolean);
  return (<>
    <td>
      <div className="mb-1 flex flex-wrap gap-1">
        {intl ? <Pill tone="blue">International · {buName(c?.bu)}</Pill> : <Pill tone="slate">Domestic rental</Pill>}
        {!intl && c?.needsCso && <Pill tone="violet">Joint CBO + CSO{c.cboDecision === "APPROVED" ? " · CBO ✓" : ""}{c.csoDecision === "APPROVED" ? " · CSO ✓" : ""}</Pill>}
      </div>
      <b className="text-slate-900">{c?.customer}</b>
      <div className="text-xs text-slate-500">by {c?.createdBy} · {intl ? `start ${fmtDate(c?.startDate ?? null)}` : `SO expected ${fmtDate(c?.expectedSoDate ?? null)}`}{left.length === 2 ? " · waiting for both" : ""}</div>
    </td>
    <td className="num text-right">{intl ? <>{c?.currency} {c?.rate.toLocaleString("en-IN")}<div className="text-xs text-slate-500">{inr(c?.rateInr)} · {c?.months} months</div></> : <>{inr(c?.rate)}<div className="text-xs text-slate-500">{c?.months} months</div></>}</td>
    <td className="max-w-[260px] text-xs">{c?.conflict ? <span className="text-amber-700">{c.conflict}</span> : <span className="text-slate-500">Nothing else pending</span>}<div className="mt-1 text-slate-500">“{c?.reason}”</div></td>
  </>);
}
const HEAD: Record<DecisionKind, [string, boolean?][]> = {
  noc: [["Registration · serial"], ["Location"], ["Documents"]],
  price: [["Mode · buyer"], ["Reference values", true], ["Quote vs benchmark", true], ["Variance", true], ["WDV · gain / loss", true]],
  cso: [["Proposed award"], ["Best bid"], ["Strategy's reason"]],
  cbo: [["Claim"], ["Rate / month", true], ["Competes with · reason"]],
  claim: [["Claim"], ["Rate / month", true], ["Competes with · reason"]],
};

export function ApprovalList({ kind, rows }: { kind: DecisionKind; rows: RegisterRow[] }) {
  const L = LABELS[kind];
  const [state, action] = useActionState<FormState, FormData>(decideAction, null);
  const formId = useId();
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<null | "approve" | "reject">(null);
  const [only, setOnly] = useState<number | null>(null); // a single row's own button
  const [nocHyp, setNocHyp] = useState<Record<number, string>>({});
  const [nocFiles, setNocFiles] = useState<Record<number, File | null>>({});
  const [local, setLocal] = useState<string | null>(null);
  const key = rows.map((r) => r.id).join(",");
  useEffect(() => { setSel(new Set()); setMode(null); setOnly(null); setNocHyp({}); setNocFiles({}); setLocal(null); }, [key]);
  useEffect(() => { setMode(null); setOnly(null); setLocal(null); }, [state]);
  const ids = only !== null ? [only] : [...sel];
  const toggle = (id: number) => setSel((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const all = rows.length > 0 && sel.size === rows.length;
  const start = (m: "approve" | "reject", id?: number) => {
    if (kind === "noc") {
      const target = id === undefined ? [...sel] : [id];
      const names = (list: number[]) => list.map((i) => rows.find((r) => r.id === i)?.equipmentId ?? `#${i}`).join(", ");
      const missingHyp = target.filter((i) => !nocHyp[i]);
      if (missingHyp.length) { setLocal(`Select whether each crane is hypothecated: ${names(missingHyp)}.`); return; }
      if (m === "approve") {
        const missingFile = target.filter((i) => nocHyp[i] === "yes" && !nocFiles[i]);
        if (missingFile.length) { setLocal(`Upload the NOC document for hypothecated crane(s): ${names(missingFile)}.`); return; }
      }
    }
    setLocal(null); setOnly(id ?? null); setMode(m);
  };
  const cancel = () => { setMode(null); setOnly(null); setLocal(null); };
  const word = (n: number) => `${n} crane${n === 1 ? "" : "s"}`;

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div><h2 className="text-[15px] font-semibold">{L.title}</h2><p className="mt-0.5 text-xs text-slate-500">{L.sub}</p></div>
        <Link href={`/bulk/${L.excel}`} className="btn-ghost">Use Excel</Link>
      </div>
      {(local || state?.error) && <p role="alert" className="mx-5 mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{local ?? state?.error}</p>}
      <div className="overflow-x-auto border-t border-slate-100">
        <table className="tbl">
          <thead><tr>
            <th className="w-10"><input type="checkbox" className="chk" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Select all" /></th>
            <th>Crane</th>{HEAD[kind].map(([h, right]) => <th key={h} className={right ? "text-right" : ""}>{h}</th>)}<th className="text-right">Waiting</th><th className="w-48 text-right"></th>
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className={sel.has(r.id) ? "sel" : ""}>
              <td><input type="checkbox" className="chk" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.equipmentId}`} /></td>
              <td className="min-w-[170px]"><Link href={`/cranes/${r.id}`} className="font-mono text-[13.5px] font-semibold tracking-tight text-slate-900 hover:text-brand">{r.equipmentId}</Link>
                <div className="text-xs text-slate-500">{r.x.make} {r.x.model} · {r.x.capacityT} T · {r.yom}</div>
                <div className="mt-2 flex gap-2 md:hidden">
                  <button type="button" onClick={() => start("approve", r.id)} className="rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">{L.yes}</button>
                  <button type="button" onClick={() => start("reject", r.id)} className="rounded-md bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 ring-1 ring-red-200">{L.no}</button>
                </div></td>
              <Facts kind={kind} r={r} formId={formId} nocHyp={nocHyp}
                onNocHyp={(id, value) => { setNocHyp((p) => ({ ...p, [id]: value })); setNocFiles((p) => ({ ...p, [id]: null })); setLocal(null); }}
                onNocFile={(id, file) => { setNocFiles((p) => ({ ...p, [id]: file })); setLocal(null); }} />
              <td className={`num text-right text-xs ${r.daysInStage > 3 ? "font-semibold text-red-600" : "text-slate-500"}`}>{r.daysInStage} d</td>
              <td className="whitespace-nowrap text-right">
                <button type="button" onClick={() => start("approve", r.id)} className="rounded-md px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50">{L.yes}</button>
                <button type="button" onClick={() => start("reject", r.id)} className="rounded-md px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50">{L.no}</button>
              </td>
            </tr>))}</tbody>
        </table>
      </div>

      {/* bulk bar */}
      {!mode && (
        <SelectionBar count={sel.size} onClear={() => setSel(new Set())}>
          <button type="button" onClick={() => start("approve")} className="bar-btn bar-btn-go">{L.yes} ({sel.size})</button>
          <button type="button" onClick={() => start("reject")} className="bar-btn">{L.no} ({sel.size})</button>
        </SelectionBar>
      )}

      {/* the same confirmation window as everywhere else */}
      <form id={formId} action={action} encType="multipart/form-data">
        <input type="hidden" name="kind" value={kind} />{mode && <input type="hidden" name="decision" value={mode} />}
        {ids.map((i) => <input key={i} type="hidden" name="ids" value={i} />)}
        {mode === "approve" && <input type="hidden" name="reason" value="" />}
        <ConfirmDialog open={!!mode && ids.length > 0} onCancel={cancel}
          title={`${mode === "approve" ? L.yes : L.no} – ${word(ids.length)}`}
          items={rows.filter((r) => ids.includes(r.id)).map((r) => r.equipmentId)}
          message={mode === "approve" && kind === "price" ? `Total ${inr(rows.filter((r) => ids.includes(r.id)).reduce((s, r) => s + (r.x.quote?.value ?? 0), 0))}. The asset is then retired in SAP.` : undefined}
          reasonName={mode === "reject" ? "reason" : undefined} reasonLabel={L.reason}
          confirmLabel={`${mode === "approve" ? L.yes : L.no} ${word(ids.length)}`} tone={mode === "approve" ? "approve" : "danger"} />
      </form>
    </section>
  );
}
