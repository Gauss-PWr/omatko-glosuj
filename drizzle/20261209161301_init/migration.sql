CREATE TABLE "app_events" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "app_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer,
	"event" text NOT NULL,
	"timestamp" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"voting_ends_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "picks" (
	"user_id" integer,
	"slot_id" integer,
	"presentation_id" integer NOT NULL,
	CONSTRAINT "picks_pkey" PRIMARY KEY("user_id","slot_id")
);
--> statement-breakpoint
CREATE TABLE "presentations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "presentations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"type" text NOT NULL,
	"slot_id" integer,
	"track" text,
	"title" text NOT NULL,
	"author" text NOT NULL,
	"abstract" text
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" bytea PRIMARY KEY,
	"user_id" integer NOT NULL,
	"role" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "slots" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "slots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"timestamp_start" timestamp with time zone NOT NULL,
	"timestamp_end" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "users_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"access_code_hash" bytea NOT NULL,
	"role" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vote_events" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "vote_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" integer NOT NULL,
	"kind" text NOT NULL,
	"presentation_id" integer NOT NULL,
	"slot_id" integer,
	"category" text,
	"score" integer,
	"prev_score" integer,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "votes" (
	"user_id" integer,
	"presentation_id" integer,
	"category" text,
	"score" integer NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "votes_pkey" PRIMARY KEY("user_id","presentation_id","category")
);
--> statement-breakpoint
CREATE INDEX "vote_events_at" ON "vote_events" ("at");--> statement-breakpoint
CREATE INDEX "vote_events_presentation_at" ON "vote_events" ("presentation_id","at");--> statement-breakpoint
ALTER TABLE "app_events" ADD CONSTRAINT "app_events_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "picks" ADD CONSTRAINT "picks_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "picks" ADD CONSTRAINT "picks_slot_id_slots_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "slots"("id");--> statement-breakpoint
ALTER TABLE "picks" ADD CONSTRAINT "picks_presentation_id_presentations_id_fkey" FOREIGN KEY ("presentation_id") REFERENCES "presentations"("id");--> statement-breakpoint
ALTER TABLE "presentations" ADD CONSTRAINT "presentations_slot_id_slots_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "slots"("id");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "vote_events" ADD CONSTRAINT "vote_events_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "vote_events" ADD CONSTRAINT "vote_events_presentation_id_presentations_id_fkey" FOREIGN KEY ("presentation_id") REFERENCES "presentations"("id");--> statement-breakpoint
ALTER TABLE "vote_events" ADD CONSTRAINT "vote_events_slot_id_slots_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "slots"("id");--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_presentation_id_presentations_id_fkey" FOREIGN KEY ("presentation_id") REFERENCES "presentations"("id");