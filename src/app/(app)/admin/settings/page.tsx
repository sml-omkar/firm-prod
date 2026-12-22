import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { getSettings, SETTING_LABELS, type Settings } from "@/lib/settings";
import { Card, PageHead } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { saveSettingsAction } from "../../../actions";

export default async function SettingsPage() {
  const a = await requireActor();
  if (a.role !== "ADMIN") notFound();
  const s = await getSettings();
  const keys = Object.keys(s) as (keyof Settings)[];
  return (
    <>
      <PageHead eyebrow="Administration" title="Settings" sub="Thresholds and FX rates used by FIRM. Changes apply to new actions; past decisions keep their values in the history." />
      <Card>
        <ActionForm action={saveSettingsAction} submit="Save settings" resetOnOk={false}>
          <div className="grid gap-4 sm:grid-cols-3">
            {keys.map((k) => <label key={k} className="field"><span>{SETTING_LABELS[k] ?? k}</span><input name={k} type="number" step="any" min={0} defaultValue={s[k]} required /></label>)}
          </div>
        </ActionForm>
      </Card>
    </>
  );
}
