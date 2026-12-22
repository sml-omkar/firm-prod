// npm run db:demo  -> adds a sample cycle with 24 cranes (only when there is no open cycle). For demos and training.
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { getDb, schema } from "../src/db";
import * as wf from "../src/lib/workflow";
import { COLUMNS } from "../src/lib/importer";
import type { Actor } from "../src/lib/actor";
import type { Role } from "../src/lib/roles";

for (const line of fs.existsSync(".env") ? fs.readFileSync(".env", "utf8").split(/\r?\n/) : []) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}

async function actor(role: Role, bu?: string): Promise<Actor> {
  const db = await getDb();
  const rs = await db.select().from(schema.userRoles).where(eq(schema.userRoles.role, role));
  for (const r of rs) {
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, r.userId));
    if (u && (!bu || u.buCode === bu)) return { id: u.id, name: u.name, email: u.email, roles: [role], role, buCode: u.buCode };
  }
  throw new Error(`No ${role} user. Run with DEMO_MODE=true and npm run db:setup first.`);
}

const MAKES = [["Liebherr", "LTM 1090-4.1", "Telescopic", 90], ["Grove", "GMK 5250L", "All Terrain", 250], ["SANY", "SCC 800A", "Crawler", 80], ["Tadano", "GR-500EX", "Rough Terrain", 50],
  ["Kobelco", "CKE 1350", "Crawler", 135], ["Demag", "AC 100-4L", "All Terrain", 100], ["Zoomlion", "ZTC 550", "Telescopic", 55], ["Manitowoc", "M-250", "Crawler", 250]] as const;
const PLACES = [["Pune yard", "Maharashtra"], ["Jamnagar site", "Gujarat"], ["Chennai yard", "Tamil Nadu"], ["Vizag site", "Andhra Pradesh"], ["Mundra port", "Gujarat"], ["Bhilai plant", "Chhattisgarh"]];

