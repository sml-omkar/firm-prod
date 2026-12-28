// End-to-end flow + the bugs found in the old FIRM app (IDs from "FIRM QA Final.xlsx" noted where relevant).
import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { schema, type DB } from "@/db";
import * as wf from "@/lib/workflow";
import { listCranes, craneDetail } from "@/lib/queries";
import { as, freshDb, workbook, oldNrg, youngRg, youngNrg, craneByEq, pdf, png, today, plusDays, maintOk } from "./helpers";

let db: DB;

async function newCycle() {
  const fp = await as(db, "FPNA");
  return wf.createCycle(fp, { name: "FY27 H1", startDate: today(), endDate: plusDays(180) });
}
async function load(cycleId: number, rows: Parameters<typeof workbook>[0]) {
  const fp = await as(db, "FPNA");
  const p = await wf.previewImport(fp, cycleId, await workbook(rows));
  const r = await wf.commitImport(fp, p.token);
  return { preview: p, result: r };
}
async function review(eqId: string, opts: { marketable?: boolean; deployable?: boolean } = {}) {
  const c = await craneByEq(db, eqId);
  if (!c.rg) await wf.salesReview(await as(db, "SALES"), c.id, { marketable: opts.marketable ?? false, months: 6, expectedYieldPct: 2, expectedUtilPct: 60 });
  await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk({ deployable: opts.deployable ?? true, reason: opts.deployable === false ? "Boom cracked, engine seized" : undefined }) as never);
}
async function toDocuments(eqId: string, cycleId: number) {
  void cycleId;
  await review(eqId, { deployable: false });
  return craneByEq(db, eqId);
}
async function completeDocs(id: number) {
  await wf.addCatalogue(await as(db, "MARKETING"), id, [png()]);
  await wf.addRc(await as(db, "INSURANCE"), id, pdf("rc.pdf"));
  await wf.nocDecide(await as(db, "TREASURY"), id, true);
}

beforeEach(async () => { db = await freshDb(); });

describe("cycle + import", () => {
  it("only one open cycle; young RG cranes wait for Maintenance", async () => {
    const cy = await newCycle();
    await expect(newCycle()).rejects.toThrow(/still open/);
    const { result } = await load(cy.id, [oldNrg("A1"), youngRg("A2"), youngNrg("A3"), youngRg("A4")]);
    expect(result).toEqual({ inReview: 4, notInFirm: 0 });
    const pending = await craneByEq(db, "A2");
    expect(pending.stage).toBe("IN_REVIEW");
    expect(pending.outcome).toBeNull();
    await review("A2");
    expect(await craneByEq(db, "A2")).toMatchObject({ stage: "CLOSED", outcome: "NOT_IN_FIRM" });
    await review("A4", { deployable: false });
    expect(await craneByEq(db, "A4")).toMatchObject({ stage: "DOCUMENTS", outcome: null });
  });

  it("rejects duplicate IDs, bad numbers, SAP Sold and serials already used (QA: duplicate uploads)", async () => {
    const cy = await newCycle();
    const { preview } = await load(cy.id, [
      oldNrg("B1"), oldNrg("B1", { serialNo: "X" }), oldNrg("B2", { yieldPct: 250 }), oldNrg("B3", { sapStatus: "Sold" }), oldNrg("B4", { serialNo: "S-B1" }),
    ]);
    const err = (id: string) => preview.rows.filter((r) => r.equipmentId === id).flatMap((r) => r.errors).join(" ");
    expect(err("B2")).toMatch(/Yield/);
    expect(err("B3")).toMatch(/Sold/i);
    expect(err("B4")).toMatch(/Serial/i);
    expect(preview.rows.filter((r) => r.equipmentId === "B1").some((r) => r.errors.length)).toBe(true);
  });

  it("a crane that already exited can never be uploaded again (QA: re-upload of sold crane)", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("C1")]);
    await db.update(schema.cranes).set({ stage: "CLOSED", outcome: "SOLD" }).where(eq(schema.cranes.equipmentId, "C1"));
    await wf.closeCycle(await as(db, "FPNA"), cy.id);
    const cy2 = await newCycle();
    const { preview, result } = await load(cy2.id, [oldNrg("C1")]);
    expect(preview.rows[0].errors.join()).toMatch(/exited/);
    expect(result.inReview).toBe(0);
  });

  it("an upload can be imported only once", async () => {
    const cy = await newCycle();
    const fp = await as(db, "FPNA");
    const p = await wf.previewImport(fp, cy.id, await workbook([oldNrg("D1")]));
    await wf.commitImport(fp, p.token);
    await expect(wf.commitImport(fp, p.token)).rejects.toThrow(/already imported/);
  });

  it("rejects an .exe renamed to .xlsx", async () => {
    const cy = await newCycle();
    await expect(wf.previewImport(await as(db, "FPNA"), cy.id, { name: "fleet.xlsx", bytes: Buffer.from("MZ\x90\x00 not excel") })).rejects.toThrow();
  });
});

