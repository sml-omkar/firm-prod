CREATE TABLE "business_units" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"country" text NOT NULL,
	"currency" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "business_units" ("code", "name", "country", "currency") VALUES ('BU1', 'SFRPL', 'India', 'INR'), ('BU2', 'Botswana', 'Botswana', 'BWP'), ('BU3', 'SMME', 'UAE', 'USD') ON CONFLICT ("code") DO NOTHING;
