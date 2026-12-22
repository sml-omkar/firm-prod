import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { listUsers } from "@/lib/queries";
import { Card, PageHead } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { resetPasswordAction, saveUserAction, userActiveAction } from "../../../actions";
import { activeBus, ROLES, ROLE_LABEL, buName } from "@/lib/roles";
import { fmtDateTime } from "@/lib/format";

function UserFields({ u }: { u?: Awaited<ReturnType<typeof listUsers>>[number] }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="field"><span>Name</span><input name="name" required defaultValue={u?.name} maxLength={80} /></label>
        <label className="field"><span>Email</span><input name="email" type="email" required defaultValue={u?.email} /></label>
        <label className="field"><span>Designation</span><input name="designation" defaultValue={u?.designation ?? ""} maxLength={80} /></label>
        <label className="field"><span>BU (only for BU role)</span><select name="buCode" defaultValue={u?.buCode ?? ""}><option value="">—</option>{activeBus().map((b) => <option key={b.code} value={b.code}>{b.code} – {b.name}</option>)}</select></label>
        {!u && <label className="field"><span>Temporary password (10+ characters)</span><input name="password" type="password" required minLength={10} autoComplete="new-password" /></label>}
      </div>
      <fieldset><legend className="mb-1 text-xs font-medium text-slate-600">Roles</legend>
        <div className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-4">{ROLES.map((r) => <label key={r} className="flex items-center gap-2"><input type="checkbox" name="roles" value={r} defaultChecked={u?.roles.includes(r)} />{ROLE_LABEL[r]}</label>)}</div>
      </fieldset>
    </>
  );
}

export default async function Users() {
  const a = await requireActor();
  if (a.role !== "ADMIN") notFound();
  const users = await listUsers();
  return (
    <>
      <PageHead eyebrow="Administration" title="Users" sub="Administrators manage people and roles only – they can't act on cranes." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {users.map((u) => (
            <details key={u.id} className="card">
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm">
                <span><b>{u.name}</b> <span className="text-slate-500">{u.email}</span>{!u.active && <span className="ml-2 rounded bg-slate-200 px-1.5 text-xs">Inactive</span>}</span>
                <span className="text-xs text-slate-500">{u.roles.map((r) => (r === "BU" ? `BU ${buName(u.buCode)}` : ROLE_LABEL[r as keyof typeof ROLE_LABEL])).join(", ")}</span>
              </summary>
              <div className="space-y-5 border-t border-slate-100 p-4">
                <ActionForm action={saveUserAction} hidden={{ userId: u.id }} submit="Save" resetOnOk={false}><UserFields u={u} /></ActionForm>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ActionForm action={resetPasswordAction} hidden={{ userId: u.id }} submit="Set password" tone="secondary">
                    <label className="field"><span>New password</span><input name="password" type="password" required minLength={10} autoComplete="new-password" /></label>
                  </ActionForm>
                  {u.id !== a.id && <ActionForm action={userActiveAction} hidden={{ userId: u.id, active: String(!u.active) }} submit={u.active ? "Deactivate" : "Reactivate"} tone={u.active ? "danger" : "secondary"}
                    confirm={u.active ? `Deactivate ${u.name}? They are signed out at once.` : undefined}>
                    <p className="text-xs text-slate-500">Last sign-in: {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "never"}</p>
                  </ActionForm>}
                </div>
              </div>
            </details>
          ))}
        </div>
        <Card title="Add a person"><ActionForm action={saveUserAction} submit="Add person"><UserFields /></ActionForm></Card>
      </div>
    </>
  );
}
