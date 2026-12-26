import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/db";
import * as wf from "@/lib/workflow";
import { as, craneByEq, freshDb, oldNrg, plusDays, today, workbook } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); });

async function imported(eqId: string) {
  const fp = await as(db, "FPNA");
  const cy = await wf.createCycle(fp, { name: `Sales ${eqId}`, startDate: today(), endDate: plusDays(90) });
  const preview = await wf.previewImport(fp, cy.id, await workbook([oldNrg(eqId)]));
  await wf.commitImport(fp, preview.token);
  return craneByEq(db, eqId);
}

describe("Business Team marketable forecast", () => {
  it("requires expected yield and utilisation and preserves the fleet metrics", async () => {
    const c = await imported("S1");
    const sales = await as(db, "SALES");
    await expect(wf.salesReview(sales, c.id, { marketable: true, months: 6 })).rejects.toThrow(/Expected yield/);
    await expect(wf.salesReview(sales, c.id, { marketable: true, months: 6, expectedYieldPct: 2 })).rejects.toThrow(/Expected utilisation/);
    await expect(wf.salesReview(sales, c.id, { marketable: true, months: 6, expectedYieldPct: 101, expectedUtilPct: 60 })).rejects.toThrow(/Expected yield/);

    await wf.salesReview(sales, c.id, { marketable: true, months: 6, expectedYieldPct: 2.5, expectedUtilPct: 65 });
    const saved = await craneByEq(db, "S1");
    expect(Number(saved.salesExpectedYieldPct)).toBe(2.5);
    expect(Number(saved.salesExpectedUtilPct)).toBe(65);
    expect(Number(saved.yieldPct)).toBe(1.2);
    expect(Number(saved.utilPct)).toBe(30);
  });

  it("clears the forecast when a reviewed crane becomes Not marketable", async () => {
    const c = await imported("S2");
    const sales = await as(db, "SALES");
    await wf.salesReview(sales, c.id, { marketable: true, months: 6, expectedYieldPct: 2.5, expectedUtilPct: 65 });
    await wf.salesReview(sales, c.id, { marketable: false, note: "No customer demand" });
    const saved = await craneByEq(db, "S2");
    expect(saved.salesMarketable).toBe(false);
    expect(saved.salesExpectedYieldPct).toBeNull();
    expect(saved.salesExpectedUtilPct).toBeNull();
  });
});