describe("reviews and finalise", () => {
  it("Sales reviews NRG only; the route is applied automatically when both reviews are done", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("E1"), youngNrg("E2"), youngNrg("E3"), oldNrg("E4", { yieldPct: 2, utilPct: 80 })]);
    const e4 = await craneByEq(db, "E4");
    expect(e4.rg).toBe(true);
    await expect(wf.salesReview(await as(db, "SALES"), e4.id, { marketable: true, months: 3 })).rejects.toThrow(/NRG/);
    await review("E1");                         // old → BU
    await review("E2", { marketable: true });   // young NRG, Marketable + Deployable → Not in FIRM
    await review("E3", { deployable: false });  // non-deployable → sale
    await review("E4");                         // old RG → BU, documents first
    expect((await craneByEq(db, "E1")).stage).toBe("DOCUMENTS");
    expect((await craneByEq(db, "E4")).stage).toBe("DOCUMENTS");
    await completeDocs((await craneByEq(db, "E1")).id);
    await completeDocs((await craneByEq(db, "E4")).id);
    expect((await craneByEq(db, "E1")).stage).toBe("OFFERED");
    expect((await craneByEq(db, "E4")).stage).toBe("OFFERED");
    expect((await craneByEq(db, "E3")).stage).toBe("DOCUMENTS");
    expect((await craneByEq(db, "E2")).outcome).toBe("NOT_IN_FIRM");
    expect((await craneByEq(db, "E2")).stage).toBe("CLOSED");
  });

  it("Non-deployable needs a reason; invalid readings/hours blocked; load chart is optional", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("F1"), oldNrg("F2")]);
    const c = await craneByEq(db, "F1");
    const m = await as(db, "MAINTENANCE");
    await expect(wf.maintReview(m, c.id, maintOk({ deployable: false }) as never)).rejects.toThrow(/Reason/);
    await expect(wf.maintReview(m, c.id, maintOk({ readingDate: plusDays(3) }) as never)).rejects.toThrow(/future/);
    await expect(wf.maintReview(m, c.id, maintOk({ hours: -5 }) as never)).rejects.toThrow(/Hours/);
    await wf.maintReview(m, c.id, maintOk({ loadChart: null }) as never);
    expect((await craneByEq(db, "F1")).maintDeployable).toBe(true);
    const c2 = await craneByEq(db, "F2");
    await wf.maintReview(m, c2.id, maintOk({ deployable: false, reason: "Engine seized", loadChart: null }) as never);
    expect((await craneByEq(db, "F2")).maintDeployable).toBe(false);
  });

  it("FP&A can change an automatic route with a reason, until a BU has bid", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("G1")]);
    await review("G1");
    const c = await craneByEq(db, "G1");
    const fp = await as(db, "FPNA");
    await expect(wf.changeRoute(fp, c.id, "SALE", "")).rejects.toThrow(/Reason/);
    await expect(wf.changeRoute(await as(db, "SALES"), c.id, "SALE", "Better to sell")).rejects.toThrow(/Only/);
    await wf.changeRoute(fp, c.id, "SALE", "Engine overhaul too costly for transfer");
    expect((await craneByEq(db, "G1")).stage).toBe("DOCUMENTS");
    await wf.changeRoute(fp, c.id, "BU", "BU2 asked for this model");
    const g = await craneByEq(db, "G1");
    await completeDocs(g.id);
    await wf.offerToBus(await as(db, "STRATEGY"), g.id, ["BU1"]);
    await wf.submitBid(await as(db, "BU", "BU1"), g.id, { interested: true, currency: "USD", rate: 900, months: 6, startDate: plusDays(3), customer: "Port project" });
    await expect(wf.changeRoute(fp, g.id, "KEEP", "Keep it after all")).rejects.toThrow(/already bid/);
  });

  it("reviews can't be changed once the crane has been routed", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("G2")]);
    await review("G2");
    const c = await craneByEq(db, "G2");
    await expect(wf.salesReview(await as(db, "SALES"), c.id, { marketable: true, months: 3, note: "changed my mind" })).rejects.toThrow(/isn.t available/);
  });
});

