// Upload checks happen on the server: extension AND file signature (magic bytes) must match.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { RuleError } from "./actor";

export const MAX_BYTES = 20 * 1024 * 1024;

const TYPES = {
  pdf: { mime: "application/pdf", sig: (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  png: { mime: "image/png", sig: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: "image/jpeg", sig: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  jpeg: { mime: "image/jpeg", sig: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", sig: (b: Buffer) => b[0] === 0x50 && b[1] === 0x4b },
} as const;
type Ext = keyof typeof TYPES;

export const ALLOWED: Record<string, Ext[]> = {
  LOAD_CHART: ["pdf", "png", "jpg", "jpeg"],
  CATALOGUE: ["pdf", "png", "jpg", "jpeg"],
  RC: ["pdf", "png", "jpg", "jpeg"],
  NOC: ["pdf", "png", "jpg", "jpeg"],
  QUOTE: ["pdf", "png", "jpg", "jpeg"],
  FLEET: ["xlsx"],
};

export function checkFile(kind: keyof typeof ALLOWED, name: string, bytes: Buffer): { ext: Ext; mime: string } {
  if (bytes.length === 0) throw new RuleError(`${name} is empty.`);
  if (bytes.length > MAX_BYTES) throw new RuleError(`${name} is larger than 20 MB.`);
  const ext = path.extname(name).slice(1).toLowerCase() as Ext;
  const allowed = ALLOWED[kind];
  if (!allowed.includes(ext)) throw new RuleError(`${name}: only ${allowed.map((e) => e.toUpperCase()).join(", ")} files are accepted.`);
  if (!TYPES[ext].sig(bytes)) throw new RuleError(`${name} is not a real ${ext.toUpperCase()} file.`);
  return { ext, mime: TYPES[ext].mime };
}

export function uploadDir() {
  const dir = path.resolve(process.cwd(), process.env.UPLOAD_DIR || "./data/uploads");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function storeBytes(ext: string, bytes: Buffer): string {
  const name = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(uploadDir(), name), bytes);
  return name;
}

export function readStored(storedAs: string): Buffer {
  const safe = path.basename(storedAs);
  return fs.readFileSync(path.join(uploadDir(), safe));
}

export function safeDownloadName(name: string): string {
  return name.replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 120) || "file";
}
