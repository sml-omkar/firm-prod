import Link from "next/link";
import { cookies } from "next/headers";
import { requireActor } from "@/lib/auth";
import { ROLE_LABEL, buName, BUS } from "@/lib/roles";
import { BuNamesProvider } from "@/components/BuNames";
import { logoutAction, switchRoleAction } from "../actions";
import { inboxCounts, activeCycle } from "@/lib/queries";
import { NavTracker, type NavItem } from "@/components/Nav";
import { Sidebar, MobileDrawer, Breadcrumb, TopSearch, ThemeToggle, UserMenu, Avatar } from "@/components/Shell";
import { Toaster } from "@/components/Toaster";
import { specsFor, docKindFor } from "@/lib/bulk";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const a = await requireActor();
  const admin = a.role === "ADMIN";
  const bu = a.role === "BU";
  const { total } = admin ? { total: 0 } : await inboxCounts(a);
  const bulk = specsFor(a.role).length > 0 || !!docKindFor(a.role);
  const items: NavItem[] = admin
    ? [{ href: "/admin/users", label: "Users", icon: "users" }, { href: "/admin/bus", label: "Business units", icon: "globe" }, { href: "/admin/settings", label: "Settings", icon: "settings" }, { href: "/cranes", label: "Crane register", icon: "list" }]
    : [
        { href: "/", label: "My actions", badge: total, icon: "home" },
        { href: "/cranes", label: "Crane register", icon: "list" },
        ...(bulk ? [{ href: "/bulk", label: "Bulk upload", icon: "upload" as const }] : []),
        ...(bu ? [] : [{ href: "/cycles", label: "Cycles", icon: "cycle" as const }]),
      ];
  const roleText = bu ? `BU · ${buName(a.buCode)}` : ROLE_LABEL[a.role];
  const jar = await cookies();
  const flash = jar.get("firm_flash")?.value ?? null;
  const theme = jar.get("firm_theme")?.value === "dark" ? "dark" : "light";
  const cycle = bu ? null : await activeCycle();

  const menu = (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-3"><Avatar name={a.name} /><div className="min-w-0 leading-tight"><div className="truncate font-semibold">{a.name}</div><div className="truncate text-xs text-slate-500">{roleText}</div></div></div>
      {a.roles.length > 1 && (
        <form action={switchRoleAction} className="space-y-1.5 border-t border-slate-100 pt-3">
          <label className="block text-xs font-medium text-slate-500" htmlFor="act-as">Act as</label>
          <div className="flex gap-2"><select id="act-as" name="role" defaultValue={a.role} className="input !py-1.5">{a.roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select><button className="btn-secondary !px-3 !py-1.5">Switch</button></div>
        </form>
      )}
      <form action={logoutAction} className="border-t border-slate-100 pt-3"><button className="btn-secondary w-full !py-1.5">Sign out</button></form>
    </div>
  );
  const userCard = (
    <div className="flex items-center gap-3 rounded-xl p-3 ring-1 ring-inset ring-slate-200">
      <Avatar name={a.name} size="h-9 w-9 text-xs" />
      <div className="min-w-0 leading-tight"><div className="truncate text-sm font-semibold text-slate-900">{a.name}</div><div className="truncate text-xs text-slate-500">{roleText}</div></div>
    </div>
  );

  return (
    <div className="flex min-h-screen">
      <Sidebar items={items} user={userCard} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex h-[60px] items-center gap-3 px-4 md:px-8">
            <MobileDrawer items={items} user={userCard} />
            <Breadcrumb />
            <div className="ml-auto flex min-w-0 items-center gap-2 md:gap-3">
              <TopSearch />
              {cycle && (
                <Link href={`/cycles/${cycle.id}`} title="Current cycle" className="hidden max-w-[250px] items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm text-slate-800 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 xl:flex">
                  <svg viewBox="0 0 24 24" className="h-4 w-4 text-brand" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
                  <span className="truncate">{cycle.name} · {fmtDate(cycle.endDate)}</span>
                </Link>
              )}
              <ThemeToggle initial={theme} />
              <UserMenu name={a.name} role={roleText}>{menu}</UserMenu>
            </div>
          </div>
        </header>
        <main className="page-glow flex-1 px-4 py-6 md:px-8 md:py-8"><div className="mx-auto max-w-[1400px]"><BuNamesProvider list={BUS.map((b) => ({ code: b.code, name: b.name }))}>{children}</BuNamesProvider></div></main>
        <footer className="border-t border-slate-200 bg-white px-4 py-3 text-right text-xs text-slate-500 md:px-8">FIRM · Fleet exit cycle · Sanghvi Movers Limited</footer>
      </div>
      <Toaster flash={flash} />
      <NavTracker />
    </div>
  );
}
