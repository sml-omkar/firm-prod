import { getDb, schema } from "@/db";

export const DEFAULT_SETTINGS = {
  oldFleetAgeYears: 15,      // Old Fleet when age >= this
  rgMinUtilPct: 45,          // RG when utilisation >= this AND yield >= rgMinYieldPct
  rgMinYieldPct: 1.5,
  ceoBandPct: 15,            // up to this % below MPP -> CEO, beyond -> MD; at/above MPP -> SCM Head
  csoMinYieldPct: 1.0,       // BU award needs CSO when monthly yield is below this, or it isn't the best bid
  offerWindowDays: 20,
  documentsWindowDays: 5,
  approvalSlaDays: 3,
  rentalSoDays: 15,
  minQuotes: 1,              // fewer quotes than this needs a written waiver
  fx_USD: 92.67, fx_EUR: 100.5, fx_GBP: 117.2, fx_AED: 25.23, fx_BWP: 6.85, fx_ZAR: 5.1, fx_SAR: 24.7, fx_INR: 1,
};
export type Settings = typeof DEFAULT_SETTINGS;
export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "BWP", "ZAR", "SAR"] as const;

export async function getSettings(): Promise<Settings> {
  const db = await getDb();
  const rows = await db.select().from(schema.settings);
  const s: Record<string, number> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in s && !Number.isNaN(Number(r.value))) s[r.key] = Number(r.value);
  return s as Settings;
}

export const SETTING_LABELS: Record<keyof Settings, string> = {
  oldFleetAgeYears: "Old Fleet from age (years)",
  rgMinUtilPct: "RG: minimum utilisation %",
  rgMinYieldPct: "RG: minimum yield %",
  ceoBandPct: "CEO approves up to this % below MPP (beyond → MD)",
  csoMinYieldPct: "BU award needs CSO below this monthly yield %",
  offerWindowDays: "BU offer window (days)",
  documentsWindowDays: "Document preparation window (days)",
  approvalSlaDays: "Approval target (days)",
  rentalSoDays: "Rental SO due after claim-back approval (days)",
  minQuotes: "Minimum sale quotes before sending (else waiver)",
  fx_USD: "FX USD → INR", fx_EUR: "FX EUR → INR", fx_GBP: "FX GBP → INR", fx_AED: "FX AED → INR",
  fx_BWP: "FX BWP → INR", fx_ZAR: "FX ZAR → INR", fx_SAR: "FX SAR → INR", fx_INR: "FX INR → INR",
};
