"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ICONS, type NavItem } from "./Nav";

function Icon({ name, className = "h-[18px] w-[18px]" }: { name: keyof typeof ICONS; className?: string }) {
  return <svg viewBox="0 0 24 24" className={`${className} flex-none`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name]} /></svg>;
}
const isOn = (p: string, href: string) => (href === "/" ? p === "/" : p === href || p.startsWith(href + "/"));

/** Sanghvi-style mark: red rounded square with a white S-curve. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="7" fill="#C8102E" />
      <path d="M21 10.5c-1.2-1.3-3-2-5-2-3 0-5 1.6-5 3.8 0 4.9 10 3 10 7.6 0 2.3-2.2 3.8-5.2 3.8-2.2 0-4.1-.8-5.3-2.2" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function NavLinks({ items, collapsed }: { items: NavItem[]; collapsed?: boolean }) {
  const p = usePathname();
  return (
    <nav className="space-y-1">
      {items.map((l) => {
        const on = isOn(p, l.href);
        return (
          <Link key={l.href} href={l.href} title={collapsed ? l.label : undefined}
            className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] transition ${on ? "bg-brand-light font-medium text-slate-900" : "text-slate-700 hover:bg-slate-100"} ${collapsed ? "justify-center px-2" : ""}`}>
            <span className={on ? "text-brand" : "text-slate-500 group-hover:text-slate-700"}><Icon name={l.icon} /></span>
            {!collapsed && <span className="flex-1">{l.label}</span>}
            {l.badge ? <span className={`rounded-full bg-brand px-1.5 text-[11px] font-semibold leading-5 text-white ${collapsed ? "absolute ml-6 -mt-5" : ""}`}>{l.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function Sidebar({ items, user }: { items: NavItem[]; user: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => { try { setCollapsed(localStorage.getItem("firm_sidebar") === "1"); } catch { /* ignore */ } }, []);
  useEffect(() => { document.documentElement.style.setProperty("--sb", collapsed ? "76px" : "256px"); }, [collapsed]);
  const toggle = () => { const v = !collapsed; setCollapsed(v); try { localStorage.setItem("firm_sidebar", v ? "1" : "0"); } catch { /* ignore */ } };
  return (
    <aside className={`sticky top-0 hidden h-screen flex-none flex-col border-r border-slate-200 bg-white md:flex ${collapsed ? "w-[76px]" : "w-64"}`}>
      <div className={`flex h-[72px] items-center gap-3 px-5 ${collapsed ? "justify-center px-2" : ""}`}>
        <Link href="/" className="flex items-center gap-3"><Logo />
          {!collapsed && <span className="leading-tight"><span className="block text-[15px] font-semibold tracking-wide text-slate-900">FIRM</span><span className="block text-[10.5px] font-medium uppercase tracking-[0.18em] text-slate-500">Fleet exit cycle</span></span>}
        </Link>
        {!collapsed && <button onClick={toggle} aria-label="Collapse menu" className="ml-auto rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M15 10l-2 2 2 2" /></svg></button>}
      </div>
      {collapsed && <button onClick={toggle} aria-label="Expand menu" className="mx-auto mb-2 rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M13 10l2 2-2 2" /></svg></button>}
      <div className={`flex-1 overflow-y-auto ${collapsed ? "px-2" : "px-4"}`}>
        {!collapsed && <p className="mb-2 mt-2 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">FIRM cycle</p>}
        <NavLinks items={items} collapsed={collapsed} />
      </div>
      {!collapsed && <div className="p-4">{user}</div>}
    </aside>
  );
}

