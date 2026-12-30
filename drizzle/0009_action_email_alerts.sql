CREATE TABLE "email_alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"crane_id" integer NOT NULL,
	"role" text NOT NULL,
	"bu_code" text,
	"user_id" integer NOT NULL,
	"action_key" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "email_alerts" ADD CONSTRAINT "email_alerts_crane_id_cranes_id_fk" FOREIGN KEY ("crane_id") REFERENCES "public"."cranes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_alerts" ADD CONSTRAINT "email_alerts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_alerts_uq" ON "email_alerts" USING btree ("crane_id","role","user_id","action_key");