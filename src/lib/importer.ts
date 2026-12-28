// Fleet workbook: template, parsing and validation.
import ExcelJS from "exceljs";
import { computeFlags, cleanText } from "./rules";
import type { Settings } from "./settings";

export const COLUMNS = [
  { key: "equipmentId", header: "Equipment ID", required: true, help: "Unique asset code, e.g. SML-0101" },
  { key: "make", header: "Make", required: true, help: "Liebherr, Grove, SANY…" },
  { key: "model", header: "Model", required: true, help: "e.g. LTM 1090-4.1" },
  { key: "craneType", header: "Crane type", required: true, help: "Telescopic, Crawler, All Terrain, Rough Terrain" },
  { key: "capacityT", header: "Capacity (T)", required: true, help: "Number above 0" },
  { key: "configuration", header: "Configuration", required: false, help: "e.g. 4-section boom" },
  { key: "serialNo", header: "Serial No.", required: false, help: "Manufacturer serial" },
  { key: "registrationNo", header: "Registration No.", required: false, help: "RTO registration" },
  { key: "yom", header: "YOM", required: true, help: "Year of manufacture, 1950 – this year" },
  { key: "yieldPct", header: "Yield %", required: true, help: "Monthly yield, 0 – 100" },
  { key: "utilPct", header: "Utilisation %", required: true, help: "0 – 100" },
  { key: "capCost", header: "Capitalisation cost (₹)", required: false, help: "Original capitalised cost of the asset" },
  { key: "wdv", header: "WDV (₹)", required: false, help: "Written-down value as on today" },
  { key: "mpp", header: "MPP (₹)", required: false, help: "Minimum price for sale" },
  { key: "mrp", header: "MRP (₹)", required: false, help: "Market reference price. Sale approvals compare against the higher of MPP and MRP" },
  { key: "minScrap", header: "Min scrap value (₹)", required: false, help: "Lowest acceptable scrap value" },
  { key: "maxScrap", header: "Max scrap value (₹)", required: false, help: "Scrap approvals compare against this" },
  { key: "sapStatus", header: "SAP status", required: false, help: "On rent / Idle (Sold cranes are rejected)" },
  { key: "active", header: "Active/Inactive", required: false, help: "Active or Inactive; blank = Active. Inactive cranes are visible only to FP&A and Maintenance until Maintenance review." },
  { key: "soNumber", header: "SO number", required: false, help: "If on rent" },
  { key: "soStart", header: "SO start", required: false, help: "YYYY-MM-DD" },
  { key: "soEnd", header: "SO end", required: false, help: "YYYY-MM-DD" },
  { key: "availableFrom", header: "Available from", required: false, help: "YYYY-MM-DD – date the crane can be handed over. Blank = SO end, or now if idle. Will come from SAP later" },
] as const;
type Key = (typeof COLUMNS)[number]["key"];

const ALIASES: Record<string, Key> = {
  "equipment id": "equipmentId", make: "make", model: "model", "crane type": "craneType",
  "capacity (t)": "capacityT", capacity: "capacityT", configuration: "configuration",
  "serial no.": "serialNo", "serial no": "serialNo", "registration no.": "registrationNo", "registration no": "registrationNo",
  yom: "yom", "yield %": "yieldPct", "utilisation %": "utilPct", "utilization %": "utilPct",
  "active/inactive": "active", active: "active", "crane status": "active",
  "capitalisation cost (₹)": "capCost", "capitalization cost (₹)": "capCost", "capitalisation cost": "capCost", "cap cost": "capCost",
  "wdv (₹)": "wdv", wdv: "wdv", "mrp (₹)": "mrp", mrp: "mrp",
  "min scrap value (₹)": "minScrap", "min scrap value": "minScrap", "max scrap value (₹)": "maxScrap", "max scrap value": "maxScrap",
  "mpp (₹)": "mpp", mpp: "mpp", "sap status": "sapStatus", "so number": "soNumber",
  "so start": "soStart", "so start date": "soStart", "so end": "soEnd", "so end date": "soEnd",
  "available from": "availableFrom", "availability": "availableFrom", "available date": "availableFrom", "availability date": "availableFrom",
};

export interface ParsedRow {
  row: number;
  equipmentId: string;
  errors: string[];
  warnings: string[];
  data: {
    equipmentId: string; make: string; model: string; craneType: string; capacityT: number;
    configuration: string | null; serialNo: string | null; registrationNo: string | null;
    yom: number; yieldPct: number; utilPct: number; mpp: number | null;
    mrp: number | null; wdv: number | null; capCost: number | null; minScrap: number | null; maxScrap: number | null;
    sapStatus: string; active: boolean; soNumber: string | null; soStart: string | null; soEnd: string | null; availableFrom: string | null;
    rg: boolean; oldFleet: boolean; age: number;
  } | null;
}