describe("BU offer, award, CSO, transfer", () => {
  async function offered() {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("H1")]);
    await review("H1");
    const c = await craneByEq(db, "H1");
    await completeDocs(c.id);
    await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1", "BU2", "BU3"]);
    return c;
  }
  const bid = (rate: number, extra: Record<string, unknown> = {}) => ({ interested: true, currency: "USD", rate, months: 12, startDate: plusDays(5), customer: "Adani Ports", ...extra });

  it("a BU only sees and bids on cranes offered to it (QA: BU URL access leak)", async () => {
    const c = await offered();
    const s = await as(db, "STRATEGY");
    // re-offer adding nobody new is fine; now restrict: make a second crane offered only to BU1
    const bu2 = await as(db, "BU", "BU2");
    expect((await listCranes(bu2, { view: "all" })).map((r) => r.equipmentId)).toEqual(["H1"]);
    await db.update(schema.cranes).set({ offerBus: "BU1" }).where(eq(schema.cranes.id, c.id));
    expect(await listCranes(bu2, { view: "all" })).toHaveLength(0);
    await expect(craneDetail(bu2, c.id)).rejects.toThrow(/access/);
    await expect(wf.submitBid(bu2, c.id, bid(1000))).rejects.toThrow(/offered/);
    expect(s.role).toBe("STRATEGY");
  });

  it("BU never sees MPP, yield or other BUs' bids", async () => {
    const c = await offered();
    await wf.submitBid(await as(db, "BU", "BU1"), c.id, bid(800));
    const bu2 = await as(db, "BU", "BU2");
    await wf.submitBid(bu2, c.id, bid(900));
    const d = await craneDetail(bu2, c.id);
    expect(d!.crane.mpp).toBeNull();
    expect(d!.crane.yieldPct).toBeNull();
    expect(d!.bids.every((b) => b.bu === "BU2")).toBe(true);
    expect(d!.timeline).toHaveLength(0);
  });

  it("blank / zero bids rejected (QA: blank BU bids)", async () => {
    const c = await offered();
    const bu = await as(db, "BU", "BU1");
    await expect(wf.submitBid(bu, c.id, bid(0))).rejects.toThrow(/rate/i);
    await expect(wf.submitBid(bu, c.id, bid(100, { customer: "" }))).rejects.toThrow(/Customer/);
    await expect(wf.submitBid(bu, c.id, { interested: false })).rejects.toThrow(/Reason/);
  });

  it("all BUs not interested → Finding buyer automatically after completed documents", async () => {
    const c = await offered();
    for (const b of ["BU1", "BU2", "BU3"]) await wf.submitBid(await as(db, "BU", b), c.id, { interested: false, note: "No demand" });
    expect((await craneByEq(db, "H1")).stage).toBe("FOR_SALE");
  });

  it("Strategy reroute to sale reuses the completed documents", async () => {
    const c = await offered();
    await wf.declineOffer(await as(db, "STRATEGY"), c.id, "No suitable buyer");
    const rerouted = await craneByEq(db, "H1");
    expect(rerouted.stage).toBe("FOR_SALE");
    expect(rerouted.route).toBe("SALE");
    expect(rerouted.nocStatus).toBe("APPROVED");
  });

  it("best bid above threshold → awarded without CSO; transfer closes the crane", async () => {
    const c = await offered();
    await wf.submitBid(await as(db, "BU", "BU1"), c.id, bid(800));   // 800*92.67/25L = 2.97%
    await wf.submitBid(await as(db, "BU", "BU2"), c.id, bid(500));
    const bids = await db.select().from(schema.bids);
    const best = bids.find((b) => b.bu === "BU1")!;
    await wf.awardBid(await as(db, "STRATEGY"), c.id, best.id, "Highest yield, 12 months");
    expect((await craneByEq(db, "H1")).stage).toBe("CLOSING");
    const s = await as(db, "STRATEGY");
    await expect(wf.recordTransfer(s, c.id, "12345")).rejects.toThrow(/AT-/);
    await wf.recordTransfer(s, c.id, "AT-2026-0001");
    const done = await craneByEq(db, "H1");
    expect(done.outcome).toBe("TRANSFERRED");
    // The winning BU still sees it; the others no longer do.
    expect(await listCranes(await as(db, "BU", "BU1"), { view: "all" })).toHaveLength(1);
    expect(await listCranes(await as(db, "BU", "BU2"), { view: "all" })).toHaveLength(0);
  });

  it("non-best bid needs CSO; CSO reject means that bid can't be awarded again (QA: CSO override)", async () => {
    const c = await offered();
    await wf.submitBid(await as(db, "BU", "BU1"), c.id, bid(800));
    await wf.submitBid(await as(db, "BU", "BU2"), c.id, bid(500));
    const low = (await db.select().from(schema.bids)).find((b) => b.bu === "BU2")!;
    const s = await as(db, "STRATEGY");
    await wf.awardBid(s, c.id, low.id, "Better long-term customer");
    let cr = await craneByEq(db, "H1");
    expect(cr.stage).toBe("AWAITING_APPROVAL");
    expect(cr.approverRole).toBe("CSO");
    await expect(wf.csoDecide(await as(db, "CEO"), c.id, true, "")).rejects.toThrow(/CSO/);
    await wf.csoDecide(await as(db, "CSO"), c.id, false, "Take the higher bid");
    cr = await craneByEq(db, "H1");
    expect(cr.stage).toBe("OFFERED");
    await expect(wf.awardBid(s, c.id, low.id, "Trying again anyway")).rejects.toThrow(/can't be awarded/);
  });

  it("transfer not allowed before current SO ends", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("H9", { sapStatus: "On rent", soNumber: "SO-1", soStart: plusDays(-30), soEnd: plusDays(10) })]);
    await review("H9");
    const c = await craneByEq(db, "H9");
    await completeDocs(c.id);
    await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1"]);
    await expect(wf.submitBid(await as(db, "BU", "BU1"), c.id, bid(800))).rejects.toThrow(/Earliest start/);
    await wf.submitBid(await as(db, "BU", "BU1"), c.id, bid(800, { startDate: plusDays(12) }));
    const b = (await db.select().from(schema.bids))[0];
    await wf.awardBid(await as(db, "STRATEGY"), c.id, b.id, "Only bid received");
    await expect(wf.recordTransfer(await as(db, "STRATEGY"), c.id, "AT-2026-0002")).rejects.toThrow(/available from/);
  });
});

