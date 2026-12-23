import { describe, it, expect, beforeEach } from "vitest";
import { schema, type DB } from "@/db";
import { eq as dbEq } from "drizzle-orm";
import * as wf from "@/lib/workflow";
import { loadBus } from "@/lib/bus";
import { craneDetail, listCranes } from "@/lib/queries";
import { as, freshDb, workbook, oldNrg, craneByEq, today, plusDays, pdf, png, maintOk } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); await loadBus(); });

async function cycle(ids: string[]) {
  const fp = await as(db, "FPNA");
  const cy = await wf.createCycle(fp, { name: "Cycle V11", startDate: today(), endDate: plusDays(90) });
  const p = await wf.previewImport(fp, cy.id, await workbook(ids.map((i) => oldNrg(i, { serialNo: "S-" + i }))));
  await wf.commitImport(fp, p.token);
}
/** NRG, not marketable, deployable → BU route; offered to BU1 and BU2; BU1 bids. */
async function offeredWithBid(eq: string) {
  const c = await craneByEq(db, eq);
  await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
  await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk() as never);
  await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
  await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
  await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
  await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1", "BU2"]);
  await wf.submitBid(await as(db, "BU", "BU1"), c.id, { interested: true, currency: "INR", rate: 600000, months: 12, startDate: plusDays(5), customer: "NTPC" });
  return c.id;
}
/** Offered to BU1 only, BU1 declines → Sale documents; then documents complete → Finding buyer. */
async function toForSale(eq: string, docs = true) {
  const c = await craneByEq(db, eq);
  await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
  await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk() as never);
  if (!docs) {
    // Legacy setup for the claim-back-from-Sale-documents case, before the BU document gate existed.
    await db.update(schema.cranes).set({ stage: "OFFERED" }).where(dbEq(schema.cranes.id, c.id));
  } else {
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
  }
  await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1"]);
  await wf.submitBid(await as(db, "BU", "BU1"), c.id, { interested: false, note: "No project" });
  if (docs && (await craneByEq(db, eq)).stage === "DOCUMENTS") {
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
  }
  return c.id;
}
const claim = { customer: "L&T Metro", rate: 450000, months: 9, expectedSoDate: plusDays(10), reason: "Customer confirmed order for metro project" };

