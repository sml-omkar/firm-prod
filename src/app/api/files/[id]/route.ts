import { eq } from "drizzle-orm";
import { getActor } from "@/lib/auth";
import { getDb, schema } from "@/db";
import { craneDetail } from "@/lib/queries";
import { readStored, safeDownloadName } from "@/lib/files";

// Files are only served through here: signed-in, allowed to see the crane and the file kind, always as a download.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await getActor();
  if (!a) return new Response("Sign in first.", { status: 401 });
  const { id } = await params;
  const db = await getDb();
  const [f] = await db.select().from(schema.files).where(eq(schema.files.id, Number(id)));
  if (!f || !f.craneId) return new Response("Not found", { status: 404 });
  try {
    const d = await craneDetail(a, f.craneId);
    // Load charts are shared across cycles of the same crane, so check by visible list.
    if (!d || !d.files.some((x) => x.id === f.id)) {
      const [c] = await db.select().from(schema.cranes).where(eq(schema.cranes.id, f.craneId));
      const ok = c && f.kind === "LOAD_CHART" && a.role !== "BU";
      if (!ok) return new Response("Not found", { status: 404 });
    }
  } catch { return new Response("Not found", { status: 404 }); }
  const bytes = readStored(f.storedAs);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `attachment; filename="${safeDownloadName(f.name)}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
