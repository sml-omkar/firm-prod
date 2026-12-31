import Link from "next/link";
import type { RegisterRow } from "@/lib/queries";
import { StageChip, Pill } from "./ui";
import { ROLE_LABEL, buName, type Role } from "@/lib/roles";
import { fmtDate, inr, pct, signedPct, daysBetween, todayIST } from "@/lib/format";

type Col = { key: string; label: string; right?: boolean; cell: (r: RegisterRow) => React.ReactNode };
const dash = <span className="text-slate-300">—</span>;
const small = (t: React.ReactNode) => <span className="text-xs text-slate-500">{t}</span>;
const varTone = (v: number | null) => (v === null ? "" : v < 0 ? "text-red-700" : "text-emerald-700");

const crane: Col = {
  key: "crane", label: "Equipment", cell: (r) => (
    <div className="min-w-[190px]">
      <div className="flex items-center gap-2"><Link href={`/cranes/${r.id}`} className="font-mono text-[13.5px] font-semibold tracking-tight text-slate-900 hover:text-brand">{r.equipmentId}</Link>{r.active === false && <Pill tone="slate">Inactive</Pill>}</div>
      <div className="text-xs text-slate-500">{r.x.make} {r.x.model} · {r.x.capacityT} T {r.x.craneType} · {r.yom} ({r.age} y)</div>
    </div>
  ),
};
const cls: Col = { key: "cls", label: "Class", cell: (r) => <span className="whitespace-nowrap text-sm">{r.x.rg ? "RG" : "NRG"}{r.x.oldFleet ? <span className="text-slate-500"> · Old</span> : ""}</span> };
const perf: Col = { key: "perf", label: "Yield · Util.", cell: (r) => r.x.yieldPct === null ? dash : <span className="num whitespace-nowrap text-sm">{pct(r.x.yieldPct)} · {pct(r.x.utilPct)}</span> };
const stage: Col = { key: "stage", label: "Stage · status", cell: (r) => <div className="min-w-[190px] space-y-1"><StageChip stage={r.stage} outcome={r.outcome} /><div className="text-xs leading-snug text-slate-500">{r.sub || closedRef(r)}</div></div> };
const withCol: Col = { key: "with", label: "Waiting for", cell: (r) => r.pending.length ? <span className="text-xs font-medium text-slate-700">{r.pending.map((p) => (p === "BU" ? "BUs" : ROLE_LABEL[p])).join(", ")}</span> : dash };
const days: Col = { key: "days", label: "Days here", right: true, cell: (r) => r.stage === "CLOSED" ? dash : <span className={`num ${r.daysInStage > 7 ? "font-semibold text-red-700" : "text-slate-500"}`}>{r.daysInStage}</span> };
const loc: Col = { key: "loc", label: "Location", cell: (r) => r.location ? <div className="text-xs"><div className="text-slate-700">{r.location}</div><div className="text-slate-500">{r.x.state}{r.x.workingStatus ? ` · ${r.x.workingStatus}` : ""}</div></div> : dash };
const reviews: Col = { key: "reviews", label: "Sales · Maintenance", cell: (r) => (
  <div className="flex flex-col items-start gap-1">
    {r.active === false ? <Pill tone="slate">Inactive – Maintenance first</Pill> : r.x.rg ? small("Sales: not needed (RG)") : r.x.salesMarketable === null ? <Pill tone="amber">Sales pending</Pill> : r.x.salesMarketable ? <Pill tone="green">Marketable · {r.x.salesMonths} m</Pill> : <Pill>Not marketable</Pill>}
    {r.x.maintDeployable === null ? <Pill tone="amber">Maintenance pending</Pill> : r.x.maintDeployable ? <Pill tone="green">Deployable</Pill> : <span title={r.x.maintReason ?? ""}><Pill tone="red">Non-Deployable</Pill></span>}
  </div>) };
