import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/db";
import * as wf from "@/lib/workflow";
import { craneDetail, dashboard, listCycles, listCranes } from "@/lib/queries";
import { as, craneByEq, freshDb, maintOk, oldNrg, plusDays, today, workbook } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); });

async function setup(rows: Parameters<typeof workbook>[0]) {
  const fp = await as(db, "FPNA");
  const cy = await wf.createCycle(fp, { name: "Active test", startDate: today(), endDate: plusDays(90) });
  const preview = await wf.previewImport(fp, cy.id, await workbook(rows));
  await wf.commitImport(fp, preview.token);
  return { cy, fp };
}

describe("active and inactive cranes", () => {
  it("imports Active/Inactive values and defaults a blank value to Active", async () => {
    const { cy, fp } = await setup([oldNrg("A1"), oldNrg("I1", { active: "Inactive" })]);
    expect((await craneByEq(db, "A1")).active).toBe(true);
    expect((await craneByEq(db, "I1")).active).toBe(false);
    const bad = await wf.previewImport(fp, cy.id, await workbook([oldNrg("B1", { active: "Maybe" })]));
    expect(bad.rows[0].errors.join()).toMatch(/Active\/Inactive/);
  });

  it("shows inactive cranes only to FP&A and Maintenance and waits for Maintenance first", async () => {
    const { cy } = await setup([oldNrg("A1"), oldNrg("I1", { active: "Inactive" })]);
    const sales = await as(db, "SALES"), maintenance = await as(db, "MAINTENANCE"), fpna = await as(db, "FPNA"), strategy = await as(db, "STRATEGY");
    const inactive = await craneByEq(db, "I1");
    expect((await listCranes(sales, { view: "all" })).map((r) => r.equipmentId)).toEqual(["A1"]);
    expect((await listCranes(strategy, { view: "all" })).map((r) => r.equipmentId)).toEqual(["A1"]);
    const maintenanceRows = await listCranes(maintenance, { view: "all" });
    expect(maintenanceRows.map((r) => r.equipmentId)).toEqual(["A1", "I1"]);
    const row = maintenanceRows.find((r) => r.id === inactive.id)!;
    expect(row.pending).toEqual(["MAINTENANCE"]);
    expect(row.flags).toContain("Inactive");
    expect(row.mine).toBe(true);
    await expect(craneDetail(sales, inactive.id)).rejects.toThrow();
    expect((await craneDetail(maintenance, inactive.id))!.crane.active).toBe(false);
    expect((await dashboard(cy.id, sales)).total).toBe(1);
    expect((await dashboard(cy.id, fpna)).total).toBe(2);
    expect((await listCycles(sales)).find((c) => c.id === cy.id)!.total).toBe(1);
    expect((await listCycles(fpna)).find((c) => c.id === cy.id)!.total).toBe(2);
  });

  it("activates after either Maintenance outcome and then lets Business Team review NRG cranes", async () => {
    await setup([oldNrg("D1", { active: "Inactive" }), oldNrg("N1", { active: "Inactive" })]);
    const sales = await as(db, "SALES"), maintenance = await as(db, "MAINTENANCE");
    const deployable = await craneByEq(db, "D1"), nonDeployable = await craneByEq(db, "N1");
    await expect(wf.salesReview(sales, deployable.id, { marketable: false })).rejects.toThrow(/Inactive cranes/);

    await wf.maintReview(maintenance, deployable.id, maintOk({ deployable: true }));
    await wf.maintReview(maintenance, nonDeployable.id, maintOk({ deployable: false, reason: "Engine seized" }));
    expect((await craneByEq(db, "D1")).active).toBe(true);
    expect((await craneByEq(db, "N1")).active).toBe(true);
    expect((await craneByEq(db, "D1")).stage).toBe("IN_REVIEW");
    expect((await craneByEq(db, "N1")).stage).toBe("IN_REVIEW");

    const salesRows = await listCranes(sales, { view: "all" });
    expect(salesRows.map((r) => r.equipmentId)).toEqual(["D1", "N1"]);
    for (const row of salesRows) {
      expect(row.pending).toContain("SALES");
      expect(row.pending).not.toContain("MAINTENANCE");
    }
    await wf.salesReview(sales, deployable.id, { marketable: false });
    await wf.salesReview(sales, nonDeployable.id, { marketable: false });
    expect((await craneByEq(db, "D1")).stage).toBe("DOCUMENTS");
    expect((await craneByEq(db, "D1")).route).toBe("BU");
    expect((await craneByEq(db, "N1")).stage).toBe("DOCUMENTS");
    expect((await craneByEq(db, "N1")).route).toBe("SALE");
  });
});
