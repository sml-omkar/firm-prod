import { describe, it, expect, beforeEach } from "vitest";
import ExcelJS from "exceljs";
import { type DB } from "@/db";
import * as wf from "@/lib/workflow";
import * as bulk from "@/lib/bulk";
import { loadBus } from "@/lib/bus";
import { activeBus, buName } from "@/lib/roles";
import { as, freshDb, workbook, oldNrg, craneByEq, today, plusDays, pdf, png, maintOk } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); await loadBus(); });

async function setup(ids: string[]) {
  const fp = await as(db, "FPNA");
  const cy = await wf.createCycle(fp, { name: "Cycle V10", startDate: today(), endDate: plusDays(90) });
  const p = await wf.previewImport(fp, cy.id, await workbook(ids.map((i) => oldNrg(i, { serialNo: "S-" + i }))));
  await wf.commitImport(fp, p.token);
}
async function fill(a: Awaited<ReturnType<typeof as>>, key: string, f: (get: (h: string) => number, row: ExcelJS.Row, eq: string) => void) {
  const t = await bulk.buildTemplate(a, key);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(t.bytes as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  const head: Record<string, number> = {}; ws.getRow(1).eachCell((c, i) => { head[String(c.value).replace(/\s*\*$/, "")] = i; });
  for (let r = 2; r <= ws.rowCount; r++) { const row = ws.getRow(r); const eq = String(row.getCell(1).value ?? ""); if (eq) f((h) => head[h], row, eq); }
  return { name: "filled.xlsx", bytes: Buffer.from(await wb.xlsx.writeBuffer()) };
}

describe("Business units managed by the administrator", () => {
  it("admin adds a BU; it gets the next code and can be offered to and given users", async () => {
    const admin = await as(db, "ADMIN");
    await expect(wf.createBu(await as(db, "STRATEGY"), { name: "Oman", country: "Oman", currency: "USD" })).rejects.toThrow();
    const code = await wf.createBu(admin, { name: "Sanghvi Oman", country: "Oman", currency: "USD" });
    expect(code).toBe("BU4");
    expect(buName("BU4")).toBe("BU4 – Sanghvi Oman");
    await expect(wf.createBu(admin, { name: "sanghvi oman", country: "Oman", currency: "USD" })).rejects.toThrow(/already exists/);
    await expect(wf.createBu(admin, { name: "Peru", country: "Peru", currency: "PEN" })).rejects.toThrow(/currency/);
    await wf.saveUser(admin, { name: "Oman Lead", email: "oman@x.com", roles: ["BU"], buCode: "BU4", password: "a-long-password-1" });
    await setup(["B1"]);
    const c = await craneByEq(db, "B1");
    await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
    await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk() as never);
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
    await wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU4"]);
    await wf.submitBid(await as(db, "BU", "BU4"), c.id, { interested: true, currency: "USD", rate: 900, months: 12, startDate: plusDays(3), customer: "PDO" });
    // can't deactivate with a live bid
    await expect(wf.updateBu(admin, "BU4", { name: "Sanghvi Oman", country: "Oman", currency: "USD", active: false })).rejects.toThrow(/live bid/);
  });
  it("a deactivated BU can't receive offers or new users; rename shows everywhere", async () => {
    const admin = await as(db, "ADMIN");
    await wf.updateBu(admin, "BU3", { name: "SMME Dubai", country: "UAE", currency: "USD", active: false });
    expect(buName("BU3")).toBe("BU3 – SMME Dubai");
    expect(activeBus().map((b) => b.code)).toEqual(["BU1", "BU2"]);
    await expect(wf.saveUser(admin, { name: "X Y", email: "xy@x.com", roles: ["BU"], buCode: "BU3", password: "a-long-password-1" })).rejects.toThrow(/BU/);
    await setup(["B2"]);
    const c = await craneByEq(db, "B2");
    await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
    await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk() as never);
    await wf.addCatalogue(await as(db, "MARKETING"), c.id, [png()]);
    await wf.addRc(await as(db, "INSURANCE"), c.id, pdf());
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true);
    await expect(wf.offerToBus(await as(db, "STRATEGY"), c.id, ["BU3"])).rejects.toThrow();
  });
});

describe("Changing a review in bulk needs a reason", () => {
  it("Sales Excel lists reviewed cranes pre-filled; unchanged = No change; change needs a reason", async () => {
    await setup(["R1", "R2", "R3"]);
    const sales = await as(db, "SALES");
    for (const id of ["R1", "R2"]) await wf.salesReview(sales, (await craneByEq(db, id)).id, { marketable: false });
    const t = await bulk.buildTemplate(sales, "sales-review");
    expect(t.count).toBe(3);
    const file = await fill(sales, "sales-review", (h, row, eq) => {
      if (eq === "R1") {
        row.getCell(h("Marketable?")).value = "Marketable"; row.getCell(h("Expected rental (months)")).value = 6;
        row.getCell(h("Expected yield (%)")).value = 2; row.getCell(h("Expected utilisation (%)")).value = 60;
      } // no reason
      if (eq === "R2") {
        row.getCell(h("Marketable?")).value = "Marketable"; row.getCell(h("Expected rental (months)")).value = 4;
        row.getCell(h("Expected yield (%)")).value = 2.2; row.getCell(h("Expected utilisation (%)")).value = 62;
        row.getCell(h("Note / reason for change")).value = "Customer enquiry from L&T";
      }
      if (eq === "R3") row.getCell(h("Marketable?")).value = "Not marketable";
    });
    const res = await bulk.applyBulk(sales, await bulk.previewBulk(sales, "sales-review", file));
    expect(res).toEqual({ ok: 2, failed: 1 });
    expect((await craneByEq(db, "R1")).salesMarketable).toBe(false);
    expect((await craneByEq(db, "R2")).salesMonths).toBe(4);
    // a re-download with nothing changed applies as "No change"
    const same = await fill(sales, "sales-review", () => {});
    const res2 = await bulk.applyBulk(sales, await bulk.previewBulk(sales, "sales-review", same));
    expect(res2.failed).toBe(0);
  });
  it("Maintenance Excel: changing condition of a reviewed crane needs a reason", async () => {
    await setup(["M1"]);
    const m = await as(db, "MAINTENANCE");
    const c = await craneByEq(db, "M1");
    await wf.maintReview(m, c.id, maintOk() as never);
    const bad = await fill(m, "maint-review", (h, row) => { row.getCell(h("Condition")).value = "Non-Deployable"; row.getCell(h("Reason (if Non-Deployable)")).value = "Slew ring cracked"; });
    expect((await bulk.applyBulk(m, await bulk.previewBulk(m, "maint-review", bad))).failed).toBe(1);
    const good = await fill(m, "maint-review", (h, row) => { row.getCell(h("Condition")).value = "Non-Deployable"; row.getCell(h("Reason (if Non-Deployable)")).value = "Slew ring cracked"; row.getCell(h("Reason for change")).value = "Found during re-inspection"; });
    expect(await bulk.applyBulk(m, await bulk.previewBulk(m, "maint-review", good))).toEqual({ ok: 1, failed: 0 });
    expect((await craneByEq(db, "M1")).maintDeployable).toBe(false);
  });
});
