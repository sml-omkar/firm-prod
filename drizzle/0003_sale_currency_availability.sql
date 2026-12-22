ALTER TABLE "cranes" ADD COLUMN "available_from" date;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "currency" text DEFAULT 'INR' NOT NULL;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "amount" numeric;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "fx_rate" numeric;