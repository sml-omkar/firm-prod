// Pure business rules – no database access. Unit-tested in tests/rules.test.ts.
import type { Settings } from "./settings";
import type { Role } from "./roles";

export function computeFlags(yom: number, yieldPct: number, utilPct: number, s: Settings, year = new Date().getFullYear()) {
  const age = year - yom;
  return {
    age,
    oldFleet: age >= s.oldFleetAgeYears,
    rg: utilPct >= s.rgMinUtilPct && yieldPct >= s.rgMinYieldPct,
  };
}

/** Young RG cranes and Marketable + Deployable NRG cranes are out of scope after both reviews. */
export function isNotInFirm(c: { rg: boolean; oldFleet: boolean; maintDeployable: boolean | null; salesMarketable?: boolean | null }): boolean {
  return c.maintDeployable === true && ((c.rg && !c.oldFleet) || c.salesMarketable === true);
}

/** Proposed route after the required reviews are complete. */
// Non-deployable -> sale/scrap. Marketable + deployable -> close as Not in FIRM before Old Fleet routing.
// Old Fleet -> BUs. Other NRG -> BUs; RG follows the existing RG rules.
export function proposeRoute(c: { rg: boolean; oldFleet: boolean; maintDeployable: boolean | null; salesMarketable?: boolean | null }): "BU" | "SALE" | "KEEP" {
  if (c.maintDeployable === false) return "SALE";
  if (c.salesMarketable === true && c.maintDeployable === true) return "KEEP";
  if (c.oldFleet) return "BU";
  if (!c.rg) return c.salesMarketable ? "KEEP" : "BU";
  return "KEEP";
}

/** Variance of a quote vs its benchmark (MPP for sale, scrap value for scrap), in %. */
export function variancePct(value: number, benchmark: number): number {
  return ((value - benchmark) / benchmark) * 100;
}

/** Band owner who approves a sale / scrap price. Decision: band owner only, others notified. */
export function approverForVariance(variance: number, s: Settings): Role {
  if (variance >= 0) return "SCM_HEAD";
  if (variance >= -s.ceoBandPct - 1e-9) return "CEO";
  return "MD";
}

/** Date the crane can be handed over: "Available from" (upload template today, SAP later), else the current SO end. */
export function availableOn(c: { availableFrom?: string | null; soEnd?: string | null }): string | null {
  return c.availableFrom ?? c.soEnd ?? null;
}

export function toInr(amount: number, currency: string, s: Settings): number {
  const rate = (s as unknown as Record<string, number>)["fx_" + currency];
  if (!rate) throw new Error(`No FX rate for ${currency}`);
  return amount * rate;
}

/** Monthly rental yield vs MPP, in %. */
export function monthlyYieldPct(rateInr: number, mpp: number | null): number | null {
  if (!mpp || mpp <= 0) return null;
  return (rateInr / mpp) * 100;
}

/** CSO approval required when the chosen bid isn't the best yield or is below the threshold. */
export function awardNeedsCso(chosenYield: number | null, bestYield: number | null, s: Settings): boolean {
  if (chosenYield === null) return true;
  if (bestYield !== null && chosenYield + 1e-9 < bestYield) return true;
  return chosenYield < s.csoMinYieldPct;
}

export const SO_PATTERN = /^SO-[A-Z0-9][A-Z0-9-]{3,29}$/;
export const TRANSFER_PATTERN = /^AT-[A-Z0-9][A-Z0-9-]{2,29}$/;

export function cleanText(v: unknown, max = 500): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

type Num = number | string | null | undefined;
const pos = (v: Num) => { const n = v === null || v === undefined || v === "" ? NaN : Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
/** Sale benchmark: the higher of MPP and MRP. */
export function saleBenchmark(c: { mpp?: Num; mrp?: Num }): number | null {
  const v = [pos(c.mpp), pos(c.mrp)].filter((x): x is number => x !== null);
  return v.length ? Math.max(...v) : null;
}
/** Scrap benchmark: Max scrap value (older data: scrap value in ₹ lakh). */
export function scrapBenchmark(c: { maxScrap?: Num; scrapValueLakh?: Num }): number | null {
  return pos(c.maxScrap) ?? (pos(c.scrapValueLakh) !== null ? pos(c.scrapValueLakh)! * 100000 : null);
}
export function benchmarkFor(c: { mpp?: Num; mrp?: Num; maxScrap?: Num; scrapValueLakh?: Num }, kind: string): number | null {
  return kind === "SCRAP" ? scrapBenchmark(c) : saleBenchmark(c);
}
export const BENCHMARK_LABEL = (kind: string) => (kind === "SCRAP" ? "Max scrap value" : "higher of MPP and MRP");