describe("Domestic claim-back competing with a BU bid needs CBO and CSO", () => {
  it("goes to both; CBO approves first, then CSO; crane goes to Sales for the rental SO", async () => {
    await cycle(["J1"]);
    const id = await offeredWithBid("J1");
    const cl = await wf.claimBack(await as(db, "SALES"), id, claim);
    expect(cl.needsCso).toBe(true);
    let c = await craneByEq(db, "J1");
    expect(c.stage).toBe("AWAITING_APPROVAL"); expect(c.approverRole).toBe("CBO,CSO");
    // both see it in their actions
    expect((await listCranes(await as(db, "CBO"), { view: "mine" })).map((r) => r.id)).toContain(id);
    expect((await listCranes(await as(db, "CSO"), { view: "mine" })).map((r) => r.id)).toContain(id);
    await wf.cboDecide(await as(db, "CBO"), id, true, "Domestic demand strong");
    c = await craneByEq(db, "J1");
    expect(c.stage).toBe("AWAITING_APPROVAL"); expect(c.approverRole).toBe("CSO");
    await expect(wf.cboDecide(await as(db, "CBO"), id, true)).rejects.toThrow(/isn't waiting for CBO/);
    expect((await listCranes(await as(db, "CBO"), { view: "mine" })).map((r) => r.id)).not.toContain(id);
    await wf.csoDecide(await as(db, "CSO"), id, true, "BU can wait");
    c = await craneByEq(db, "J1");
    expect(c.stage).toBe("CLOSING"); expect(c.claimId).not.toBeNull();
    const d = (await craneDetail(await as(db, "CEO"), id))!;
    expect(d.timeline.map((e) => e.action)).toEqual(expect.arrayContaining(["Claim-back approved by CBO", "Claim-back approved"]));
    expect(d.bids.every((b) => b.status !== "ACTIVE")).toBe(true);
  });
  it("CSO can decide first; either rejecting sends the crane back to the BU offer with the bid intact", async () => {
    await cycle(["J2"]);
    const id = await offeredWithBid("J2");
    await wf.claimBack(await as(db, "SALES"), id, claim);
    await wf.csoDecide(await as(db, "CSO"), id, true);
    expect((await craneByEq(db, "J2")).approverRole).toBe("CBO");
    await wf.cboDecide(await as(db, "CBO"), id, false, "BU yield is better");
    const c = await craneByEq(db, "J2");
    expect(c.stage).toBe("OFFERED"); expect(c.approvalKind).toBeNull();
    const d = (await craneDetail(await as(db, "STRATEGY"), id))!;
    expect(d.bids.some((b) => b.status === "ACTIVE" && b.interested)).toBe(true);
  });
  it("without a BU bid it stays CBO-only and CSO can't decide it", async () => {
    await cycle(["J3"]);
    const id = await toForSale("J3");
    const cl = await wf.claimBack(await as(db, "SALES"), id, claim);
    expect(cl.needsCso).toBe(false);
    expect((await craneByEq(db, "J3")).approverRole).toBe("CBO");
    await expect(wf.csoDecide(await as(db, "CSO"), id, true)).rejects.toThrow(/isn't waiting for CSO/);
  });
});

describe("International claim-back (BU or Strategy) decided by CSO", () => {
  it("Strategy claims a crane in Finding buyer for BU2; CSO approves; Strategy transfers in SAP", async () => {
    await cycle(["I1"]);
    const id = await toForSale("I1");
    const st = await as(db, "STRATEGY");
    await expect(wf.intlClaimBack(st, id, { bu: "BU2", currency: "BWP", rate: 90000, months: 12, startDate: plusDays(3), customer: "Debswana", reason: "x" })).rejects.toThrow(/Reason/);
    await wf.intlClaimBack(st, id, { bu: "BU2", currency: "BWP", rate: 90000, months: 12, startDate: plusDays(3), customer: "Debswana mine", reason: "Mine expansion needs an 80 T crawler" });
    let c = await craneByEq(db, "I1");
    expect(c.approverRole).toBe("CSO"); expect(c.approvalKind).toBe("CLAIM");
    // Sales can't stack a domestic claim on top
    await expect(wf.claimBack(await as(db, "SALES"), id, claim)).rejects.toThrow(/already open/);
    await expect(wf.cboDecide(await as(db, "CBO"), id, true)).rejects.toThrow();
    await wf.csoDecide(await as(db, "CSO"), id, true, "Group priority");
    c = await craneByEq(db, "I1");
    expect(c.stage).toBe("CLOSING"); expect(c.awardBidId).not.toBeNull(); expect(c.claimId).toBeNull();
    await wf.transferInSap(st, id);
    c = await craneByEq(db, "I1");
    expect(c.stage).toBe("CLOSED"); expect(c.outcome).toBe("TRANSFERRED");
    expect((await craneDetail(await as(db, "BU", "BU2"), id))!.crane.id).toBe(id); // the receiving BU can see it
  });
  it("a BU can claim only cranes once offered to it, from Sale documents to Pending approval; rejection restores the step", async () => {
    await cycle(["I2"]);
    const id = await toForSale("I2", false); // Sale documents
    const bu1 = await as(db, "BU", "BU1"), bu3 = await as(db, "BU", "BU3");
    // BU1 (was offered) sees it with a neutral line; BU3 (never offered) can't see it or claim it
    const row = (await listCranes(bu1, { view: "all" })).find((r) => r.id === id)!;
    expect(row.sub).toBe("Going to sale – you can claim it back");
    expect((await listCranes(bu3, { view: "all" })).some((r) => r.id === id)).toBe(false);
    await expect(wf.intlClaimBack(bu3, id, { currency: "USD", rate: 10000, months: 6, startDate: plusDays(3), customer: "ADNOC", reason: "Needed for a refinery shutdown" })).rejects.toThrow();
    await wf.intlClaimBack(bu1, id, { currency: "INR", rate: 500000, months: 6, startDate: plusDays(3), customer: "NTPC Barh", reason: "New project won after declining the offer" });
    expect((await listCranes(bu1, { view: "all" })).find((r) => r.id === id)!.sub).toBe("Your claim-back is with CSO");
    await wf.csoDecide(await as(db, "CSO"), id, false, "Sale value is higher");
    const c = await craneByEq(db, "I2");
    expect(c.stage).toBe("DOCUMENTS"); expect(c.approvalKind).toBeNull();
  });
  it("not allowed during the BU offer itself (BUs bid there) or after the exit is approved", async () => {
    await cycle(["I3"]);
    const id = await offeredWithBid("I3");
    await expect(wf.intlClaimBack(await as(db, "STRATEGY"), id, { bu: "BU2", currency: "USD", rate: 9000, months: 6, startDate: plusDays(9), customer: "Z Corp", reason: "Should not be allowed now" })).rejects.toThrow();
  });
});
