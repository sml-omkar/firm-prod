import { describe, it, expect, beforeEach } from "vitest";
import { type DB } from "@/db";
import * as wf from "@/lib/workflow";
import { craneDetail, listCranes } from "@/lib/queries";
import { as, freshDb, workbook, oldNrg, craneByEq, today, plusDays, pdf, png, maintOk } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); });

/** One crane taken to a price waiting for CEO, with a claim-back on a second crane and a BU award on a third. */
async function scenario() {
  const fp = await as(db, "FPNA");
  const cy = await wf.createCycle(fp, { name: "Vis", startDate: today(), endDate: plusDays(90) });
  const p = await wf.previewImport(fp, cy.id, await workbook([oldNrg("V1"), oldNrg("V2", { serialNo: "S2" }), oldNrg("V3", { serialNo: "S3" })]));
  await wf.commitImport(fp, p.token);
  const sales = await as(db, "SALES"), m = await as(db, "MAINTENANCE");
  for (const id of ["V1", "V2", "V3"]) {
    const c = await craneByEq(db, id);
    await wf.salesReview(sales, c.id, { marketable: false });
    await wf.maintReview(m, c.id, maintOk(id === "V1" ? { deployable: false, reason: "Engine seized" } : {}) as never);
  }
  const v1 = await craneByEq(db, "V1");
  await wf.addCatalogue(await as(db, "MARKETING"), v1.id, [png()]);
  await wf.addRc(await as(db, "INSURANCE"), v1.id, pdf());
  await wf.nocDecide(await as(db, "TREASURY"), v1.id, true);
  const scm = await as(db, "CRANE_SALES");
  const q = await wf.addQuote(scm, v1.id, { buyer: "Bharat Cranes", market: "Domestic", value: 2250000, quoteDate: today() });
  await wf.sendForApproval(scm, v1.id, q.id);
  const v2 = await craneByEq(db, "V2");
  await wf.claimBack(sales, v2.id, { customer: "L&T", rate: 400000, months: 6, expectedSoDate: plusDays(5), reason: "Metro project needs it" });
  const v3 = await craneByEq(db, "V3");
  await wf.addCatalogue(await as(db, "MARKETING"), v3.id, [png()]);
  await wf.addRc(await as(db, "INSURANCE"), v3.id, pdf());
  await wf.nocDecide(await as(db, "TREASURY"), v3.id, true);
  await wf.offerToBus(await as(db, "STRATEGY"), v3.id, ["BU1"]);
  await wf.submitBid(await as(db, "BU", "BU1"), v3.id, { interested: true, currency: "USD", rate: 900, months: 12, startDate: plusDays(3), customer: "Adani" });
  return { v1: v1.id, v2: v2.id, v3: v3.id };
}
const text = (t: { action: string; detail: string | null }[]) => t.map((e) => `${e.action} ${e.detail ?? ""}`).join("\n");

describe("need-to-know visibility", () => {
  it("price history: CEO sees variance, SCM sees the quote but not the MPP comparison, others see no prices", async () => {
    const { v1 } = await scenario();
    expect(text((await craneDetail(await as(db, "CEO"), v1))!.timeline)).toMatch(/vs higher of MPP and MRP/);
    const scmHist = text((await craneDetail(await as(db, "CRANE_SALES"), v1))!.timeline);
    expect(scmHist).toMatch(/Bharat Cranes/);
    expect(scmHist).not.toMatch(/vs MPP|%/);
    for (const r of ["CBO", "CSO", "STRATEGY", "MD"] as const) expect(text((await craneDetail(await as(db, r), v1))!.timeline), r).toMatch(/vs higher of MPP/);
    for (const r of ["SALES", "MAINTENANCE", "MARKETING", "TREASURY"] as const) {
      const h = text((await craneDetail(await as(db, r), v1))!.timeline);
      expect(h, r).not.toMatch(/₹|Bharat|Quote|approval/);
    }
  });

  it("each role sees only its kind of history", async () => {
    const { v1 } = await scenario();
    expect(text((await craneDetail(await as(db, "TREASURY"), v1))!.timeline)).not.toMatch(/Sales review|Maintenance review/);
    expect(text((await craneDetail(await as(db, "MAINTENANCE"), v1))!.timeline)).not.toMatch(/NOC|Catalogue/);
    expect((await craneDetail(await as(db, "ADMIN"), v1))!.timeline).toHaveLength(0);
  });

  it("status lines are neutral for roles outside the commercial process", async () => {
    const { v1 } = await scenario();
    const st = async (r: Parameters<typeof as>[1]) => (await listCranes(await as(db, r), { ids: [v1] }))[0].sub;
    expect(await st("CEO")).toMatch(/CEO to approve sale of ₹22,50,000 at -10.0% vs benchmark/);
    expect(await st("CRANE_SALES")).toMatch(/CEO to approve sale of ₹22,50,000$/);
    expect(await st("MAINTENANCE")).toBe("Pending management approval");
    expect(await st("TREASURY")).toBe("Pending management approval");
  });

  it("CXOs and Strategy see everything: MPP, bids, claim-backs, full status", async () => {
    const { v1, v2, v3 } = await scenario();
    for (const r of ["CEO", "MD", "CBO", "CSO", "STRATEGY"] as const) {
      const a = await as(db, r);
      expect((await craneDetail(a, v1))!.crane.mpp, r).not.toBeNull();
      expect((await craneDetail(a, v3))!.bids.length, r).toBe(1);
      expect((await craneDetail(a, v2))!.claims.length, r).toBe(1);
      expect((await listCranes(a, { ids: [v1] }))[0].sub, r).toMatch(/vs benchmark/);
    }
  });

  it("bids and claim-backs are hidden from roles that don't need them", async () => {
    const { v2, v3 } = await scenario();
    expect((await craneDetail(await as(db, "SALES"), v3))!.bids).toHaveLength(0);
    expect((await craneDetail(await as(db, "MARKETING"), v3))!.bids).toHaveLength(0);
    expect((await craneDetail(await as(db, "STRATEGY"), v3))!.bids).toHaveLength(1);
    expect((await craneDetail(await as(db, "SCM"), v2))!.claims).toHaveLength(0);
    expect((await craneDetail(await as(db, "CBO"), v2))!.claims).toHaveLength(1);
    expect((await listCranes(await as(db, "SALES"), { ids: [v2] }))[0].sub).toMatch(/CBO/); // Sales follows its own claim-back
    expect((await listCranes(await as(db, "MARKETING"), { ids: [v2] }))[0].sub).toBe("Pending management approval");
  });
});
