import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { loadBus } from "@/lib/bus";
import { Card, PageHead, Pill } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { saveBuAction } from "../../../actions";
import { CURRENCIES } from "@/lib/settings";

function BuFields({ b }: { b?: { code: string; name: string; country: string; currency: string; active: boolean } }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="field"><span>BU name</span><input name="name" required minLength={2} maxLength={60} defaultValue={b?.name} placeholder="e.g. Sanghvi Oman" /></label>
      <label className="field"><span>Country</span><input name="country" required minLength={2} maxLength={60} defaultValue={b?.country} placeholder="e.g. Oman" /></label>
      <label className="field"><span>Bid currency</span><select name="currency" required defaultValue={b?.currency ?? "USD"}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      {b && <label className="field"><span>Status</span><select name="active" defaultValue={b.active ? "yes" : "no"}><option value="yes">Active – can receive offers</option><option value="no">Inactive – no new offers or users</option></select></label>}
    </div>
  );
}

export default async function BusPage() {
  const a = await requireActor();
  if (a.role !== "ADMIN") notFound();
  const bus = await loadBus();
  return (
    <>
      <PageHead eyebrow="Administration" title="Business units" sub="International BUs that Strategy can offer cranes to. Add a BU here, then add its people under Users with the BU role." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {bus.map((b) => (
            <details key={b.code} className="card">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
                <span className="flex items-center gap-3"><span className="font-mono font-semibold">{b.code}</span><b>{b.name}</b><span className="text-slate-500">{b.country} · bids in {b.currency}</span></span>
                <Pill tone={b.active ? "green" : "slate"}>{b.active ? "Active" : "Inactive"}</Pill>
              </summary>
              <div className="border-t border-slate-100 p-5">
                <ActionForm action={saveBuAction} hidden={{ code: b.code }} submit="Save" resetOnOk={false}><BuFields b={b} /></ActionForm>
              </div>
            </details>
          ))}
        </div>
        <Card title="Add a BU" sub="The code (BU4, BU5 …) is given automatically.">
          <ActionForm action={saveBuAction} submit="Add BU"><BuFields /></ActionForm>
          <p className="mt-3 text-xs text-slate-500">The bid currency needs an FX rate under Settings. A BU can be deactivated but not deleted, so its history stays readable.</p>
        </Card>
      </div>
    </>
  );
}
