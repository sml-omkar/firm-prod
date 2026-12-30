import { redirect } from "next/navigation";
import { getActor } from "@/lib/auth";
import { demoLoginAction } from "../actions";
import { LoginForm } from "./LoginForm";
import { Logo } from "@/components/Shell";
import { DEMO_USERS } from "@/db/setup";
import { ROLE_LABEL } from "@/lib/roles";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await getActor()) redirect("/");
  const demo = process.env.DEMO_MODE === "true";
  return (
    <main className="page-glow mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-8 flex flex-col items-center text-center">
        <Logo size={48} />
        <h1 className="mt-4 text-2xl font-semibold tracking-wide">FIRM</h1>
        <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-slate-500">Fleet exit cycle</p>
        <p className="mt-1 text-sm text-slate-500">Sanghvi Movers Limited</p>
      </div>
      <div className="card p-6 shadow-sm"><LoginForm /></div>
      {demo && (
        <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <p className="mb-3 text-xs font-medium text-amber-900">Demo mode – one-click sign-in for demo accounts (admin: <code>admin@firm.local</code> / <code>firm-demo-2026</code>). People added by the administrator sign in above with their own email and password and see the same data. Turn <code>DEMO_MODE</code> off before go-live.</p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_USERS.map((u) => (
              <form key={u.email} action={demoLoginAction}>
                <input type="hidden" name="email" value={u.email} />
                <button className="w-full rounded-md border border-amber-200 bg-white px-2 py-1.5 text-left text-xs font-medium hover:bg-amber-100">
                  {u.roles[0] === "BU" ? `BU – ${u.name}` : ROLE_LABEL[u.roles[0]]}
                </button>
              </form>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
