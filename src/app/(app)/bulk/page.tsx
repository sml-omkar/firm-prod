import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { specsFor, docKindFor, DOC_KINDS } from "@/lib/bulk";
import { Card, PageHead } from "@/components/ui";
import { DocsUpload } from "./DocsUpload";

export default async function BulkHome() {
  const a = await requireActor();
  const specs = specsFor(a.role);
  const kind = docKindFor(a.role);
  if (!specs.length && !kind) notFound();
  const counts = await Promise.all(specs.map(async (s) => (await s.eligible(a)).length));
  return (
    <>
      <PageHead crumbs={[{ href: "/", label: "Dashboard" }, { label: "Bulk upload" }]} eyebrow="FIRM cycle" title="Bulk upload"
        sub="Do your actions for many cranes at once: download an Excel pre-filled with the cranes waiting for you, fill it, upload, check, apply." />
      {specs.length > 0 && (
        <div className="mb-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {specs.map((s, i) => (
            <Link key={s.key} href={`/bulk/${s.key}`} className="group card p-5 shadow-sm transition hover:border-brand/40 hover:shadow">
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-sm font-semibold text-slate-900 group-hover:text-brand">{s.title}</h2>
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${counts[i] ? "bg-brand text-white" : "bg-slate-100 text-slate-500"}`}>{counts[i]}</span>
              </div>
              <p className="mt-1.5 text-sm text-slate-500">{s.description}</p>
              <p className="mt-3 text-sm font-medium text-brand">Open →</p>
            </Link>
          ))}
        </div>
      )}
      {kind && (
        <div id="docs" className="scroll-mt-20">
          <Card title={`Upload ${DOC_KINDS[kind].title.toLowerCase()} by file name`}
            sub="Name each file with the Equipment ID – e.g. SML-1001.pdf, SML-1001 front.jpg, SML-1001_2.png – and drop them all at once. Files are matched to cranes waiting for them.">
            <DocsUpload />
          </Card>
        </div>
      )}
    </>
  );
}
