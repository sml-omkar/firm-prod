"use client";
// Gives browser-side components the current BU names (the list lives in the database).
import { createContext, useContext } from "react";
type B = { code: string; name: string };
const Ctx = createContext<B[]>([]);
export function BuNamesProvider({ list, children }: { list: B[]; children: React.ReactNode }) { return <Ctx.Provider value={list}>{children}</Ctx.Provider>; }
export function useBuName() {
  const list = useContext(Ctx);
  return (code?: string | null) => { const b = list.find((x) => x.code === code); return b ? `${b.code} – ${b.name}` : code ?? ""; };
}
