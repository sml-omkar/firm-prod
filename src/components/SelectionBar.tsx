"use client";
/** Floating bar that appears when rows are ticked – the one place for bulk actions. */
export function SelectionBar({ count, onClear, children }: { count: number; onClear: () => void; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 left-0 right-0 z-40 flex justify-center px-3 md:left-[var(--sb,256px)]">
      <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 keep-dark rounded-2xl bg-slate-900 px-3 py-2.5 text-sm text-white shadow-2xl ring-1 ring-black/10 sm:gap-3 sm:px-4">
        <span className="font-medium">{count} selected</span>
        <span className="hidden h-5 w-px bg-white/20 sm:block" />
        {children}
        <button type="button" onClick={onClear} className="rounded-lg px-2 py-1.5 text-white/70 hover:bg-white/10 hover:text-white">Clear</button>
      </div>
    </div>
  );
}
