import { getActor } from "@/lib/auth";
import { buildTemplate } from "@/lib/importer";
export async function GET() {
  const a = await getActor();
  if (!a || a.role !== "FPNA") return new Response("Not found", { status: 404 });
  const buf = await buildTemplate();
  return new Response(new Uint8Array(buf), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": 'attachment; filename="FIRM fleet template.xlsx"', "Cache-Control": "no-store" } });
}
