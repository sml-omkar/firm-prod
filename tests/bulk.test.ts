import { describe, it, expect, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import { schema, type DB } from "@/db";
import * as wf from "@/lib/workflow";
import * as bulk from "@/lib/bulk";
import { as, freshDb, workbook, oldNrg, craneByEq, today, plusDays, pdf, png } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); });

async function setup(ids: string[]) {
  const fp = await as(db, "FPNA");
  const cy = await wf.createCycle(fp, { name: "Bulk test", startDate: today(), endDate: plusDays(90) });
  const p = await wf.previewImport(fp, cy.id, await workbook(ids.map((i) => oldNrg(i, { serialNo: "S-" + i }))));
  await wf.commitImport(fp, p.token);
  return cy;
}
/** Download the template, fill it via a callback, return the bytes. */
async function fill(a: Awaited<ReturnType<typeof as>>, key: string, f: (get: (h: string) => number, row: ExcelJS.Row, eq: string) => void) {
  const t = await bulk.buildTemplate(a, key);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(t.bytes as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const head: Record<string, number> = {}; ws.getRow(1).eachCell((c, i) => { head[String(c.value).replace(/\s*\*$/, "")] = i; });
  for (let r = 2; r <= ws.rowCount; r++) { const row = ws.getRow(r); const eq = String(row.getCell(1).value ?? ""); if (eq) f((h) => head[h], row, eq); }
  return { name: "filled.xlsx", bytes: Buffer.from(await wb.xlsx.writeBuffer()) };
}

describe("bulk by Excel", () => {
  it("template is pre-filled only with the cranes waiting for that role", async () => {
    await setup(["X1", "X2", "X3"]);
    const t = await bulk.buildTemplate(await as(db, "SALES"), "sales-review");
    expect(t.count).toBe(3);
    await expect(bulk.buildTemplate(await as(db, "SALES"), "prices")).rejects.toThrow();
  });

  it("Sales review: preview flags bad rows, apply saves the good ones", async () => {
    await setup(["Y1", "Y2", "Y3"]);
    const sales = await as(db, "SALES");
    const file = await fill(sales, "sales-review", (h, row, eq) => {
      if (eq === "Y1") row.getCell(h("Marketable?")).value = "Not marketable";
      if (eq === "Y2") {
        row.getCell(h("Marketable?")).value = "Marketable"; row.getCell(h("Expected rental (months)")).value = 6;
        row.getCell(h("Expected yield (%)")).value = 2.5; row.getCell(h("Expected utilisation (%)")).value = 65;
      }
      if (eq === "Y3") row.getCell(h("Marketable?")).value = "Maybe";
    });
    const token = await bulk.previewBulk(sales, "sales-review", file);
    const up = (await bulk.getBulk(sales, token))!;
    expect(up.rows.find((r) => r.equipmentId === "Y3")!.errors.join()).toMatch(/Marketable/);
    const res = await bulk.applyBulk(sales, token);
    expect(res).toEqual({ ok: 2, failed: 1 });
    const saved = await craneByEq(db, "Y2");
    expect(saved.salesMarketable).toBe(true);
    expect(Number(saved.salesExpectedYieldPct)).toBe(2.5);
    expect(Number(saved.salesExpectedUtilPct)).toBe(65);
    await expect(bulk.applyBulk(sales, token)).rejects.toThrow(/already applied/);
  });

  it("another user can't apply someone else's upload", async () => {
    await setup(["Z1"]);
    const sales = await as(db, "SALES");
    const file = await fill(sales, "sales-review", (h, row) => { row.getCell(h("Marketable?")).value = "Not marketable"; });
    const token = await bulk.previewBulk(sales, "sales-review", file);
    await expect(bulk.applyBulk(await as(db, "FPNA"), token)).rejects.toThrow(/not found/);
  });

  it("load charts by file name, then Maintenance review by Excel routes the crane", async () => {
    await setup(["M1", "M10"]);
    const m = await as(db, "MAINTENANCE");
    const res = await bulk.uploadDocsByName(m, "LOAD_CHART", [pdf("M1.pdf"), pdf("M10 chart.pdf"), pdf("UNKNOWN.pdf")]);
    expect(res.map((r) => r.crane)).toEqual(["M1", "M10", null]);
    await wf.salesReview(await as(db, "SALES"), (await craneByEq(db, "M1")).id, { marketable: false });
    const file = await fill(m, "maint-review", (h, row, eq) => {
      if (eq !== "M1") return;
      row.getCell(h("Condition")).value = "Deployable"; row.getCell(h("Hours (HMR)")).value = 12000; row.getCell(h("KM")).value = 50000;
      row.getCell(h("Reading date")).value = new Date(today() + "T00:00:00Z"); row.getCell(h("Location")).value = "Pune yard";
      row.getCell(h("State")).value = "Maharashtra"; row.getCell(h("Location type")).value = "Yard"; row.getCell(h("Working status")).value = "Idle";
    });
    const token = await bulk.previewBulk(m, "maint-review", file);
    expect(await bulk.applyBulk(m, token)).toEqual({ ok: 1, failed: 0 });
    const c = await craneByEq(db, "M1");
    expect(c.stage).toBe("DOCUMENTS");
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
    expect((await craneByEq(db, "M1")).stage).toBe("OFFERED");
  });

  it("NOC Excel asks about hypothecation and reuses an uploaded NOC file", async () => {
    await setup(["N1"]);
    const c = await craneByEq(db, "N1");
    await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
    await wf.maintReview(await as(db, "MAINTENANCE"), c.id, { deployable: false, reason: "Engine seized", hours: 1, km: 1, readingDate: today(), location: "Pune", state: "MH", locationType: "Yard", workingStatus: "Idle", loadChart: pdf() });
    const treasury = await as(db, "TREASURY");
    await bulk.uploadDocsByName(treasury, "NOC", [pdf("N1-noc.pdf")]);
    const file = await fill(treasury, "noc", (h, row) => {
      row.getCell(h("Hypothecated?")).value = "Yes";
      row.getCell(h("Decision")).value = "Give NOC";
    });
    const token = await bulk.previewBulk(treasury, "noc", file);
    expect(await bulk.applyBulk(treasury, token)).toEqual({ ok: 1, failed: 0 });
    expect((await craneByEq(db, "N1")).nocStatus).toBe("APPROVED");
  });

  it("SCM quotes by Excel: add and send; approver picked from price", async () => {
    await setup(["Q1"]);
    const c = await craneByEq(db, "Q1");
    await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
    await wf.maintReview(await as(db, "MAINTENANCE"), c.id, { deployable: false, reason: "Engine seized", hours: 1, km: 1, readingDate: today(), location: "Pune", state: "MH", locationType: "Yard", workingStatus: "Idle", loadChart: pdf() });
    await bulk.uploadDocsByName(await as(db, "MARKETING"), "CATALOGUE", [png("Q1.png")]);
    await bulk.uploadDocsByName(await as(db, "INSURANCE"), "RC", [pdf("Q1-rc.pdf")]);
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
    const scm = await as(db, "CRANE_SALES");
    const file = await fill(scm, "quotes", (h, row) => {
      row.getCell(h("Buyer")).value = "Bharat Cranes"; row.getCell(h("Market")).value = "Domestic"; row.getCell(h("Quoted value")).value = 2000000;
      row.getCell(h("Quote date")).value = new Date(today() + "T00:00:00Z"); row.getCell(h("Send for approval?")).value = "Yes";
    });
    expect(await bulk.applyBulk(scm, await bulk.previewBulk(scm, "quotes", file))).toEqual({ ok: 1, failed: 0 });
    const after = await craneByEq(db, "Q1");
    expect(after.approverRole).toBe("MD"); // −20% vs MPP 25 L
    const md = await as(db, "MD");
    const f2 = await fill(md, "prices", (h, row) => { row.getCell(h("Decision")).value = "Approve"; });
    expect(await bulk.applyBulk(md, await bulk.previewBulk(md, "prices", f2))).toEqual({ ok: 1, failed: 0 });
    expect((await craneByEq(db, "Q1")).stage).toBe("CLOSING");
    expect((await db.select().from(schema.quotes)).length).toBe(1);
  });
});
