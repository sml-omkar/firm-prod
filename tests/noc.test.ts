import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema, type DB } from "@/db";
import * as wf from "@/lib/workflow";
import { as, craneByEq, freshDb, maintOk, oldNrg, pdf, plusDays, today, workbook } from "./helpers";

let db: DB;
beforeEach(async () => { db = await freshDb(); });

async function documents(eqId: string) {
  const fp = await as(db, "FPNA");
  const cy = await wf.createCycle(fp, { name: `NOC ${eqId}`, startDate: today(), endDate: plusDays(90) });
  const preview = await wf.previewImport(fp, cy.id, await workbook([oldNrg(eqId)]));
  await wf.commitImport(fp, preview.token);
  const c = await craneByEq(db, eqId);
  await wf.salesReview(await as(db, "SALES"), c.id, { marketable: false });
  await wf.maintReview(await as(db, "MAINTENANCE"), c.id, maintOk({ deployable: false, reason: "Engine seized" }));
  const result = await craneByEq(db, eqId);
  expect(result.stage).toBe("DOCUMENTS");
  return result;
}

describe("Treasury NOC hypothecation and upload", () => {
  it("requires an answer and a NOC file before issuing for a hypothecated crane", async () => {
    const c = await documents("N1");
    const treasury = await as(db, "TREASURY");
    await expect(wf.nocDecide(treasury, c.id, true, undefined, {})).rejects.toThrow(/hypothecated/);
    await expect(wf.nocDecide(treasury, c.id, true, undefined, { hypothecated: "yes" })).rejects.toThrow(/Upload the NOC/);
    expect((await craneByEq(db, "N1")).nocStatus).toBeNull();

    await wf.nocDecide(treasury, c.id, true, undefined, { hypothecated: "yes", nocFile: pdf("N1-noc.pdf") });
    expect((await craneByEq(db, "N1")).nocStatus).toBe("APPROVED");
    const stored = await db.select().from(schema.files).where(eq(schema.files.craneId, c.id));
    expect(stored.filter((f) => f.kind === "NOC")).toHaveLength(1);
    const events = await db.select().from(schema.events).where(eq(schema.events.craneId, c.id));
    expect(events.some((e) => e.action === "NOC approved" && e.detail?.includes("Hypothecated: yes"))).toBe(true);
  });

  it("allows direct NOC issue when the crane is not hypothecated", async () => {
    const c = await documents("N2");
    await wf.nocDecide(await as(db, "TREASURY"), c.id, true, undefined, { hypothecated: "no" });
    expect((await craneByEq(db, "N2")).nocStatus).toBe("APPROVED");
    const stored = await db.select().from(schema.files).where(eq(schema.files.craneId, c.id));
    expect(stored.filter((f) => f.kind === "NOC")).toHaveLength(0);
  });

  it("reuses an existing NOC document for a later hypothecated decision", async () => {
    const c = await documents("N3");
    const treasury = await as(db, "TREASURY");
    await wf.addNoc(treasury, c.id, pdf("N3-noc.pdf"));
    await wf.nocDecide(treasury, c.id, true, undefined, { hypothecated: "yes" });
    expect((await craneByEq(db, "N3")).nocStatus).toBe("APPROVED");
    const stored = await db.select().from(schema.files).where(eq(schema.files.craneId, c.id));
    expect(stored.filter((f) => f.kind === "NOC")).toHaveLength(1);
  });

  it("keeps the hold reason mandatory without requiring a file for a hold", async () => {
    const c = await documents("N4");
    const treasury = await as(db, "TREASURY");
    await expect(wf.nocDecide(treasury, c.id, false, "", { hypothecated: "yes" })).rejects.toThrow(/Reason/);
    await wf.nocDecide(treasury, c.id, false, "Loan with HDFC not closed", { hypothecated: "yes" });
    expect((await craneByEq(db, "N4")).nocStatus).toBe("REJECTED");
    const stored = await db.select().from(schema.files).where(eq(schema.files.craneId, c.id));
    expect(stored.filter((f) => f.kind === "NOC")).toHaveLength(0);
  });

  it("rejects an invalid NOC file without changing the decision", async () => {
    const c = await documents("N5");
    const treasury = await as(db, "TREASURY");
    await expect(wf.nocDecide(treasury, c.id, true, undefined, {
      hypothecated: "yes", nocFile: { name: "noc.exe", bytes: Buffer.from("MZ not a PDF") },
    })).rejects.toThrow();
    expect((await craneByEq(db, "N5")).nocStatus).toBeNull();
    const stored = await db.select().from(schema.files).where(eq(schema.files.craneId, c.id));
    expect(stored.filter((f) => f.kind === "NOC")).toHaveLength(0);
  });

  it("does not let the bulk workflow omit hypothecation or the required file", async () => {
    const c = await documents("N6");
    const treasury = await as(db, "TREASURY");
    await expect(wf.nocBulkApprove(treasury, [c.id], {})).rejects.toThrow(/hypothecated/);
    await expect(wf.nocBulkApprove(treasury, [c.id], { [c.id]: { hypothecated: "yes" } })).rejects.toThrow(/Upload the NOC/);
    expect((await craneByEq(db, "N6")).nocStatus).toBeNull();
    await wf.nocBulkApprove(treasury, [c.id], { [c.id]: { hypothecated: "no" } });
    expect((await craneByEq(db, "N6")).nocStatus).toBe("APPROVED");
  });
});
