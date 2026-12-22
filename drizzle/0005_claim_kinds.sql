ALTER TABLE "claims" ADD COLUMN "kind" text DEFAULT 'DOMESTIC' NOT NULL;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "bu" text;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "rate_inr" numeric;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "start_date" date;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "needs_cso" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "cbo_decision" text;--> statement-breakpoint
ALTER TABLE "claims" ADD COLUMN "cso_decision" text;