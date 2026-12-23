import { describe, it, expect, beforeEach } from "vitest";
import { schema, type DB } from "@/db";
import * as wf from "@/lib/workflow";
import { as, freshDb, workbook, oldNrg, craneByEq, today, plusDays, pdf, png, maintOk } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); });
async function routed(id: string, deployable: boolean, extra = {}) {
  const fp = await as(db, "FPNA");
  const [open] = await db.select().from(schema.cycles);
  const cy = open ?? await wf.createCycle(fp, { name: "SAP", startDate: today(), endDate: plusDays(90) });
  const p = await wf.previewImport(fp, cy.id, await workbook([oldNrg(id, { serialNo: "S-" + id, ...extra })]));
  await wf.commitImport(fp, p.token);
  const c = await craneByEq(db, id);
  await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
  await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk(deployable ? {} : { deployable: false, reason: "Engine seized" }) as never);
  if (deployable) {
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
  }
  return craneByEq(db, id);
}

describe("SAP buttons (demo mode)", () => {
  it("Transfer in SAP closes an awarded crane with an AT number; only Strategy can do it", async () => {
    const c = await routed("T1", true);
    await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1"]);
    await wf.submitBid(await as(db, "BU", "BU1"), c.id, { interested: true, currency: "USD", rate: 900, months: 12, startDate: plusDays(2), customer: "Adani" });
    const [b] = await db.select().from(schema.bids);
    await wf.awardBid(await as(db, "STRATEGY"), c.id, b.id, "Only bid, good yield");
    await expect(wf.transferInSap(await as(db, "SCM"), c.id)).rejects.toThrow(/Only/);
    const no = await wf.transferInSap(await as(db, "STRATEGY"), c.id);
    expect(no).toMatch(/^AT-/);
    const done = await craneByEq(db, "T1");
    expect(done.outcome).toBe("TRANSFERRED");
    expect(done.transferNo).toMatch(/^AT-/);
  });

  it("Transfer in SAP is blocked before the current SO ends", async () => {
    const c = await routed("T2", true, { sapStatus: "On rent", soNumber: "SO-1", soStart: plusDays(-10), soEnd: plusDays(15) });
    await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1"]);
    await wf.submitBid(await as(db, "BU", "BU1"), c.id, { interested: true, currency: "USD", rate: 900, months: 12, startDate: plusDays(16), customer: "Adani" });
    const [b] = await db.select().from(schema.bids);
    await wf.awardBid(await as(db, "STRATEGY"), c.id, b.id, "Only bid, good yield");
    await expect(wf.transferInSap(await as(db, "STRATEGY"), c.id)).rejects.toThrow(/available from/);
  });

  it("Retire in SAP closes an approved sale as Sold", async () => {
    const c = await routed("S1", false);
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
    const scm = await as(db, "CRANE_SALES");
    const q = await wf.addQuote(scm, c.id, { buyer: "Bharat", market: "Domestic", value: 2600000, quoteDate: today() });
    await wf.sendForApproval(scm, c.id, q.id);
    await wf.priceDecide(await as(db, "SCM_HEAD"), c.id, true);
    expect(await wf.retireInSap(scm, c.id)).toMatch(/^AR-/);
    const s1 = await craneByEq(db, "S1");
    expect(s1.outcome).toBe("SOLD");
    expect(s1.retirementNo).toMatch(/^AR-/);
  });

  it("Fetch SO from SAP closes an approved claim-back as retained (rented)", async () => {
    const c = await routed("R1", false);
    await wf.claimBack(await as(db, "SALES"), c.id, { customer: "L&T", rate: 400000, months: 6, expectedSoDate: plusDays(5), reason: "Metro project needs it" });
    await wf.cboDecide(await as(db, "CBO"), c.id, true);
    expect(await wf.fetchRentalSoFromSap(await as(db, "SALES"), c.id)).toMatch(/^SO-R-/);
    const r = await craneByEq(db, "R1");
    expect(r.outcome).toBe("RENTED");
    expect(r.rentalStart).toBe(plusDays(5));
  });

  it("live mode without SAP connection gives a clear message and changes nothing", async () => {
    const c = await routed("L1", false);
    await wf.claimBack(await as(db, "SALES"), c.id, { customer: "L&T", rate: 400000, months: 6, expectedSoDate: plusDays(5), reason: "Metro project needs it" });
    await wf.cboDecide(await as(db, "CBO"), c.id, true);
    process.env.SAP_MODE = "live";
    try { await expect(wf.fetchRentalSoFromSap(await as(db, "SALES"), c.id)).rejects.toThrow(/SAP isn't connected/); }
    finally { process.env.SAP_MODE = "demo"; }
    expect((await craneByEq(db, "L1")).stage).toBe("CLOSING");
  });
});