const maintInfo: Col = { key: "maint", label: "Condition · readings", cell: (r) => (
  <div className="text-xs">
    {r.x.maintDeployable === null ? <Pill tone="amber">Not reviewed</Pill> : r.x.maintDeployable ? <Pill tone="green">Deployable</Pill> : <Pill tone="red">Non-Deployable</Pill>}
    {r.x.maintReason && <div className="mt-1 max-w-[220px] text-slate-500">{r.x.maintReason}</div>}
    {r.x.hours !== null && <div className="mt-1 num text-slate-600">{r.x.hours.toLocaleString("en-IN")} h{r.x.km !== null ? ` · ${r.x.km.toLocaleString("en-IN")} km` : ""}{r.x.readingDate ? ` · ${fmtDate(r.x.readingDate)}` : ""}</div>}
    <div className="mt-1 text-slate-500">Load chart {r.x.hasLoadChart ? "✓ on file" : "optional"}</div>
  </div>) };
const mpp: Col = { key: "mpp", label: "MPP · MRP · WDV", right: true, cell: (r) => <div className="num text-xs leading-relaxed"><div className="text-sm font-medium text-slate-800">{inr(r.x.saleBenchmark)}</div>
  <div className="text-slate-500">MPP {inr(r.x.mpp)} · MRP {inr(r.x.mrp)}</div>{r.x.wdv !== null && <div className="text-slate-500">WDV {inr(r.x.wdv)}</div>}</div> };
const bidsCol: Col = { key: "bids", label: "BU bids", cell: (r) => {
  const live = r.x.bids.filter((b) => b.status === "ACTIVE" || b.status === "AWARDED");
  const best = Math.max(-1, ...live.filter((b) => b.interested && b.yieldPct !== null).map((b) => b.yieldPct!));
  if (!r.x.offerBus.length && !live.length) return small(r.stage === "OFFERED" ? "Not offered yet" : "—");
  return (
    <div className="min-w-[200px] space-y-0.5 text-xs">
      {live.map((b) => (
        <div key={b.id} className={b.interested && b.yieldPct === best ? "font-semibold text-emerald-700" : "text-slate-600"}>
          {buName(b.bu)}: {b.interested ? <>{b.currency} {b.rate?.toLocaleString("en-IN")}/m · {b.months} m{b.yieldPct !== null ? ` · ${pct(b.yieldPct, 2)}` : ""}</> : <span className="text-slate-500">not interested</span>}
        </div>))}
      {r.stage === "OFFERED" && r.x.offerBus.length > 0 && <div className="text-slate-500">{r.x.replies.length}/{r.x.offerBus.length} replied · closes {fmtDate(r.x.offerEnds)}</div>}
    </div>);
} };
const award: Col = { key: "award", label: "Proposed award", cell: (r) => {
  const b = r.x.bids.find((x) => x.bu === r.x.awardBu && x.status !== "REJECTED_BY_CSO");
  return b ? <div className="min-w-[200px] text-xs"><div className="font-medium text-slate-800">{buName(b.bu)} · {b.currency} {b.rate?.toLocaleString("en-IN")}/m · {pct(b.yieldPct, 2)}</div><div className="text-slate-500">“{r.x.awardReason}”</div></div> : dash;
} };
const claimCol: Col = { key: "claim", label: "Claim-back", cell: (r) => r.x.claim ? (
  <div className="min-w-[200px] text-xs"><div className="font-medium text-slate-800">{r.x.claim.customer} · {inr(r.x.claim.rate)}/m · {r.x.claim.months} m</div>
    <div className="text-slate-500">“{r.x.claim.reason}” – {r.x.claim.createdBy}</div>
    {r.x.claim.conflict && <div className="mt-0.5 text-amber-700">Competes with: {r.x.claim.conflict}</div>}</div>) : dash };
const docs: Col = { key: "docs", label: "Documents", cell: (r) => r.x.docs && ["DOCUMENTS", "FOR_SALE"].includes(r.stage) ? (
  <div className="flex flex-wrap gap-1"><Pill tone={r.x.docs.catalogue ? "green" : "slate"}>{r.x.docs.catalogue ? "✓ " : ""}Catalogue</Pill><Pill tone={r.x.docs.rc ? "green" : "slate"}>{r.x.docs.rc ? "✓ " : ""}RC</Pill>
    <Pill tone={r.x.docs.noc === "APPROVED" ? "green" : r.x.docs.noc === "REJECTED" ? "red" : "slate"}>{r.x.docs.noc === "APPROVED" ? "✓ " : ""}NOC{r.x.docs.noc === "REJECTED" ? " on hold" : ""}</Pill></div>) : dash };
