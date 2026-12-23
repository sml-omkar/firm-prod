import { describe, it, expect, beforeEach } from "vitest";
import { type DB, schema } from "@/db";
import * as wf from "@/lib/workflow";
import { craneDetail, listCranes } from "@/lib/queries";
import { as, freshDb, workbook, oldNrg, craneByEq, today, plusDays, pdf, png, maintOk } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); });

async function cycleWith(rows: Parameters<typeof workbook>[0]) {
  const fp = await as(db, "FPNA");
  const cy = await wf.createCycle(fp, { name: "Cycle V9", startDate: today(), endDate: plusDays(90) });
  const p = await wf.previewImport(fp, cy.id, await workbook(rows));
  await wf.commitImport(fp, p.token);
  return p;
}
async function toSale(eq: string) {
  const c = await craneByEq(db, eq);
  await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
  await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk({ deployable: false, reason: "Engine seized" }) as never);
  await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
  await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
  await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
  return c.id;
}

describe("Available from", () => {
  it("comes from the template; blank falls back to SO end; shown to roles", async () => {
    const later = plusDays(40), soEnd = plusDays(20);
    const p = await cycleWith([
      oldNrg("A1", { availableFrom: later } as never),
      oldNrg("A2", { serialNo: "S2", sapStatus: "On rent", soNumber: "SO-1", soStart: today(), soEnd } as never),
      oldNrg("A3", { serialNo: "S3", sapStatus: "On rent", soNumber: "SO-3", soStart: today(), soEnd, availableFrom: plusDays(5) } as never),
    ]);
    expect(p.rows.find((r) => r.equipmentId === "A3")!.warnings.join(" ")).toMatch(/before SO end/);
    expect((await craneByEq(db, "A1")).availableFrom).toBe(later);
    expect((await craneByEq(db, "A2")).availableFrom).toBe(soEnd);
    const rows = await listCranes(await as(db, "FPNA"), { view: "all" });
    expect(rows.find((r) => r.equipmentId === "A1")!.x.available).toBe(later);
  });
  it("BU bid can't start before Available from", async () => {
    await cycleWith([oldNrg("A1", { availableFrom: plusDays(30) } as never)]);
    const c = await craneByEq(db, "A1");
    await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
    await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk() as never);
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
    await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU1"]);
    await expect(wf.submitBid(await as(db, "BU", "BU1"), c.id, { interested: true, currency: "USD", rate: 900, months: 12, startDate: plusDays(3), customer: "Adani" }))
      .rejects.toThrow(/available from/);
  });
});

describe("International sale currency", () => {
  it("quote in USD is converted to ₹ at Settings FX for approval; domestic must be ₹", async () => {
    await cycleWith([oldNrg("I1")]);
    const id = await toSale("I1");
    const cs = await as(db, "CRANE_SALES");
    await expect(wf.addQuote(cs, id, { buyer: "Xyz Ltd", market: "Domestic", currency: "USD", value: 10, quoteDate: today() })).rejects.toThrow(/Domestic quotes are in ₹/);
    const q = await wf.addQuote(cs, id, { buyer: "Gulf Lift LLC", market: "International", currency: "USD", value: 30000, quoteDate: today() });
    expect(q.currency).toBe("USD");
    expect(Number(q.amount)).toBe(30000);
    expect(Number(q.value)).toBe(Math.round(30000 * 92.67)); // default FX USD
    await wf.sendForApproval(cs, id, q.id, "Only one serious buyer so far");
    const c = await craneByEq(db, "I1");
    expect(c.approverRole).toBe("SCM_HEAD"); // ₹27.8 L ≥ benchmark 25 L
    const d = await craneDetail(await as(db, "SCM_HEAD"), id);
    expect(d!.approval!.quote.currency).toBe("USD");
    expect(d!.timeline.map((e) => e.detail).join(" ")).toMatch(/USD 30,000/);
  });
});

describe("SCM (scrap) does not see sale prices", () => {
  it("sale quotes, sale history and sale quote files are hidden from SCM; scrap ones visible", async () => {
    await cycleWith([oldNrg("S1")]);
    const id = await toSale("S1");
    const cs = await as(db, "CRANE_SALES");
    const q = await wf.addQuote(cs, id, { buyer: "Secret Buyer", market: "Domestic", value: 1000000, quoteDate: today(), file: pdf("sale-quote.pdf") });
    await wf.sendForApproval(cs, id, q.id, "Only one buyer in the market");
    await wf.priceDecide(await as(db, "MD"), id, false, "Too low, try scrap route");
    await wf.moveToScrap(cs, id, "No sale buyer after three months");
    const scm = await as(db, "SCM");
    const sq = await wf.addQuote(scm, id, { buyer: "Scrap Co", market: "Domestic", value: 1900000, quoteDate: today() });
    await wf.sendForApproval(scm, id, sq.id, "Only one scrap buyer");

    const d = (await craneDetail(scm, id))!;
    const hist = d.timeline.map((e) => `${e.action} ${e.detail ?? ""}`).join("\n");
    expect(hist).not.toMatch(/Secret Buyer|10\.00 L|10,00,000/);
    expect(hist).toMatch(/Scrap Co/);
    expect(d.quotes.map((x) => x.buyer)).toEqual(["Scrap Co"]);
    expect(d.files.some((f) => f.name === "sale-quote.pdf")).toBe(false);

    const cd = (await craneDetail(cs, id))!;
    expect(cd.quotes.map((x) => x.buyer)).toEqual(["Secret Buyer"]);
    expect(cd.timeline.map((e) => e.detail ?? "").join(" ")).not.toMatch(/Scrap Co/);

    const ceo = (await craneDetail(await as(db, "CEO"), id))!;
    expect(ceo.quotes.length).toBe(2);
    void schema;
  });
});