export async function buildTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Fleet");
  ws.addRow(COLUMNS.map((c) => c.header + (c.required ? " *" : "")));
  ws.addRow(["SML-0101", "Liebherr", "LTM 1090-4.1", "Telescopic", 90, "4-section boom", "LTM1090-99101", "MH-01-AB-1234", 2004, 1.4, 34, 42000000, 3100000, 2500000, 2800000, 1900000, 2430000, "Idle", "Active", "", "", "", ""]);
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
  ws.columns.forEach((col, i) => { col.width = Math.max(14, COLUMNS[i].header.length + 4); });
  COLUMNS.forEach((c, i) => { ws.getCell(1, i + 1).note = c.help; });
  const help = wb.addWorksheet("Help");
  help.addRow(["Column", "Required", "What to enter"]);
  COLUMNS.forEach((c) => help.addRow([c.header, c.required ? "Yes" : "No", c.help]));
  help.addRow([]);
  help.addRow(["Row 2 on the Fleet sheet is an example – replace it with your cranes. Age, Old Fleet and RG/NRG are worked out by FIRM."]);
  help.getColumn(1).width = 24; help.getColumn(3).width = 70;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function cellValue(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("result" in o) return o.result;
    if ("text" in o) return o.text;
    if ("richText" in o) return (o.richText as { text: string }[]).map((t) => t.text).join("");
  }
  return v;
}

function toDate(v: unknown): string | null | "bad" {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return "bad";
}

function num(v: unknown): number | null | "bad" {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).replace(/,/g, "").replace(/\s*(MT|T)$/i, "").trim();
  const n = Number(s);
  return Number.isFinite(n) ? n : "bad";
}

