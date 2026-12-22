CREATE TABLE "bids" (
	"id" serial PRIMARY KEY NOT NULL,
	"crane_id" integer NOT NULL,
	"bu" text NOT NULL,
	"interested" boolean NOT NULL,
	"currency" text,
	"rate" numeric,
	"rate_inr" numeric,
	"months" integer,
	"start_date" date,
	"customer" text,
	"country" text,
	"yield_pct" numeric,
	"note" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"crane_id" integer NOT NULL,
	"customer" text NOT NULL,
	"rate" numeric NOT NULL,
	"months" integer NOT NULL,
	"expected_so_date" date NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"conflict" text,
	"from_stage" text NOT NULL,
	"from_approver_role" text,
	"from_approval_kind" text,
	"decision_comment" text,
	"decided_by" text,
	"due_date" date,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cranes" (
	"id" serial PRIMARY KEY NOT NULL,
	"cycle_id" integer NOT NULL,
	"equipment_id" text NOT NULL,
	"make" text NOT NULL,
	"model" text NOT NULL,
	"crane_type" text NOT NULL,
	"capacity_t" numeric NOT NULL,
	"configuration" text,
	"serial_no" text,
	"registration_no" text,
	"scrap_value_lakh" numeric,
	"yom" integer NOT NULL,
	"yield_pct" numeric NOT NULL,
	"util_pct" numeric NOT NULL,
	"sap_status" text DEFAULT 'Idle' NOT NULL,
	"so_number" text,
	"so_start" date,
	"so_end" date,
	"mpp" numeric,
	"rg" boolean NOT NULL,
	"old_fleet" boolean NOT NULL,
	"stage" text NOT NULL,
	"outcome" text,
	"proposed_route" text,
	"route" text,
	"route_reason" text,
	"sale_mode" text DEFAULT 'SALE' NOT NULL,
	"scrap_reason" text,
	"approver_role" text,
	"approval_kind" text,
	"stage_since" timestamp with time zone DEFAULT now() NOT NULL,
	"sales_marketable" boolean,
	"sales_months" integer,
	"sales_note" text,
	"sales_by" text,
	"sales_at" timestamp with time zone,
	"maint_deployable" boolean,
	"maint_reason" text,
	"hours" numeric,
	"km" numeric,
	"reading_date" date,
	"location" text,
	"state" text,
	"location_type" text,
	"working_status" text,
	"maint_by" text,
	"maint_at" timestamp with time zone,
	"offer_bus" text,
	"offer_ends" date,
	"award_bid_id" integer,
	"award_reason" text,
	"cso_comment" text,
	"transfer_no" text,
	"noc_status" text,
	"noc_comment" text,
	"approval_quote_id" integer,
	"so_no" text,
	"rental_so_no" text,
	"rental_start" date,
	"rental_end" date,
	"claim_id" integer,
	"locked_at" timestamp with time zone,
	"version" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cycles" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" serial PRIMARY KEY NOT NULL,
	"crane_id" integer,
	"cycle_id" integer,
	"actor_id" integer,
	"actor_name" text NOT NULL,
	"role" text NOT NULL,
	"action" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" serial PRIMARY KEY NOT NULL,
	"crane_id" integer,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"stored_as" text NOT NULL,
	"uploaded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"token" text PRIMARY KEY NOT NULL,
	"cycle_id" integer NOT NULL,
	"file_name" text NOT NULL,
	"payload" text NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" serial PRIMARY KEY NOT NULL,
	"crane_id" integer NOT NULL,
	"kind" text NOT NULL,
	"buyer" text NOT NULL,
	"market" text NOT NULL,
	"value" numeric NOT NULL,
	"quote_date" date NOT NULL,
	"file_id" integer,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"waiver" text,
	"reject_reason" text,
	"rejected_by" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" integer NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "user_roles_user_id_role_pk" PRIMARY KEY("user_id","role")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"bu_code" text,
	"designation" text,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bids" ADD CONSTRAINT "bids_crane_id_cranes_id_fk" FOREIGN KEY ("crane_id") REFERENCES "public"."cranes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_crane_id_cranes_id_fk" FOREIGN KEY ("crane_id") REFERENCES "public"."cranes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cranes" ADD CONSTRAINT "cranes_cycle_id_cycles_id_fk" FOREIGN KEY ("cycle_id") REFERENCES "public"."cycles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_crane_id_cranes_id_fk" FOREIGN KEY ("crane_id") REFERENCES "public"."cranes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_crane_id_cranes_id_fk" FOREIGN KEY ("crane_id") REFERENCES "public"."cranes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cranes_cycle_equipment_uq" ON "cranes" USING btree ("cycle_id","equipment_id");--> statement-breakpoint
CREATE INDEX "cranes_equipment_idx" ON "cranes" USING btree ("equipment_id");--> statement-breakpoint
CREATE INDEX "cranes_stage_idx" ON "cranes" USING btree ("stage");--> statement-breakpoint
CREATE UNIQUE INDEX "cycles_code_uq" ON "cycles" USING btree ("code");--> statement-breakpoint
CREATE INDEX "events_crane_idx" ON "events" USING btree ("crane_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "users" USING btree ("email");