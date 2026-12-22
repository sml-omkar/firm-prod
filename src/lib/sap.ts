// SAP integration points. Everything FIRM needs from SAP goes through this file.
//   Domestic claim-back rental → FIRM fetches the rental SO from SAP.
//   Sale / scrap               → FIRM posts the asset retirement to SAP.
//   BU award                   → FIRM posts the asset transfer to SAP.
//   Fleet upload               → "Available from" comes from the upload template today; later read from SAP
//                                (fetchAvailability below), e.g. the end of the current rental / planned release date.
//
//   SAP_MODE=demo  (default) – simulated answers so the whole flow works before SAP is connected.
//   SAP_MODE=live            – calls SAP. Implement the three functions marked TODO(SAP) below
//                              (e.g. OData services on S/4HANA, or RFC/BAPI through SAP Integration Suite).
//
// FIRM never trusts the returned values blindly: workflow.ts still checks SO format, uniqueness,
// dates and the "not before the current SO ends" rule for transfers.
import { RuleError } from "./actor";

export interface SapCrane { id: number; equipmentId: string; cycleId: number }
export interface RentalSo { soNo: string; start: string; end: string; customer?: string }
export interface Retirement { documentNo: string }
export interface AssetTransfer { transferNo: string }

const mode = () => (process.env.SAP_MODE ?? "demo").toLowerCase();
export const sapMode = () => (mode() === "live" ? "live" : "demo");
const year = () => new Date().getFullYear();
const pad = (n: number) => String(n).padStart(5, "0");
const addMonths = (iso: string, m: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + m); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

/**
 * Domestic claim-back: find the rental sales order Sales created in SAP for this crane and customer.
 * TODO(SAP): query sales orders by equipment number (and customer), document type for rental,
 * created after the claim-back was approved. Return SO number, rental start and end.
 */
export async function fetchRentalSo(c: SapCrane, claim: { customer: string; months: number; expectedSoDate: string }): Promise<RentalSo> {
  if (sapMode() === "live") throw new RuleError("SAP isn't connected yet (TODO in src/lib/sap.ts).");
  return { soNo: `SO-R-${year()}-${pad(c.id)}`, start: claim.expectedSoDate, end: addMonths(claim.expectedSoDate, claim.months), customer: claim.customer };
}

/**
 * Sale or scrap: post the asset retirement for the approved buyer and price.
 * TODO(SAP): post retirement with revenue (e.g. ABAON equivalent / Fixed Asset retirement API) for the
 * equipment's asset number, with the buyer as customer and the approved price as revenue (scrap: retirement by scrapping
 * with the scrap value). value is in ₹; for an international sale, currency and amount hold the buyer's currency and the
 * quoted amount (post revenue in that currency if the SAP set-up needs it). Return the SAP document number.
 */
export async function retireAsset(c: SapCrane, sale: { buyer: string; value: number; currency?: string; amount?: number | null; kind: string; wdv: number | null }): Promise<Retirement> {
  if (sapMode() === "live") throw new RuleError("SAP isn't connected yet (TODO in src/lib/sap.ts).");
  void sale;
  return { documentNo: `AR-${year()}-${pad(c.id)}` };
}

/**
 * BU award: post the inter-company asset transfer to the awarded BU's company code in SAP.
 * TODO(SAP): create the asset transfer (e.g. transaction ABT1N equivalent / Fixed Asset API) from the
 * SML company code to the BU's company code; return the transfer document number.
 */
export async function createAssetTransfer(c: SapCrane, bu: { code: string; name: string }): Promise<AssetTransfer> {
  if (sapMode() === "live") throw new RuleError("SAP isn't connected yet (TODO in src/lib/sap.ts).");
  void bu;
  return { transferNo: `AT-${year()}-${pad(c.id)}` };
}

/**
 * "Available from" for a crane: the date it can be handed over (end of current rental, planned release, repair done).
 * Today this comes from the FP&A upload template ("Available from" column; blank = SO end).
 * TODO(SAP): read it from SAP (equipment / sales order data) during upload or on a nightly job, and update
 * cranes.available_from. Return null to keep the value from the template.
 */
export async function fetchAvailability(c: SapCrane): Promise<string | null> {
  if (sapMode() === "live") throw new RuleError("SAP isn't connected yet (TODO in src/lib/sap.ts).");
  void c;
  return null;
}