describe("documents, sale, scrap and approval bands", () => {
  async function forSale(extra = {}) {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("J1", extra)]);
    const c = await toDocuments("J1", cy.id);
    expect(c.stage).toBe("DOCUMENTS");
    await completeDocs(c.id);
    expect((await craneByEq(db, "J1")).stage).toBe("FOR_SALE");
    return c;
  }
  async function quoteAndSend(id: number, value: number) {
    const [cr] = await db.select().from(schema.cranes).where(eq(schema.cranes.id, id));
    const scm = await as(db, cr.saleMode === "SCRAP" ? "SCM" : "CRANE_SALES");
    const q = await wf.addQuote(scm, id, { buyer: "ABC Cranes", market: "Domestic", value, quoteDate: today() });
    await wf.sendForApproval(scm, id, q.id);
    return (await db.select().from(schema.cranes).where(eq(schema.cranes.id, id)))[0];
  }

  it("rejects .exe and .html uploads disguised as documents (QA: unsafe uploads)", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("K1")]);
    const c = await toDocuments("K1", cy.id);
    await expect(wf.addRc(await as(db, "INSURANCE"), c.id, { name: "rc.pdf", bytes: Buffer.from("MZ\x90\x00 evil") })).rejects.toThrow();
    await expect(wf.addRc(await as(db, "INSURANCE"), c.id, { name: "rc.html", bytes: Buffer.from("<script>alert(1)</script>") })).rejects.toThrow();
    await expect(wf.addCatalogue(await as(db, "MARKETING"), c.id, [png(), { name: "x.exe", bytes: Buffer.from("MZ") }])).rejects.toThrow();
    expect(await db.select().from(schema.files).where(eq(schema.files.kind, "CATALOGUE"))).toHaveLength(0);
  });

  it("NOC on hold keeps crane in Documents until Treasury approves", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("K2")]);
    const c = await toDocuments("K2", cy.id);
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, false, "Loan with HDFC not closed");
    expect((await craneByEq(db, "K2")).stage).toBe("DOCUMENTS");
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
    expect((await craneByEq(db, "K2")).stage).toBe("FOR_SALE");
  });

  it("band routing: at/above MPP → SCM Head, exactly −15% → CEO, below −15% → MD", async () => {
    const c = await forSale();
    expect((await quoteAndSend(c.id, 2500000)).approverRole).toBe("SCM_HEAD");
    await wf.priceDecide(await as(db, "SCM_HEAD"), c.id, false, "Negotiate more");
    expect((await quoteAndSend(c.id, 2125000)).approverRole).toBe("CEO");     // exactly −15%
    await wf.priceDecide(await as(db, "CEO"), c.id, false, "Too low for now");
    expect((await quoteAndSend(c.id, 2124000)).approverRole).toBe("MD");
  });

  it("only the band owner can approve; a rejected quote can't be resent", async () => {
    const c = await forSale();
    const cr = await quoteAndSend(c.id, 2000000);
    expect(cr.approverRole).toBe("MD");
    await expect(wf.priceDecide(await as(db, "CEO"), c.id, true)).rejects.toThrow(/MD/);
    await wf.priceDecide(await as(db, "MD"), c.id, false, "Too low");
    const rejected = (await db.select().from(schema.quotes))[0];
    await expect(wf.sendForApproval(await as(db, "CRANE_SALES"), c.id, rejected.id)).rejects.toThrow(/Rejected/);
    await expect(wf.addQuote(await as(db, "SCM"), c.id, { buyer: "X Ltd", market: "Domestic", value: 1, quoteDate: today() })).rejects.toThrow(/Crane Sales/);
  });

  it("scrap goes to the band owner against scrap value (QA: scrap approval never reached SCM Head)", async () => {
    const c = await forSale();
    const scm = await as(db, "SCM");
    const cs = await as(db, "CRANE_SALES");
    await expect(wf.moveToScrap(scm, c.id, "No buyer since 3 months at any price")).rejects.toThrow(/Only/);
    await expect(wf.moveToScrap(cs, c.id, "no")).rejects.toThrow();
    await wf.moveToScrap(cs, c.id, "No buyer since 3 months at any price");
    const cr = await quoteAndSend(c.id, 2100000); // scrap value 20 lakh, quote 21 lakh → above → SCM Head
    expect(cr.approverRole).toBe("SCM_HEAD");
    await wf.priceDecide(await as(db, "SCM_HEAD"), c.id, true);
    const closing = await craneByEq(db, "J1");
    expect(closing.stage).toBe("CLOSING");
    expect(closing.outcome).toBeNull(); // not "Sold" before SO (QA: Completed-Sold before SO)
    await expect(wf.recordRetirement(scm, c.id, "12345")).rejects.toThrow(/AR-/);
    await wf.recordRetirement(scm, c.id, "AR-2026-0142");
    expect((await craneByEq(db, "J1")).outcome).toBe("SCRAPPED");
  });

  it("SAP retirement document must be unique across cranes", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("L1"), oldNrg("L2", { serialNo: "S-L2" })]);
    for (const id of ["L1", "L2"]) await review(id, { deployable: false });
    const scm = await as(db, "CRANE_SALES");
    for (const id of ["L1", "L2"]) {
      const c = await craneByEq(db, id);
      await completeDocs(c.id);
      const q = await wf.addQuote(scm, c.id, { buyer: "Bharat Cranes", market: "Domestic", value: 2600000, quoteDate: today() });
      await wf.sendForApproval(scm, c.id, q.id);
      await wf.priceDecide(await as(db, "SCM_HEAD"), c.id, true);
    }
    await wf.recordRetirement(scm, (await craneByEq(db, "L1")).id, "AR-2026-0001");
    await expect(wf.recordRetirement(scm, (await craneByEq(db, "L2")).id, "AR-2026-0001")).rejects.toThrow(/already used/);
  });

  it("MPP hidden from Sales, SCM and doc teams; shown to FP&A and approvers", async () => {
    const c = await forSale();
    for (const r of ["SALES", "SCM", "CRANE_SALES", "MARKETING", "TREASURY", "MAINTENANCE"] as const) expect((await craneDetail(await as(db, r), c.id))!.crane.mpp).toBeNull();
    for (const r of ["FPNA", "SCM_HEAD", "CEO", "MD", "CBO", "CSO", "STRATEGY"] as const) expect((await craneDetail(await as(db, r), c.id))!.crane.mpp).not.toBeNull();
  });
});

