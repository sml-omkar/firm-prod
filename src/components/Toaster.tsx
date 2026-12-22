"use client";
import { useEffect, useState } from "react";

export function Toaster({ flash }: { flash: string | null }) {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    try {
      const { m, t } = JSON.parse(decodeURIComponent(flash)) as { m: string; t: number };
      const seen = sessionStorage.getItem("firm_flash_seen");
      if (String(t) === seen || Date.now() - t > 15000) return;
      sessionStorage.setItem("firm_flash_seen", String(t));
      setMsg(m);
      const h = setTimeout(() => setMsg(null), 4500);
      return () => clearTimeout(h);
    } catch { /* ignore */ }
  }, [flash]);
  if (!msg) return null;
  return (
    <div role="status" className="fixed bottom-4 left-4 right-4 z-50 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-md sm:left-auto sm:max-w-sm">
      <span className="font-semibold">✓</span>
      <span>{msg}</span>
      <button onClick={() => setMsg(null)} className="ml-auto text-emerald-600 hover:text-emerald-900" aria-label="Close">×</button>
    </div>
  );
}