const ids: Col = { key: "ids", label: "Registration · serial", cell: (r) => <div className="text-xs text-slate-600">{r.x.registrationNo ?? "—"}<br /><span className="text-slate-500">{r.x.serialNo ?? "—"}</span></div> };
const quotesCol: Col = { key: "quotes", label: "Best quote", right: true, cell: (r) => {
  const q = r.x.quote ?? r.x.bestQuote;
  if (!q) return small(["FOR_SALE"].includes(r.stage) ? "No quotes yet" : "—");
  return <div className="num text-right text-xs"><div className="text-sm font-semibold text-slate-800">{inr(q.value)}</div>
    {q.currency !== "INR" && q.amount !== null && <div className="text-slate-500">{q.currency} {q.amount.toLocaleString("en-IN")} · Intl</div>}
    {q.variance !== null && <div className={varTone(q.variance)}>{signedPct(q.variance)} vs {r.x.saleMode === "SCRAP" ? "max scrap" : "benchmark"}</div>}
    <div className="text-slate-500">{q.buyer}{r.x.quoteCount > 1 ? ` · ${r.x.quoteCount} quotes` : ""}</div></div>;
} };
const mode: Col = { key: "mode", label: "Sale / scrap", cell: (r) => ["FOR_SALE", "AWAITING_APPROVAL", "CLOSING"].includes(r.stage) || r.outcome === "SOLD" || r.outcome === "SCRAPPED" ? (
  <div className="text-xs"><Pill tone={r.x.saleMode === "SCRAP" ? "red" : "blue"}>{r.x.saleMode === "SCRAP" ? "Scrap" : "Sale"}</Pill>{r.x.maxScrap !== null && <div className="mt-1 text-slate-500">Scrap {inr(r.x.minScrap)} – {inr(r.x.maxScrap)}</div>}</div>) : dash };
const hoursCol: Col = { key: "hours", label: "Hours · location", cell: (r) => <div className="text-xs"><div className="num text-slate-700">{r.x.hours !== null ? `${r.x.hours.toLocaleString("en-IN")} h` : "—"}</div><div className="text-slate-500">{r.x.state ?? ""}</div></div> };
const avail: Col = { key: "avail", label: "Available from", cell: (r) => r.stage === "CLOSED" ? dash : <span className="text-xs">{r.x.available && r.x.available > todayIST() ? fmtDate(r.x.available) : "Now"}</span> };
const replyBy: Col = { key: "replyBy", label: "Reply by", cell: (r) => r.x.offerEnds && r.stage === "OFFERED" ? <span className="text-xs">{fmtDate(r.x.offerEnds)}<br /><span className="text-slate-500">{Math.max(0, daysBetween(todayIST(), r.x.offerEnds))} days left</span></span> : dash };
const yourReply: Col = { key: "yourReply", label: "Your reply", cell: (r) => {
  if (r.outcome === "TRANSFERRED") return <Pill tone="green">Transferred to you · {r.x.transferNo}</Pill>;
  if (r.stage === "CLOSING") return <Pill tone="green">Awarded to you – transfer pending</Pill>;
  if (r.stage === "AWAITING_APPROVAL" && r.x.approvalKind === "AWARD") return <Pill tone="blue">Your bid is being approved</Pill>;
  if (r.sub === "Your claim-back is with CSO") return <Pill tone="blue">Your claim-back is with CSO</Pill>;
  if (r.stage !== "OFFERED") return <span className="text-xs"><Pill tone="violet">Going to sale</Pill><br /><span className="text-slate-500">Open the crane to claim it back</span></span>;
  const b = r.x.bids.find((x) => x.status === "ACTIVE");
  if (!b) return <Pill tone="amber">Reply needed</Pill>;
  return <span className="text-xs">{b.interested ? `${b.currency} ${b.rate?.toLocaleString("en-IN")}/m · ${b.months} m` : "Not interested"}<br /><span className="text-slate-500">can change until window closes</span></span>;
} };
const strategyActions: Col = {
  key: "strategyActions", label: "Strategy actions", right: true,
  cell: (r) => r.stage === "OFFERED" ? <div className="flex flex-wrap justify-end gap-2">
    <Link href={`/cranes/${r.id}#your-action`} className="btn-primary min-h-9 px-3 py-1.5 text-xs" aria-label={`Go to ${r.equipmentId} Your action`}>Your action</Link>
    <Link href={`/cranes/${r.id}#send-to-sale`} className="btn-danger-outline min-h-9 px-3 py-1.5 text-xs" aria-label={`Send ${r.equipmentId} to sale`}>Send to sale</Link>
  </div> : dash,
};

