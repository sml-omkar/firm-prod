import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth";
import { listUsers } from "@/lib/queries";
import { Card, PageHead, Pill } from "@/components/ui";
import { ActionForm } from "@/components/ActionForm";
import { resetPasswordAction, saveUserAction, userActiveAction } from "../../../actions";
import { activeBus, ROLES, ROLE_LABEL, buName } from "@/lib/roles";
import { fmtDateTime } from "@/lib/format";

type User = Awaited<ReturnType<typeof listUsers>>[number];

function UserFields({ u }: { u?: User }) {
  const creating = !u;
  return (
    <div className="space-y-5">
      <div>
        {creating && <h3 className="text-sm font-semibold text-slate-900">Personal details</h3>}
        <div className={`grid gap-4 ${creating ? "mt-3 sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"}`}>
          <label className="field"><span>Name</span><input name="name" required defaultValue={u?.name} maxLength={80} placeholder="Full name" /></label>
          <label className="field"><span>Email</span><input name="email" type="email" required defaultValue={u?.email} placeholder="name@company.com" /></label>
          <label className="field"><span>Designation</span><input name="designation" defaultValue={u?.designation ?? ""} maxLength={80} placeholder="Role in the organisation" /></label>
          {!creating && <label className="field"><span>BU (only for BU role)</span><select name="buCode" defaultValue={u?.buCode ?? ""}><option value="">—</option>{activeBus().map((b) => <option key={b.code} value={b.code}>{b.code} – {b.name}</option>)}</select></label>}
        </div>
      </div>
      {creating && <div>
        <h3 className="text-sm font-semibold text-slate-900">Login and BU access</h3>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="field"><span>BU (only for BU role)</span><select name="buCode" defaultValue=""><option value="">—</option>{activeBus().map((b) => <option key={b.code} value={b.code}>{b.code} – {b.name}</option>)}</select><small className="mt-1 block text-xs text-slate-500">Required when the International BU role is selected.</small></label>
          <label className="field"><span>Temporary password (10+ characters)</span><input name="password" type="password" required minLength={10} autoComplete="new-password" /><small className="mt-1 block text-xs text-slate-500">Emailed to the person along with a link to set their own password.</small></label>
        </div>
      </div>}
      <fieldset>
        <legend className="text-xs font-semibold text-slate-700">{creating ? "Roles and access" : "Roles"}</legend>
        {creating && <p className="mt-1 text-xs text-slate-500">Select one or more roles. You can change access later from this user&apos;s card.</p>}
        <div className={`mt-3 grid gap-2 ${creating ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" : "grid-cols-2 sm:grid-cols-4"}`}>
          {ROLES.map((r) => <label key={r} className={creating ? "flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm transition hover:border-brand/40 hover:bg-slate-50" : "flex items-center gap-2 text-sm"}>
            <input type="checkbox" name="roles" value={r} defaultChecked={u?.roles.includes(r)} className="chk" />
            <span>{ROLE_LABEL[r]}</span>
          </label>)}
        </div>
      </fieldset>
    </div>
  );
}

function roleText(u: User, role: string) {
  return role === "BU" ? `BU ${buName(u.buCode)}` : ROLE_LABEL[role as keyof typeof ROLE_LABEL];
}

export default async function Users() {
  const a = await requireActor();
  if (a.role !== "ADMIN") notFound();
  const users = await listUsers();
  return (
    <>
      <PageHead eyebrow="Administration" title="User management" sub="Administrators manage people and roles only – they can't act on cranes." />
      <div className="space-y-6">
        <Card title="Add a person" sub="Create a login, assign FIRM access, and email the person their temporary password and password reset link.">
          <ActionForm action={saveUserAction} submit="Add person">
            <UserFields />
            <p className="text-xs text-slate-500">The temporary password must contain at least 10 characters. The welcome email includes the temporary password and a single-use link (valid 48 hours) to set a new password. If several roles are assigned, the person can switch dashboards from the user menu after signing in.</p>
          </ActionForm>
        </Card>

        <section aria-labelledby="people-heading">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="people-heading" className="text-[15px] font-semibold text-slate-900">People and access</h2>
              <p className="mt-0.5 text-xs text-slate-500">Expand a person to edit their details, roles, password, or status.</p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{users.length} {users.length === 1 ? "person" : "people"}</span>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            {users.map((u) => (
              <details key={u.id} className="card overflow-hidden">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-4">
                  <span aria-hidden="true" className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-brand-light text-sm font-semibold text-brand">{u.name.trim().charAt(0).toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2"><b className="text-sm text-slate-900">{u.name}</b>{!u.active && <Pill tone="slate">Inactive</Pill>}</span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">{u.email}</span>
                    <span className="mt-2 flex flex-wrap gap-1">{u.roles.map((r) => <Pill key={r} tone={r === "ADMIN" ? "violet" : "slate"}>{roleText(u, r)}</Pill>)}</span>
                  </span>
                  <span className="flex-none text-xs font-medium text-brand">Edit</span>
                </summary>
                <div className="space-y-5 border-t border-slate-100 p-4">
                  <ActionForm action={saveUserAction} hidden={{ userId: u.id }} submit="Save changes" resetOnOk={false}><UserFields u={u} /></ActionForm>
                  <div className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
                    <ActionForm action={resetPasswordAction} hidden={{ userId: u.id }} submit="Set password" tone="secondary">
                      <label className="field"><span>New password</span><input name="password" type="password" required minLength={10} autoComplete="new-password" /></label>
                    </ActionForm>
                    {u.id !== a.id && <ActionForm action={userActiveAction} hidden={{ userId: u.id, active: String(!u.active) }} submit={u.active ? "Deactivate" : "Reactivate"} tone={u.active ? "danger" : "secondary"}
                      confirm={u.active ? `Deactivate ${u.name}? They are signed out at once.` : undefined}>
                      <p className="text-xs text-slate-500">{u.active ? "This signs the person out immediately." : "Allow this person to sign in again."}</p>
                    </ActionForm>}
                  </div>
                  <p className="text-xs text-slate-500">Last sign-in: {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "never"}</p>
                </div>
              </details>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