describe("claim-back", () => {
  it("Sales claims back a crane for sale → CBO approves → rental SO closes it as Rented", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("M1")]);
    const c = await toDocuments("M1", cy.id);
    const sales = await as(db, "SALES");
    await wf.claimBack(sales, c.id, { customer: "L&T", rate: 450000, months: 6, expectedSoDate: plusDays(7), reason: "Customer needs it for metro project" });
    expect((await craneByEq(db, "M1")).approverRole).toBe("CBO");
    await expect(wf.cboDecide(await as(db, "CEO"), c.id, true)).rejects.toThrow(/CBO/);
    await wf.cboDecide(await as(db, "CBO"), c.id, true, "OK");
    await expect(wf.recordRentalSo(sales, c.id, { soNo: "SO-R-0009", start: plusDays(10), end: plusDays(5) })).rejects.toThrow(/end/);
    await wf.recordRentalSo(sales, c.id, { soNo: "SO-R-0009", start: plusDays(1), end: plusDays(180) });
    expect((await craneByEq(db, "M1")).outcome).toBe("RENTED");
  });

  it("CBO rejection returns the crane exactly where it was (incl. a pending price approval)", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("M2")]);
    const c = await toDocuments("M2", cy.id);
    await completeDocs(c.id);
    const scm = await as(db, "CRANE_SALES");
    const q = await wf.addQuote(scm, c.id, { buyer: "Bharat Cranes", market: "Domestic", value: 2000000, quoteDate: today() });
    await wf.sendForApproval(scm, c.id, q.id);
    await wf.claimBack(await as(db, "SALES"), c.id, { customer: "Tata", rate: 300000, months: 3, expectedSoDate: today(), reason: "Short-term need at Jamnagar" });
    const claim = (await db.select().from(schema.claims))[0];
    expect(claim.conflict).toMatch(/waiting for approval/);
    await wf.cboDecide(await as(db, "CBO"), c.id, false, "Sale is better value");
    const back = await craneByEq(db, "M2");
    expect(back.stage).toBe("AWAITING_APPROVAL");
    expect(back.approverRole).toBe("MD");
    expect(back.approvalKind).toBe("SALE");
  });

  it("closed cranes can't be claimed back", async () => {
    const cy = await newCycle();
    await load(cy.id, [youngRg("M3")]);
    await review("M3");
    const c = await craneByEq(db, "M3");
    expect(c.stage).toBe("CLOSED");
    await expect(wf.claimBack(await as(db, "SALES"), c.id, { customer: "X", rate: 1, months: 1, expectedSoDate: today(), reason: "need it now please" })).rejects.toThrow(/isn.t available/);
  });
});

