import {
  pgTable, serial, text, integer, boolean, timestamp, date, numeric, primaryKey, uniqueIndex, index,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  active: boolean("active").notNull().default(true),
  buCode: text("bu_code"), // BU1 / BU2 / BU3 for international BU users
  designation: text("designation"),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  resetTokenHash: text("reset_token_hash"), // SHA-256 of the single-use welcome / password-reset token
  resetExpiresAt: timestamp("reset_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("users_email_uq").on(t.email)]);

export const userRoles = pgTable("user_roles", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.role] })]);

/** One sent action email per crane / role / recipient / pending-action state (dedupe). */
export const emailAlerts = pgTable("email_alerts", {
  id: serial("id").primaryKey(),
  craneId: integer("crane_id").notNull().references(() => cranes.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  buCode: text("bu_code"),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  actionKey: text("action_key").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("email_alerts_uq").on(t.craneId, t.role, t.userId, t.actionKey)]);

/** Single-use, expiring approve / reject links sent inside approval emails. Only SHA-256 hashes are stored. */
export const approvalTokens = pgTable("approval_tokens", {
  id: serial("id").primaryKey(),
  tokenHash: text("token_hash").notNull(),
  craneId: integer("crane_id").notNull().references(() => cranes.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  actionKey: text("action_key").notNull(),
  decision: text("decision").notNull(), // APPROVE | REJECT
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("approval_tokens_hash_uq").on(t.tokenHash)]);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const cycles = pgTable("cycles", {
  id: serial("id").primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: text("status").notNull().default("OPEN"), // OPEN | CLOSED
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
}, (t) => [uniqueIndex("cycles_code_uq").on(t.code)]);

export const cranes = pgTable("cranes", {
  id: serial("id").primaryKey(),
  cycleId: integer("cycle_id").notNull().references(() => cycles.id),
  equipmentId: text("equipment_id").notNull(),
  make: text("make").notNull(),
  model: text("model").notNull(),
  craneType: text("crane_type").notNull(),
  capacityT: numeric("capacity_t").notNull(),
  configuration: text("configuration"),
  serialNo: text("serial_no"),
  registrationNo: text("registration_no"),
  scrapValueLakh: numeric("scrap_value_lakh"),
  yom: integer("yom").notNull(),
  yieldPct: numeric("yield_pct").notNull(),
  utilPct: numeric("util_pct").notNull(),
  sapStatus: text("sap_status").notNull().default("Idle"),
  active: boolean("active").notNull().default(true), // Inactive cranes are visible only to FP&A and Maintenance until Maintenance review
  soNumber: text("so_number"),
  soStart: date("so_start"),
  soEnd: date("so_end"),
  availableFrom: date("available_from"), // from the upload template today; from SAP later
  mpp: numeric("mpp"),
  mrp: numeric("mrp"),
  wdv: numeric("wdv"),
  capCost: numeric("cap_cost"),
  minScrap: numeric("min_scrap"),
  maxScrap: numeric("max_scrap"),
  rg: boolean("rg").notNull(),
  oldFleet: boolean("old_fleet").notNull(),

  stage: text("stage").notNull(),
  outcome: text("outcome"),
  proposedRoute: text("proposed_route"), // BU | SALE | KEEP
  route: text("route"),
  routeReason: text("route_reason"),
  saleMode: text("sale_mode").notNull().default("SALE"), // SALE | SCRAP
  scrapReason: text("scrap_reason"),
  approverRole: text("approver_role"), // who must decide while AWAITING_APPROVAL; "CBO,CSO" = both still to decide
  approvalKind: text("approval_kind"), // AWARD | SALE | CLAIM
  stageSince: timestamp("stage_since", { withTimezone: true }).notNull().defaultNow(),

  salesMarketable: boolean("sales_marketable"),
  salesMonths: integer("sales_months"),
  salesExpectedYieldPct: numeric("sales_expected_yield_pct"),
  salesExpectedUtilPct: numeric("sales_expected_util_pct"),
  salesNote: text("sales_note"),
  salesBy: text("sales_by"),
  salesAt: timestamp("sales_at", { withTimezone: true }),

  maintDeployable: boolean("maint_deployable"),
  maintReason: text("maint_reason"),
  hours: numeric("hours"),
  km: numeric("km"),
  readingDate: date("reading_date"),
  location: text("location"),
  state: text("state"),
  locationType: text("location_type"),
  workingStatus: text("working_status"),
  maintBy: text("maint_by"),
  maintAt: timestamp("maint_at", { withTimezone: true }),

  offerBus: text("offer_bus"), // comma separated BU codes
  offerEnds: date("offer_ends"),
  awardBidId: integer("award_bid_id"),
  awardReason: text("award_reason"),
  csoComment: text("cso_comment"),
  transferNo: text("transfer_no"),
  retirementNo: text("retirement_no"),

  nocStatus: text("noc_status"), // APPROVED | REJECTED
  nocComment: text("noc_comment"),

  approvalQuoteId: integer("approval_quote_id"),
  soNo: text("so_no"),
  rentalSoNo: text("rental_so_no"),
  rentalStart: date("rental_start"),
  rentalEnd: date("rental_end"),
  claimId: integer("claim_id"),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  version: integer("version").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("cranes_cycle_equipment_uq").on(t.cycleId, t.equipmentId),
  index("cranes_equipment_idx").on(t.equipmentId),
  index("cranes_stage_idx").on(t.stage),
]);

export const bids = pgTable("bids", {
  id: serial("id").primaryKey(),
  craneId: integer("crane_id").notNull().references(() => cranes.id),
  bu: text("bu").notNull(),
  interested: boolean("interested").notNull(),
  currency: text("currency"),
  rate: numeric("rate"),
  rateInr: numeric("rate_inr"),
  months: integer("months"),
  startDate: date("start_date"),
  customer: text("customer"),
  country: text("country"),
  yieldPct: numeric("yield_pct"),
  note: text("note"),
  status: text("status").notNull().default("ACTIVE"), // ACTIVE | REJECTED_BY_CSO | CLOSED | AWARDED | REPLACED
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** International business units that can receive BU offers. Managed by the administrator. */
export const businessUnits = pgTable("business_units", {
  code: text("code").primaryKey(), // BU1, BU2 … (never reused)
  name: text("name").notNull(),
  country: text("country").notNull(),
  currency: text("currency").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const quotes = pgTable("quotes", {
  id: serial("id").primaryKey(),
  craneId: integer("crane_id").notNull().references(() => cranes.id),
  kind: text("kind").notNull(), // SALE | SCRAP
  buyer: text("buyer").notNull(),
  market: text("market").notNull(), // Domestic | International
  value: numeric("value").notNull(), // always ₹ (converted at the FX rate on the day the quote is added)
  currency: text("currency").notNull().default("INR"),
  amount: numeric("amount"), // quoted amount in the quote currency
  fxRate: numeric("fx_rate"),
  quoteDate: date("quote_date").notNull(),
  fileId: integer("file_id"),
  status: text("status").notNull().default("OPEN"), // OPEN | SENT | REJECTED | APPROVED | CLOSED
  waiver: text("waiver"),
  rejectReason: text("reject_reason"),
  rejectedBy: text("rejected_by"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const claims = pgTable("claims", {
  id: serial("id").primaryKey(),
  craneId: integer("crane_id").notNull().references(() => cranes.id),
  customer: text("customer").notNull(),
  rate: numeric("rate").notNull(),
  months: integer("months").notNull(),
  expectedSoDate: date("expected_so_date").notNull(),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("PENDING"), // PENDING | APPROVED | REJECTED
  kind: text("kind").notNull().default("DOMESTIC"), // DOMESTIC (Sales → CBO) | INTERNATIONAL (BU / Strategy → CSO)
  bu: text("bu"), // international: the BU taking the crane
  currency: text("currency"), // international: rate currency (domestic is always ₹)
  rateInr: numeric("rate_inr"),
  startDate: date("start_date"), // international: earliest start
  needsCso: boolean("needs_cso").notNull().default(false), // domestic claim competing with a BU bid → CBO and CSO
  cboDecision: text("cbo_decision"), // APPROVED | REJECTED
  csoDecision: text("cso_decision"),
  conflict: text("conflict"), // description of competing BU bid / sale quote
  fromStage: text("from_stage").notNull(),
  fromApproverRole: text("from_approver_role"),
  fromApprovalKind: text("from_approval_kind"),
  decisionComment: text("decision_comment"),
  decidedBy: text("decided_by"),
  dueDate: date("due_date"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const files = pgTable("files", {
  id: serial("id").primaryKey(),
  craneId: integer("crane_id").references(() => cranes.id),
  kind: text("kind").notNull(), // LOAD_CHART | CATALOGUE | RC | NOC | QUOTE
  name: text("name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  storedAs: text("stored_as").notNull(),
  uploadedBy: text("uploaded_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  craneId: integer("crane_id"),
  cycleId: integer("cycle_id"),
  actorId: integer("actor_id"),
  actorName: text("actor_name").notNull(),
  role: text("role").notNull(),
  action: text("action").notNull(),
  detail: text("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("events_crane_idx").on(t.craneId)]);

export const imports = pgTable("imports", {
  token: text("token").primaryKey(),
  cycleId: integer("cycle_id").notNull(),
  fileName: text("file_name").notNull(),
  payload: text("payload").notNull(), // JSON of validated rows + errors
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Bulk action uploads (Excel per action): validated preview, then applied with per-row results. */
export const bulkUploads = pgTable("bulk_uploads", {
  token: text("token").primaryKey(),
  kind: text("kind").notNull(),
  userId: integer("user_id").notNull(),
  role: text("role").notNull(),
  fileName: text("file_name").notNull(),
  payload: text("payload").notNull(),
  result: text("result"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
});