function closedRef(r: RegisterRow) {
  return [r.x.retirementNo, r.x.soNo, r.x.transferNo, r.x.rentalSoNo].filter(Boolean).join(" · ") || (r.x.routeReason ?? "");
}

const COLS: Partial<Record<Role, Col[]>> & { default: Col[] } = {
  default: [crane, cls, perf, stage, withCol, days],
  SALES: [crane, cls, perf, loc, reviews, avail, stage, days],
  MAINTENANCE: [crane, cls, maintInfo, loc, stage, days],
  STRATEGY: [crane, cls, perf, maintInfo, avail, bidsCol, strategyActions, stage, days],
  CSO: [crane, perf, award, bidsCol, stage, days],
  CBO: [crane, perf, claimCol, bidsCol, stage, withCol, days],
  FPNA: [crane, cls, perf, mpp, reviews, avail, stage, withCol, days],
  MARKETING: [crane, loc, docs, stage, days],
  INSURANCE: [crane, ids, docs, stage, days],
  TREASURY: [crane, ids, docs, stage, days],
  CRANE_SALES: [crane, loc, avail, docs, quotesCol, stage, days],
  SCM: [crane, loc, avail, docs, mode, quotesCol, stage, days],
  SCM_HEAD: [crane, cls, perf, mpp, quotesCol, stage, withCol, days],
  CEO: [crane, cls, perf, mpp, quotesCol, stage, withCol, days],
  MD: [crane, cls, perf, mpp, quotesCol, stage, withCol, days],
  BU: [crane, hoursCol, avail, replyBy, yourReply],
  ADMIN: [crane, cls, stage, withCol, days],
};
export function colsFor(role: Role, override?: string[]) {
  const all = [crane, cls, perf, stage, withCol, days, loc, reviews, maintInfo, mpp, bidsCol, award, claimCol, docs, ids, quotesCol, mode, hoursCol, avail, replyBy, yourReply, strategyActions];
  return override ? override.map((k) => all.find((c) => c.key === k)!).filter(Boolean) : COLS[role] ?? COLS.default;
}

export function CraneTable({ rows, role, cols: override }: { rows: RegisterRow[]; role: Role; cols?: string[] }) {
  const cols = colsFor(role, override);
  const rest = cols.filter((c) => c.key !== "crane" && c.key !== "stage");
  const hasStage = cols.some((c) => c.key === "stage");
  return (
    <>
      {/* tablet / desktop */}
      <div className="hidden max-h-[72vh] overflow-auto md:block">
        <table className="tbl">
          <thead><tr>{cols.map((c) => <th key={c.key} className={c.right ? "text-right" : ""}>{c.label}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}>{cols.map((c) => <td key={c.key} className={c.right ? "text-right" : ""}>{c.cell(r)}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {/* phone */}
      <ul className="divide-y divide-slate-100 md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="p-4">
            <div className="flex items-start justify-between gap-3">
              {crane.cell(r)}
              {hasStage && <StageChip stage={r.stage} outcome={r.outcome} />}
            </div>
            {hasStage && r.sub && <p className="mt-2 text-xs text-slate-600">{r.sub}</p>}
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
              {rest.filter((c) => c.key !== "days" && c.key !== "strategyActions").slice(0, 4).map((c) => <div key={c.key} className="min-w-0"><dt className="text-[11px] uppercase tracking-wide text-slate-500">{c.label}</dt><dd className="mt-0.5 text-sm">{c.cell(r)}</dd></div>)}
            </dl>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Link href={`/cranes/${r.id}`} className="mr-1 inline-block text-sm font-medium text-brand">Open →</Link>
              {role === "STRATEGY" && r.stage === "OFFERED" && <>
                <Link href={`/cranes/${r.id}#your-action`} className="btn-primary min-h-9 px-3 py-1.5 text-xs" aria-label={`Go to ${r.equipmentId} Your action`}>Your action</Link>
                <Link href={`/cranes/${r.id}#send-to-sale`} className="btn-danger-outline min-h-9 px-3 py-1.5 text-xs" aria-label={`Send ${r.equipmentId} to sale`}>Send to sale</Link>
              </>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