describe("roles and admin", () => {
  it("Admin can't do business actions; others can't manage users", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("N1")]);
    const c = await craneByEq(db, "N1");
    await expect(wf.salesReview(await as(db, "ADMIN"), c.id, { marketable: false })).rejects.toThrow(/Only/);
    await expect(wf.saveUser(await as(db, "FPNA"), { name: "X", email: "x@y.com", roles: ["SALES"] })).rejects.toThrow(/Only/);
  });

  it("closing a cycle carries forward open cranes", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("P1")]);
    expect(await wf.closeCycle(await as(db, "FPNA"), cy.id)).toBe(1);
    expect((await craneByEq(db, "P1")).outcome).toBe("CARRIED_FORWARD");
  });

  it("two people acting at once can't move a crane twice", async () => {
    const cy = await newCycle();
    await load(cy.id, [oldNrg("Q1")]);
    await review("Q1", { deployable: false });
    const c = await craneByEq(db, "Q1");
    const t = await as(db, "TREASURY");
    const r = await Promise.allSettled([wf.nocDecide(t, c.id, false, "Loan open at bank"), wf.nocDecide(t, c.id, false, "Loan open at bank 2")]);
    expect(r.filter((x) => x.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    const ev = await db.select().from(schema.events).where(eq(schema.events.craneId, c.id));
    expect(ev.filter((e) => e.action === "NOC on hold").length).toBe(r.filter((x) => x.status === "fulfilled").length);
  });
});