export async function parseWorkbook(bytes: Buffer, s: Settings, year = new Date().getFullYear()): Promise<{ rows: ParsedRow[]; fatal?: string }> {
  const wb = new ExcelJS.Workbook();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(bytes as any);
  } catch {
    return { rows: [], fatal: "This file can't be read as an Excel workbook." };
  }
  const ws = wb.getWorksheet("Fleet") ?? wb.worksheets[0];
  if (!ws) return { rows: [], fatal: "The workbook has no sheets." };
  const header = ws.getRow(1);
  const colIndex: Partial<Record<Key, number>> = {};
  header.eachCell((cell, idx) => {
    const h = String(cellValue(cell.value) ?? "").replace("*", "").trim().toLowerCase();
    const key = ALIASES[h];
    if (key && !colIndex[key]) colIndex[key] = idx;
  });
  const missing = COLUMNS.filter((c) => c.required && !colIndex[c.key]).map((c) => c.header);
  if (missing.length) return { rows: [], fatal: `Missing column(s): ${missing.join(", ")}. Download the template and try again.` };
  if (ws.rowCount > 501) return { rows: [], fatal: "At most 500 cranes per upload." };

  const rows: ParsedRow[] = [];
  const seenIds = new Map<string, number>();
  const seenSerial = new Map<string, string>();
  const seenReg = new Map<string, string>();

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (k: Key) => (colIndex[k] ? cellValue(row.getCell(colIndex[k]!).value) : null);
    const raw = COLUMNS.map((c) => get(c.key));
    if (raw.every((v) => v === null || String(v).trim() === "")) continue;

    const errors: string[] = [];
    const warnings: string[] = [];
    const t = (k: Key) => cleanText(get(k), 120);
    const equipmentId = t("equipmentId").toUpperCase();
    for (const c of COLUMNS) if (c.required && !t(c.key)) errors.push(`${c.header} is required.`);

    const capacity = num(get("capacityT"));
    if (capacity === "bad" || (capacity !== null && capacity <= 0)) errors.push("Capacity (T) must be a number above 0.");
    const yom = num(get("yom"));
    if (yom === "bad" || (yom !== null && (!Number.isInteger(yom) || yom < 1950 || yom > year))) errors.push(`YOM must be a whole year between 1950 and ${year}.`);
    const y = num(get("yieldPct"));
    if (y === "bad" || (y !== null && (y < 0 || y > 100))) errors.push("Yield % must be between 0 and 100.");
    const u = num(get("utilPct"));
    if (u === "bad" || (u !== null && (u < 0 || u > 100))) errors.push("Utilisation % must be between 0 and 100.");
    const money = (k: Key, label: string) => { const v = num(get(k)); if (v === "bad" || (v !== null && v <= 0)) { errors.push(`${label} must be a number above 0.`); return null; } return v; };
    const capCost = money("capCost", "Capitalisation cost"), wdv = money("wdv", "WDV");
    const mpp = money("mpp", "MPP"), mrp = money("mrp", "MRP");
    const minScrap = money("minScrap", "Min scrap value"), maxScrap = money("maxScrap", "Max scrap value");
    if (minScrap !== null && maxScrap !== null && minScrap > maxScrap) errors.push("Min scrap value is above Max scrap value.");
    if (wdv !== null && capCost !== null && wdv > capCost) warnings.push("WDV is above capitalisation cost.");
    if (mpp === null && mrp === null) warnings.push("No MPP or MRP – needed before a sale can be approved.");
    if (maxScrap === null) warnings.push("No Max scrap value – needed before a scrap can be approved.");

    const sap = t("sapStatus") || "Idle";
    if (/^sold$/i.test(sap)) errors.push("SAP status is Sold – a sold crane can't enter an exit cycle.");
    else if (!/^(on rent|idle)$/i.test(sap)) errors.push("SAP status must be On rent or Idle.");
    const activeText = t("active").toLowerCase();
    if (activeText && !["active", "inactive"].includes(activeText)) errors.push("Active/Inactive must be Active or Inactive.");
    const active = activeText !== "inactive";
    const soNumber = t("soNumber") || null;
    const soStart = toDate(get("soStart"));
    const soEnd = toDate(get("soEnd"));
    if (soStart === "bad" || soEnd === "bad") errors.push("SO dates must be YYYY-MM-DD or DD/MM/YYYY.");
    if (soNumber && (!soStart || !soEnd)) errors.push("SO start and SO end are required when an SO number is given.");
    if (soStart && soEnd && soStart !== "bad" && soEnd !== "bad" && soEnd < soStart) errors.push("SO end is before SO start.");
    const availableFrom = toDate(get("availableFrom"));
    if (availableFrom === "bad") errors.push("Available from must be YYYY-MM-DD or DD/MM/YYYY.");
    else if (availableFrom && soEnd && soEnd !== "bad" && availableFrom < soEnd) warnings.push("Available from is before SO end – the crane is still on rent then.");
    if (/^on rent$/i.test(sap) && !soNumber) warnings.push("On rent but no SO number.");

    if (equipmentId) {
      if (seenIds.has(equipmentId)) errors.push(`Equipment ID repeats row ${seenIds.get(equipmentId)}.`);
      else seenIds.set(equipmentId, r);
    }
    const serial = t("serialNo").toUpperCase() || null;
    const reg = t("registrationNo").toUpperCase() || null;
    if (serial) { if (seenSerial.has(serial) && seenSerial.get(serial) !== equipmentId) errors.push(`Serial No. also used by ${seenSerial.get(serial)}.`); else seenSerial.set(serial, equipmentId); }
    if (reg) { if (seenReg.has(reg) && seenReg.get(reg) !== equipmentId) errors.push(`Registration No. also used by ${seenReg.get(reg)}.`); else seenReg.set(reg, equipmentId); }

    let data: ParsedRow["data"] = null;
    if (errors.length === 0) {
      const f = computeFlags(yom as number, y as number, u as number, s, year);
      data = {
        equipmentId, make: t("make"), model: t("model"), craneType: t("craneType"), capacityT: capacity as number,
        configuration: t("configuration") || null, serialNo: serial, registrationNo: reg,
        yom: yom as number, yieldPct: y as number, utilPct: u as number,
        mpp, mrp, wdv, capCost, minScrap, maxScrap,
        sapStatus: /^on rent$/i.test(sap) ? "On rent" : "Idle", active, soNumber,
        soStart: (soStart as string | null) ?? null, soEnd: (soEnd as string | null) ?? null,
        availableFrom: (availableFrom as string | null) ?? (soEnd as string | null) ?? null,
        rg: f.rg, oldFleet: f.oldFleet, age: f.age,
      };
    }
    rows.push({ row: r, equipmentId, errors, warnings, data });
  }
  if (rows.length === 0) return { rows, fatal: "No crane rows found under the header." };
  return { rows };
}

export function describe(c: { make: string; model: string; capacityT: string | number; craneType: string }) {
  return `${c.make} ${c.model} · ${Number(c.capacityT)} T ${c.craneType}`;
}
