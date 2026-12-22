import { getActor } from "@/lib/auth";
import { buildTemplate } from "@/lib/bulk";
import { AccessDenied } from "@/lib/actor";

export async function GET(_: Request, { params }: { params: Promise<{ key: string }> }) {
  const a = await getActor();
  if (!a) return new Response("Sign in first.", { status: 401 });
  try {
    const { key } = await params;
    const t = await buildTemplate(a, key);
    return new Response(new Uint8Array(t.bytes), { headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${t.name.replace(/[^A-Za-z0-9 ._-]/g, "")}"`, "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof AccessDenied) return new Response("Not found", { status: 404 });
    throw e;
  }
}