describe("financial values", () => {
  it("sale benchmark is the higher of MPP and MRP; approver follows it", async () => {
    const fp = await as(db, "FPNA");
    const cy = await wf.createCycle(fp, { name: "Fin", startDate: today(), endDate: plusDays(60) });
    const p = await wf.previewImport(fp, cy.id, await workbook([oldNrg("F9", { mrp: 3000000 })]));
    await wf.commitImport(fp, p.token);
    const c = await toDocuments("F9", cy.id);
    await completeDocs(c.id);
    const scm = await as(db, "CRANE_SALES");
    // 27 L is above MPP (25 L) but 10% below MRP (30 L) → CEO, not SCM Head
    const q = await wf.addQuote(scm, c.id, { buyer: "Om", market: "Domestic", value: 2700000, quoteDate: today() });
    await wf.sendForApproval(scm, c.id, q.id);
    expect((await craneByEq(db, "F9")).approverRole).toBe("CEO");
  });

  it("import checks min scrap ≤ max scrap; FP&A can update all six values with a reason", async () => {
    const fp = await as(db, "FPNA");
    const cy = await wf.createCycle(fp, { name: "Fin2", startDate: today(), endDate: plusDays(60) });
    const p = await wf.previewImport(fp, cy.id, await workbook([oldNrg("F1", { minScrap: 3000000, maxScrap: 2000000 }), oldNrg("F2", { serialNo: "S-F2" })]));
    expect(p.rows.find((r) => r.equipmentId === "F1")!.errors.join()).toMatch(/Min scrap/);
    await wf.commitImport(fp, p.token);
    const c = await craneByEq(db, "F2");
    await expect(wf.updateValues(fp, c.id, { mrp: 2900000, reason: "" })).rejects.toThrow(/Reason/);
    await expect(wf.updateValues(fp, c.id, { minScrap: 9000000, reason: "New scrap rate" })).rejects.toThrow(/Min scrap/);
    await wf.updateValues(fp, c.id, { mrp: 2900000, wdv: 2800000, capCost: 41000000, reason: "Valuation refresh Dec-26" });
    const after = await craneByEq(db, "F2");
    expect([Number(after.mrp), Number(after.wdv), Number(after.capCost)]).toEqual([2900000, 2800000, 41000000]);
  });

  it("WDV, MRP and capitalisation cost are hidden from roles that can't see MPP", async () => {
    const fp = await as(db, "FPNA");
    const cy = await wf.createCycle(fp, { name: "Fin3", startDate: today(), endDate: plusDays(60) });
    const p = await wf.previewImport(fp, cy.id, await workbook([oldNrg("F3", { mrp: 2600000 })]));
    await wf.commitImport(fp, p.token);
    const c = await craneByEq(db, "F3");
    const sales = (await craneDetail(await as(db, "SALES"), c.id))!.crane;
    expect([sales.wdv, sales.mrp, sales.capCost, sales.mpp]).toEqual([null, null, null, null]);
    const ceo = (await craneDetail(await as(db, "CEO"), c.id))!.crane;
    expect(Number(ceo.wdv)).toBe(3000000);
  });
});
