import ExcelJS from "exceljs";
import { getActor } from "@/lib/auth";
import { listCranes } from "@/lib/queries";
import { STAGE_LABEL } from "@/lib/stages";
import { ROLE_LABEL } from "@/lib/roles";

// Exports exactly what this person can see on the Cranes page (no MPP / yields for roles that can't see them).
export async function GET(req: Request) {
  const a = await getActor();
  if (!a) return new Response("Sign in first.", { status: 401 });
  const u = new URL(req.url);
  const cy = u.searchParams.get("cycle");
  const rows = await listCranes(a, { view: "all", cycleId: cy === "all" ? "all" : cy ? Number(cy) : undefined });
  const closed: typeof rows = [];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Cranes");
  ws.addRow(["Equipment ID", "Crane", "Age (y)", "Stage", "Status", "With", "Days in stage", "Flags", "Location"]);
  ws.getRow(1).font = { bold: true };
  for (const r of [...rows, ...closed]) ws.addRow([r.equipmentId, r.title, r.age, STAGE_LABEL[r.stage], r.sub, r.pending.map((p) => ROLE_LABEL[p]).join(", "), r.stage === "CLOSED" ? "" : r.daysInStage, r.flags.join(", "), r.location ?? ""]);
  ws.columns.forEach((c) => { c.width = 18; });
  const buf = await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(buf as ArrayBuffer), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": 'attachment; filename="FIRM cranes.xlsx"', "Cache-Control": "no-store" } });
}