async function main() {
  const db = await getDb();
  if ((await db.select().from(schema.cycles).where(eq(schema.cycles.status, "OPEN"))).length) { console.log("A cycle is already open – nothing added."); process.exit(0); }
  const fp = await actor("FPNA");
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 180 * 86400e3).toISOString().slice(0, 10);
  const cy = await wf.createCycle(fp, { name: "Demo – FY27 H1 Fleet Exit", startDate: today, endDate: end });
  const Y = new Date().getFullYear();
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Fleet");
  ws.addRow(COLUMNS.map((c) => c.header));
  for (let i = 1; i <= 24; i++) {
    const [make, model, type, cap] = MAKES[i % MAKES.length];
    const age = [22, 19, 17, 16, 9, 7, 12, 25][i % 8];
    const rg = i % 6 === 0;
    const id = `SML-${String(1000 + i)}`;
    const row: Record<string, string | number> = {
      equipmentId: id, make, model, craneType: type, capacityT: cap, serialNo: `SN-${id}`, registrationNo: type === "Crawler" ? "" : `MH-12-${1000 + i}`,
      yom: Y - age, yieldPct: rg ? 2.1 : Number((0.6 + (i % 5) * 0.2).toFixed(1)), utilPct: rg ? 72 : 20 + (i % 5) * 5,
      capCost: cap * 400000, wdv: cap * 24000, mpp: cap * 32000, mrp: cap * 35000, minScrap: cap * 22000, maxScrap: cap * 30000, sapStatus: i % 4 === 0 ? "On rent" : "Idle",
    };
    if (i % 4 === 0) { row.soNumber = `SO-OLD-${i}`; row.soStart = new Date(Date.now() - 60 * 86400e3).toISOString().slice(0, 10); row.soEnd = new Date(Date.now() + (i % 3) * 20 * 86400e3).toISOString().slice(0, 10); }
    if (i % 5 === 2) row.availableFrom = new Date(Date.now() + 45 * 86400e3).toISOString().slice(0, 10); // e.g. repair or release planned
    ws.addRow(COLUMNS.map((c) => row[c.key] ?? ""));
  }
  const bytes = Buffer.from(await wb.xlsx.writeBuffer());
  const prev = await wf.previewImport(fp, cy.id, { name: "demo-fleet.xlsx", bytes });
  const r = await wf.commitImport(fp, prev.token);
  console.log(`Demo cycle created: ${r.inReview} cranes under review. Young RG cranes will be decided after Maintenance.`);

  // Push the first few cranes further so every role has something to see.
  const list = await db.select().from(schema.cranes).where(eq(schema.cranes.cycleId, cy.id)).orderBy(schema.cranes.equipmentId);
  const review = list.filter((c) => c.stage === "IN_REVIEW").slice(0, 10);
  const sales = await actor("SALES"), maint = await actor("MAINTENANCE");
  const chart = { name: "load-chart.pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF") };
  for (const [k, c] of review.entries()) {
    if (!c.rg) await wf.salesReview(sales, c.id, { marketable: false });
    const [loc, state] = PLACES[k % PLACES.length];
    await wf.maintReview(maint, c.id, { deployable: k % 3 !== 0, reason: k % 3 === 0 ? "Boom and slew ring worn; engine overhaul due" : "", hours: 18000 + k * 1500, km: /crawler/i.test(c.craneType) ? "" : 90000 + k * 4000,
      readingDate: today, location: loc, state, locationType: "Yard", workingStatus: "Idle", loadChart: chart });
  }
  console.log(`${review.length} cranes reviewed and routed automatically. The others are waiting for Sales and Maintenance.`);

  // A few cranes further along, so every approval screen has something to show.
  const now = await db.select().from(schema.cranes).where(eq(schema.cranes.cycleId, cy.id)).orderBy(schema.cranes.equipmentId);
  const docsList = now.filter((c) => c.stage === "DOCUMENTS");
  const png = { name: "photo.png", bytes: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]) };
  const cs = await actor("CRANE_SALES"), scm = await actor("SCM");
  for (const [k, c] of docsList.slice(0, 2).entries()) {
    await wf.addCatalogue(await actor("MARKETING"), c.id, [png]);
    await wf.addRc(await actor("INSURANCE"), c.id, { name: "rc.pdf", bytes: chart.bytes });
    await wf.nocDecide(await actor("TREASURY"), c.id, true);
    if (k === 0) {
      // Crane Sales: a domestic quote and an international USD quote; the USD one (≈10% below the benchmark) goes to CEO
      const bench = Math.max(Number(c.mpp), Number(c.mrp));
      await wf.addQuote(cs, c.id, { buyer: "Om Logistics", market: "Domestic", value: Math.round(bench * 0.85), quoteDate: today });
      const q = await wf.addQuote(cs, c.id, { buyer: "Gulf Heavy Lift LLC", market: "International", currency: "USD", value: Math.round((bench * 0.9) / 92.67), quoteDate: today });
      await wf.sendForApproval(cs, c.id, q.id);
    } else {
      // No buyer → scrap → SCM quote above Max scrap value → SCM Head
      await wf.moveToScrap(cs, c.id, "No buyer at any price in 90 days of marketing");
      const q = await wf.addQuote(scm, c.id, { buyer: "Mahalaxmi Scrap Traders", market: "Domestic", value: Math.round(Number(c.maxScrap) * 1.03), quoteDate: today });
      await wf.sendForApproval(scm, c.id, q.id);
    }
  }
  const offered = now.filter((c) => c.stage === "OFFERED");
  const strat = await actor("STRATEGY");
  if (offered[0]) {
    await wf.offerToBus(strat, offered[0].id, ["BU1", "BU2", "BU3"]);
    const soon = new Date(Date.now() + 20 * 86400e3).toISOString().slice(0, 10);
    const av = offered[0].availableFrom ?? offered[0].soEnd ?? "";
    const start = av > soon ? av : soon;
    await wf.submitBid(await actor("BU", "BU1"), offered[0].id, { interested: true, currency: "USD", rate: 1100, months: 12, startDate: start, customer: "Adani Ports, Mundra" });
    await wf.submitBid(await actor("BU", "BU2"), offered[0].id, { interested: true, currency: "BWP", rate: 9000, months: 18, startDate: start, customer: "Debswana mine" });
    await wf.submitBid(await actor("BU", "BU3"), offered[0].id, { interested: false, note: "No demand in UAE this quarter" });
    const bu2 = (await db.select().from(schema.bids).where(eq(schema.bids.craneId, offered[0].id))).find((b) => b.bu === "BU2")!;
    await wf.awardBid(strat, offered[0].id, bu2.id, "Longer contract and repeat customer for Botswana");
  }
  if (offered[1]) {
    await wf.claimBack(await actor("SALES"), offered[1].id, { customer: "L&T Metro, Pune", rate: 420000, months: 6, expectedSoDate: new Date(Date.now() + 7 * 86400e3).toISOString().slice(0, 10), reason: "Customer needs a crawler for 6 months from next week" });
  }
  const soon = new Date(Date.now() + 20 * 86400e3).toISOString().slice(0, 10);
  if (offered[2]) {
    // Joint claim-back: BU1 has bid, Sales claims it for domestic rental → CBO and CSO decide together
    await wf.offerToBus(strat, offered[2].id, ["BU1", "BU3"]);
    const av = offered[2].availableFrom ?? offered[2].soEnd ?? "";
    await wf.submitBid(await actor("BU", "BU1"), offered[2].id, { interested: true, currency: "INR", rate: 520000, months: 12, startDate: av > soon ? av : soon, customer: "JSW Steel, Dolvi" });
    await wf.claimBack(await actor("SALES"), offered[2].id, { customer: "Tata Projects, Hyderabad", rate: 560000, months: 10, expectedSoDate: new Date(Date.now() + 10 * 86400e3).toISOString().slice(0, 10), reason: "Long-term domestic customer; rate is above the BU bid" });
  }
  const docsLeft = (await db.select().from(schema.cranes).where(eq(schema.cranes.cycleId, cy.id)).orderBy(schema.cranes.equipmentId)).filter((c) => c.stage === "DOCUMENTS");
  const ic = docsLeft.length > 1 ? docsLeft[docsLeft.length - 1] : null; // keep one crane waiting for documents / NOC
  if (ic) {
    // International claim-back by Strategy for SMME on a crane heading to sale → CSO
    const av = ic.availableFrom ?? ic.soEnd ?? "";
    await wf.intlClaimBack(strat, ic.id, { bu: "BU3", currency: "USD", rate: 6500, months: 12, startDate: av > soon ? av : soon, customer: "ADNOC Ruwais refinery", reason: "Shutdown contract won; cheaper than hiring locally" });
  }
  if (offered[3]) {
    // Offered to SFRPL, declined → heading to sale; SFRPL can still claim it back later
    await wf.offerToBus(strat, offered[3].id, ["BU1"]);
    await wf.submitBid(await actor("BU", "BU1"), offered[3].id, { interested: false, note: "No project this quarter" });
  }
  console.log("Sample approvals added: a sale (CEO), a scrap (SCM Head), a BU award (CSO), a claim-back (CBO), a joint claim-back (CBO + CSO), an international claim-back (CSO).");
  process.exit(0);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