/** Phone: menu button that opens the sidebar as a drawer. */
export function MobileDrawer({ items, user }: { items: NavItem[]; user: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const p = usePathname();
  useEffect(() => setOpen(false), [p]);
  const total = items.reduce((s, i) => s + (i.badge ?? 0), 0);
  return (
    <div className="md:hidden">
      <button onClick={() => setOpen(true)} aria-label="Menu" className="relative -ml-1 rounded-md p-2 text-slate-700 hover:bg-slate-100">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        {total > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-brand" />}
      </button>
      {open && (
        <div className="fixed inset-0 z-40">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center gap-3 px-5"><Logo /><span className="leading-tight"><span className="block font-semibold">FIRM</span><span className="block text-[10.5px] uppercase tracking-[0.18em] text-slate-500">Fleet exit cycle</span></span>
              <button onClick={() => setOpen(false)} aria-label="Close menu" className="ml-auto rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
            <div className="flex-1 overflow-y-auto px-4"><p className="mb-2 mt-2 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">FIRM cycle</p><NavLinks items={items} /></div>
            <div className="p-4">{user}</div>
          </div>
        </div>
      )}
    </div>
  );
}

const SECTION: [string, string][] = [["/cranes/", "Crane"], ["/cranes", "Crane register"], ["/bulk", "Bulk upload"], ["/cycles", "Cycles"], ["/admin/users", "Users"], ["/admin/settings", "Settings"], ["/admin/bus", "Business units"]];
export function Breadcrumb() {
  const p = usePathname();
  const here = p === "/" ? "My actions" : SECTION.find(([k]) => p.startsWith(k))?.[1] ?? "";
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-2 text-sm text-slate-600 lg:flex">
      <span className="whitespace-nowrap">Sanghvi Movers Limited</span>
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-slate-500" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 6 6 6-6 6" /></svg>
      <span className="truncate font-medium text-slate-900">{here}</span>
    </nav>
  );
}

/** Search box in the top bar: "/" or ⌘K focuses it; Enter searches the crane register. */
export function TopSearch() {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) { e.preventDefault(); ref.current?.focus(); }
    };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, []);
  return (
    <form role="search" className="relative hidden w-full max-w-[260px] md:block" onSubmit={(e) => { e.preventDefault(); const q = ref.current?.value.trim(); router.push(q ? `/cranes?view=all&q=${encodeURIComponent(q)}` : "/cranes"); }}>
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input ref={ref} type="search" placeholder="Search asset code, model or location…" aria-label="Search cranes"
        className="w-full rounded-lg border-0 bg-white py-2 pl-9 pr-16 text-sm ring-1 ring-inset ring-slate-200 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-brand/40" />
      <span className="pointer-events-none absolute right-2 top-1/2 flex -translate-y-1/2 gap-1"><kbd className="kbd">/</kbd><kbd className="kbd">⌘K</kbd></span>
    </form>
  );
}

export function ThemeToggle({ initial }: { initial: "light" | "dark" }) {
  const [theme, setTheme] = useState(initial);
  const flip = () => {
    const t = theme === "dark" ? "light" : "dark";
    setTheme(t);
    document.documentElement.classList.toggle("dark", t === "dark");
    document.cookie = `firm_theme=${t}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <button type="button" onClick={flip} aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"} title={theme === "dark" ? "Light theme" : "Dark theme"}
      className="flex h-9 w-9 flex-none items-center justify-center rounded-lg text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-100">
      {theme === "dark"
        ? <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        : <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>}
    </button>
  );
}

/** Avatar with initials; opens a small menu (switch role, sign out). */
export function UserMenu({ name, role, children }: { name: string; role: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close); return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 hover:bg-slate-100">
        <Avatar name={name} />
        <span className="hidden max-w-[150px] text-left leading-tight sm:block"><span className="block truncate whitespace-nowrap text-sm font-semibold text-slate-900">{name}</span><span className="block truncate whitespace-nowrap text-xs text-slate-500">{role}</span></span>
        <svg viewBox="0 0 24 24" className="hidden h-4 w-4 text-slate-500 sm:block" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-64 rounded-xl bg-white p-3 shadow-lg ring-1 ring-slate-900/10">{children}</div>}
    </div>
  );
}

export function Avatar({ name, size = "h-8 w-8 text-xs" }: { name: string; size?: string }) {
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  return <span className={`flex flex-none items-center justify-center rounded-full bg-brand font-semibold text-white ${size}`}>{ini || "?"}</span>;
}
