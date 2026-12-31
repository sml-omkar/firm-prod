import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { activeCycle, dashboard, listCranes, type RegisterRow } from "@/lib/queries";
import { Card, Empty, PageHead, StageChip, Stat } from "@/components/ui";
import { CraneTable } from "@/components/CraneTable";
import { SalesGrid, MaintGrid, OfferGrid, FileGrid } from "@/components/Worklists";
import { ApprovalList } from "@/components/ApprovalList";
import { SapList } from "@/components/SapList";
import { OUTCOME_LABEL, STAGE_HELP, STAGE_LABEL, type Outcome } from "@/lib/stages";
import { inr, signedPct, fmtDate } from "@/lib/format";
import { activeBus, ROLE_LABEL, type Role } from "@/lib/roles";
import { specsFor, docKindFor } from "@/lib/bulk";

const LEADERS: Role[] = ["CEO", "MD", "CBO", "CSO", "SCM_HEAD", "FPNA", "STRATEGY"];
const HINT: Partial<Record<Role, string>> = {
  FPNA: "Upload the fleet, watch progress, fix MPP / scrap values and change routes where needed.",
  SALES: "Review NRG cranes, claim back cranes you can rent, and fetch rental SOs from SAP.",
  MAINTENANCE: "Record condition and readings for each crane under review; load chart is optional.",
  STRATEGY: "Offer cranes to international BUs, award the best bid and transfer them in SAP.",
  BU: "Cranes offered to your BU. Bid or decline before the window closes.",
  MARKETING: "Add catalogue photos and spec sheets for cranes going to sale or a BU offer.",
  INSURANCE: "Upload the RC for each crane going to sale or a BU offer.",
  TREASURY: "Issue NOC once loans / hypothecation are clear, or reject NOC to put the crane on hold with a reason.",
  CRANE_SALES: "Sell cranes: collect buyer quotes, send the best one for approval and retire the asset in SAP. Move to scrap if there is no buyer.",
  SCM: "Scrap only: collect scrap quotes, send the best one for approval and retire the asset in SAP.",
  SCM_HEAD: "Approve sale and scrap prices at or above the benchmark.",
  CEO: "Approve sale and scrap prices up to 15% below the benchmark.",
  MD: "Approve sale and scrap prices more than 15% below the benchmark.",
  CBO: "Decide claim-backs: domestic rental instead of transfer or sale.",
  CSO: "Approve BU awards that aren't the best bid or are below the yield threshold.",
};

type Section = { id: string; title: string; sub?: string; rows: RegisterRow[]; node: React.ReactNode };

