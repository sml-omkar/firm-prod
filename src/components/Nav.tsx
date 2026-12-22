"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export type NavItem = { href: string; label: string; badge?: number; icon: keyof typeof ICONS };
export const ICONS = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  upload: "M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  cycle: "M4 4v6h6M20 20v-6h-6M5.5 15a7 7 0 0 0 12.4 2M18.5 9A7 7 0 0 0 6.1 7",
  users: "M17 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 20v-2a4 4 0 0 0-3-3.9M16 2.1a4 4 0 0 1 0 7.8",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
  settings: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
};
function Icon({ name }: { name: keyof typeof ICONS }) {
  return <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] flex-none" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name]} /></svg>;
}
function isOn(p: string, href: string) { return href === "/" ? p === "/" : p === href || p.startsWith(href + "/"); }

export function TopNav({ items }: { items: NavItem[] }) {
  const p = usePathname();
  return (
    <nav className="hidden gap-1 md:flex">
      {items.map((l) => (
        <Link key={l.href} href={l.href} className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${isOn(p, l.href) ? "bg-slate-100 font-medium text-slate-900" : "text-slate-600 hover:text-slate-900"}`}>
          {l.label}{l.badge ? <span className="rounded-full bg-brand px-1.5 text-xs text-white">{l.badge}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** Phone: a menu button that opens the same links. */
export function MobileMenu({ items, footer }: { items: NavItem[]; footer: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const p = usePathname();
  useEffect(() => setOpen(false), [p]);
  const total = items.reduce((s, i) => s + (i.badge ?? 0), 0);
  return (
    <div className="md:hidden">
      <button onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open} className="relative rounded-md p-2 text-slate-700 hover:bg-slate-100">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d={open ? "M6 6l12 12M18 6 6 18" : "M4 7h16M4 12h16M4 17h16"} /></svg>
        {!open && total > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-brand" />}
      </button>
      {open && (
        <div className="absolute inset-x-0 top-14 z-30 border-b border-slate-200 bg-white px-4 pb-4 pt-2 shadow-lg">
          {items.map((l) => (
            <Link key={l.href} href={l.href} className={`flex items-center justify-between rounded-md px-3 py-2.5 text-sm ${isOn(p, l.href) ? "bg-slate-100 font-medium" : "text-slate-700"}`}>
              {l.label}{l.badge ? <span className="rounded-full bg-brand px-1.5 text-xs text-white">{l.badge}</span> : null}
            </Link>
          ))}
          <div className="mt-2 border-t border-slate-100 pt-3">{footer}</div>
        </div>
      )}
    </div>
  );
}

/** Remembers the pages visited inside FIRM in this tab, so Back returns to the dashboard, list or page you came from. */
export function NavTracker() {
  const p = usePathname();
  useEffect(() => {
    try {
      const url = window.location.pathname + window.location.search;
      const h: string[] = JSON.parse(sessionStorage.getItem("firm_nav") ?? "[]");
      if (h[h.length - 1] !== url) { h.push(url); sessionStorage.setItem("firm_nav", JSON.stringify(h.slice(-30))); }
    } catch { /* storage unavailable */ }
  }, [p]);
  return null;
}

/** Back to wherever you came from inside FIRM (dashboard, filtered list, …); falls back to a sensible page. */
export function BackButton({ fallback, label = "Back" }: { fallback: string; label?: string }) {
  const router = useRouter();
  return (
    <button type="button" onClick={() => {
      let target = fallback;
      try {
        const h: string[] = JSON.parse(sessionStorage.getItem("firm_nav") ?? "[]");
        const here = window.location.pathname;
        while (h.length && h[h.length - 1].split("?")[0] === here) h.pop();
        if (h.length) target = h.pop()!;
        sessionStorage.setItem("firm_nav", JSON.stringify(h));
      } catch { /* use fallback */ }
      router.push(target);
    }}
      className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"><svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M19 12H5m6-6-6 6 6 6" /></svg>{label}
    </button>
  );
}
