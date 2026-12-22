export const ROLES = [
  "FPNA", "SALES", "MAINTENANCE", "STRATEGY", "BU", "MARKETING", "INSURANCE",
  "TREASURY", "CRANE_SALES", "SCM", "SCM_HEAD", "CBO", "CSO", "MD", "CEO", "ADMIN",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  FPNA: "FP&A",
  SALES: "Domestic Sales",
  MAINTENANCE: "Maintenance",
  STRATEGY: "Strategy",
  BU: "International BU",
  MARKETING: "Marketing",
  INSURANCE: "Insurance",
  TREASURY: "Treasury",
  CRANE_SALES: "Crane Sales",
  SCM: "SCM (scrap)",
  SCM_HEAD: "SCM Head",
  CBO: "CBO",
  CSO: "CSO",
  MD: "MD",
  CEO: "CEO",
  ADMIN: "Administrator",
};

export type Bu = { code: string; name: string; currency: string; country: string; active: boolean };
/** BU list. The database (Admin → Business units) is the source; this copy is refreshed by the short-lived
 *  cache in src/lib/bus.ts and invalidated when BUs change. The three below are defaults until first read. */
export const BUS: Bu[] = [
  { code: "BU1", name: "SFRPL", currency: "INR", country: "India", active: true },
  { code: "BU2", name: "Botswana", currency: "BWP", country: "Botswana", active: true },
  { code: "BU3", name: "SMME", currency: "USD", country: "UAE", active: true },
];
export function setBus(list: Bu[]) { BUS.splice(0, BUS.length, ...list); }
export const activeBus = () => BUS.filter((b) => b.active);
export const buName = (code?: string | null) => {
  const b = BUS.find((x) => x.code === code);
  return b ? `${b.code} – ${b.name}` : code ?? "";
};

/** Roles that read every crane (internal users). BUs only see cranes offered or awarded to them. */
export const INTERNAL_ROLES: Role[] = ROLES.filter((r) => r !== "BU");
/** Roles allowed to see MPP and price variance (decision: FP&A + approvers). */
/** CXOs and Strategy see everything. */
export const CXO_STRATEGY: Role[] = ["CEO", "MD", "CBO", "CSO", "STRATEGY"];
export const MPP_ROLES: Role[] = ["FPNA", "SCM_HEAD", ...CXO_STRATEGY];
/** Roles allowed to see buyer names and quoted prices. */
export const QUOTE_ROLES: Role[] = ["CRANE_SALES", "SCM", "FPNA", "SCM_HEAD", ...CXO_STRATEGY];
/** Roles allowed to see every BU bid. */
export const BID_ROLES: Role[] = ["FPNA", ...CXO_STRATEGY];