export default async function Home() {
  const a = await requireActor();
  if (a.role === "ADMIN") redirect("/admin/users");
  const r = a.role;
  const cy = await activeCycle();
  const all = await listCranes(a, { view: "open" });
  const mine = all.filter((x) => x.mine);
  const d = LEADERS.includes(r) ? await dashboard(cy?.id ?? null, a) : null;

  const sections: Section[] = [];
  const table = (id: string, title: string, sub: string, rows: RegisterRow[], cols?: string[]) => {
    if (rows.length) sections.push({ id, title, sub, rows, node: <Card key={id} title={title} sub={sub} pad={false}><CraneTable rows={rows} role={r} cols={cols} /></Card> });
  };
  const used = new Set<number>();
  const pick = (f: (x: RegisterRow) => boolean) => { const l = mine.filter((x) => !used.has(x.id) && f(x)); l.forEach((x) => used.add(x.id)); return l; };

  if (r === "SALES") {
    const rev = all.filter((x) => x.stage === "IN_REVIEW" && !x.x.rg); pick((x) => x.stage === "IN_REVIEW");
    if (rev.length) sections.push({ id: "review", title: "Sales review", rows: rev.filter((x) => x.x.salesMarketable === null), node: <SalesGrid key="s" rows={rev} /> });
    { const m = pick((x) => x.stage === "CLOSING"); if (m.length) sections.push({ id: "rental", title: "Rental SOs to fetch", rows: m, node: <SapList key="rso" kind="rental-so" rows={m} /> }); }
  }
  if (r === "MAINTENANCE") {
    // Keep reviewed rows available for changes and the Reviewed/All filters. The grid defaults to Not reviewed.
    const rev = all.filter((x) => x.stage === "IN_REVIEW");
    pick((x) => x.stage === "IN_REVIEW");
    if (rev.length) sections.push({ id: "review", title: "Maintenance review", rows: rev, node: <MaintGrid key="m" rows={rev} /> });
  }
  if (r === "STRATEGY") {
    const fresh = pick((x) => x.stage === "OFFERED" && x.x.offerBus.length === 0);
    if (fresh.length) sections.push({ id: "offer", title: "Ready to offer", rows: fresh, node: <OfferGrid key="o" rows={fresh} bus={activeBus().map((b) => ({ code: b.code, name: b.name }))} /> });
    table("award", "Bids to decide", "Compare BU bids (best yield in green) and award, or send to sale. Open a crane to act.", pick((x) => x.stage === "OFFERED"), ["crane", "perf", "bids", "strategyActions", "stage", "days"]);
    { const m = pick((x) => x.stage === "CLOSING"); if (m.length) sections.push({ id: "transfer", title: "Transfers in SAP", rows: m, node: <SapList key="tr" kind="transfer" rows={m} /> }); }
  }
  if (r === "MARKETING") { const m = pick((x) => x.stage === "DOCUMENTS"); if (m.length) sections.push({ id: "docs", title: "Catalogues needed", rows: m, node: <FileGrid key="c" rows={m} kind="cat" /> }); }
  if (r === "INSURANCE") { const m = pick((x) => x.stage === "DOCUMENTS"); if (m.length) sections.push({ id: "docs", title: "RCs needed", rows: m, node: <FileGrid key="rc" rows={m} kind="rc" /> }); }
  if (r === "TREASURY") { const m = pick((x) => x.stage === "DOCUMENTS"); if (m.length) sections.push({ id: "noc", title: "NOCs needed", rows: m, node: <ApprovalList key="n" kind="noc" rows={m} /> }); }
  if (r === "CRANE_SALES") {
    table("quotes", "Find buyers", "Documents are complete. Add buyer quotes and send the best one for approval. No buyer? Move it to scrap from the crane page.", pick((x) => x.stage === "FOR_SALE"), ["crane", "loc", "docs", "quotes", "stage", "days"]);
    { const m = pick((x) => x.stage === "CLOSING"); if (m.length) sections.push({ id: "so", title: "Sales to retire in SAP", rows: m, node: <SapList key="so" kind="retire" rows={m} /> }); }
  }
  if (r === "SCM") {
    table("quotes", "Scrap – get quotes", "Cranes moved to scrap by Crane Sales. Add scrap quotes and send the best one for approval.", pick((x) => x.stage === "FOR_SALE"), ["crane", "loc", "mode", "quotes", "stage", "days"]);
    { const m = pick((x) => x.stage === "CLOSING"); if (m.length) sections.push({ id: "so", title: "Scraps to retire in SAP", rows: m, node: <SapList key="so" kind="retire" rows={m} /> }); }
  }
  if (["SCM_HEAD", "CEO", "MD"].includes(r)) { const m = pick((x) => x.stage === "AWAITING_APPROVAL" && x.x.approvalKind === "SALE"); if (m.length) sections.push({ id: "prices", title: "Prices to approve", rows: m, node: <ApprovalList key="p" kind="price" rows={m} emphasizeActions={r === "MD"} /> }); }
  if (r === "CSO") { const m = pick((x) => x.stage === "AWAITING_APPROVAL" && x.x.approvalKind === "AWARD"); if (m.length) sections.push({ id: "awards", title: "BU awards", rows: m, node: <ApprovalList key="cso" kind="cso" rows={m} /> }); }
  if (r === "CSO") { const m = pick((x) => x.stage === "AWAITING_APPROVAL" && x.x.approvalKind === "CLAIM" && (x.x.approverRole ?? "").split(",").includes("CSO")); if (m.length) sections.push({ id: "cso-claims", title: "Claim-backs", rows: m, node: <ApprovalList kind="claim" rows={m} /> }); }
  if (r === "CBO") { const m = pick((x) => x.stage === "AWAITING_APPROVAL" && x.x.approvalKind === "CLAIM" && (x.x.approverRole ?? "").split(",").includes("CBO")); if (m.length) sections.push({ id: "claims", title: "Claim-backs", rows: m, node: <ApprovalList key="cbo" kind="cbo" rows={m} /> }); }
  if (r === "BU") table("offers", "Offers waiting for your reply", "Open a crane to bid or decline. You can change your reply until the window closes.", pick(() => true));
  const rest = mine.filter((x) => !used.has(x.id));
  table("other", "Other cranes waiting for you", "", rest);

  // FP&A watch-list: exceptions that need attention even though no action is "waiting" for FP&A.
  if (r === "FPNA" && d) {
    const missing = all.filter((x) => ["FOR_SALE", "DOCUMENTS", "OFFERED"].includes(x.stage) && (x.x.saleBenchmark === null || (x.x.saleMode === "SCRAP" && x.x.maxScrap === null)));
    table("missing", "Missing MPP / MRP / scrap values", "Approvals are blocked until these are filled (crane page or Bulk upload → Financial values).", missing, ["crane", "cls", "mpp", "stage"]);
    const held = all.filter((x) => x.stage === "DOCUMENTS" && x.x.docs?.noc === "REJECTED");
    table("held", "NOC on hold", "Treasury has put these on hold.", held, ["crane", "docs", "stage", "days"]);
    table("late", "Overdue", "Cranes past the time limit for their stage.", all.filter((x) => d.overdue.some((o) => o.id === x.id)), ["crane", "stage", "with", "days"]);
  }

  const exited = d ? d.byOutcome.filter((o) => ["TRANSFERRED", "SOLD", "SCRAPPED"].includes(o.outcome)).reduce((s, o) => s + o.n, 0) : 0;
  const bulk = specsFor(r).length > 0 || !!docKindFor(r);
  return (
    <>
      <PageHead eyebrow="Sanghvi Movers · FIRM" title="My actions" sub={HINT[r]} actions={bulk ? <Link href="/bulk" className="btn-secondary">Bulk upload</Link> : undefined} />
      {d && cy && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label={cy.name} value={d.total} hint={<>cranes in cycle · <Link className="underline" href={`/cycles/${cy.id}`}>open</Link></>} />
          <Stat label="Exited" value={exited} hint={d.byOutcome.filter((o) => o.n && ["TRANSFERRED", "SOLD", "SCRAPPED"].includes(o.outcome)).map((o) => `${OUTCOME_LABEL[o.outcome as Outcome]} ${o.n}`).join(" · ") || "transferred, sold or scrapped"} />
          {["FPNA", "SCM_HEAD", "CEO", "MD"].includes(r)
            ? <Stat label="Realised vs benchmark" value={inr(d.realised)} hint={d.benchmark ? `${signedPct(((d.realised - d.benchmark) / d.benchmark) * 100)} vs benchmark (higher of MPP/MRP; max scrap)` : "no approved prices yet"} />
            : <Stat label="In progress" value={d.byStage.filter((s) => s.stage !== "CLOSED").reduce((s, x) => s + x.n, 0)} hint="cranes not closed" />}
          <Stat label="Overdue" value={d.overdue.length} tone={d.overdue.length ? "red" : undefined} hint={`past the stage time limit${d.exceptions.length ? ` · ${d.exceptions.length} NOC on hold` : ""}`} />
          <Card title="Pipeline" className="sm:col-span-2 lg:col-span-4">
            <div className="flex flex-wrap gap-3">{d.byStage.map((s) => (
              <Link key={s.stage} href={s.stage === "CLOSED" ? "/cranes?view=closed" : `/cranes?stage=${s.stage}`} title={STAGE_HELP[s.stage]} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50">
                <StageChip stage={s.stage} /><span className="font-semibold num">{s.n}</span>
              </Link>))}</div>
          </Card>
        </div>
      )}
      {!cy && r === "FPNA" && <Card className="mb-6"><p className="text-sm">No open cycle. <Link href="/cycles" className="font-medium text-brand underline">Start a cycle</Link> and upload the fleet.</p></Card>}
      {sections.length === 0
        ? <Empty>Nothing waiting for you right now.{r === "BU" ? " New offers for your BU will appear here." : ""}</Empty>
        : <div className="space-y-6">{sections.map((s) => <div key={s.id} id={s.id} className="scroll-mt-20">{s.node}</div>)}</div>}
      <p className="mt-8 text-xs text-slate-500">Signed in as {ROLE_LABEL[r]}{cy ? ` · ${cy.name}, until ${fmtDate(cy.endDate)}` : ""}. Stages: {Object.values(STAGE_LABEL).join(" → ")}.</p>
    </>
  );
}
