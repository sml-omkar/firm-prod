import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/db";
import * as wf from "@/lib/workflow";
import { as, craneByEq, freshDb, maintOk, oldNrg, plusDays, today, workbook, youngNrg } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); });

describe("Marketable + Deployable outcome", () => {
  it("closes Old Fleet and young NRG cranes as NOT_IN_FIRM in either review order", async () => {
    const fp = await as(db, "FPNA");
    const cy = await wf.createCycle(fp, { name: "Not in FIRM test", startDate: today(), endDate: plusDays(90) });
    const preview = await wf.previewImport(fp, cy.id, await workbook([oldNrg("OLD1"), youngNrg("YOUNG1")]));
    await wf.commitImport(fp, preview.token);
    const sales = await as(db, "SALES"), maintenance = await as(db, "MAINTENANCE");
    const oldCrane = await craneByEq(db, "OLD1"), youngCrane = await craneByEq(db, "YOUNG1");
    expect(oldCrane.oldFleet).toBe(true);
    expect(youngCrane.oldFleet).toBe(false);

    // Old Fleet: Sales first, then Maintenance triggers the final route.
    await wf.salesReview(sales, oldCrane.id, { marketable: true, months: 6, expectedYieldPct: 2.5, expectedUtilPct: 65 });
    await wf.maintReview(maintenance, oldCrane.id, maintOk({ deployable: true }));
    // Young NRG: Maintenance first, then Sales triggers the final route.
    await wf.maintReview(maintenance, youngCrane.id, maintOk({ deployable: true }));
    await wf.salesReview(sales, youngCrane.id, { marketable: true, months: 6, expectedYieldPct: 2.5, expectedUtilPct: 65 });

    for (const id of ["OLD1", "YOUNG1"]) {
      expect(await craneByEq(db, id)).toMatchObject({ stage: "CLOSED", outcome: "NOT_IN_FIRM", route: "KEEP" });
    }
  });
});
