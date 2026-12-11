CREATE INDEX "app_events_user_timestamp" ON "app_events" ("user_id","timestamp");--> statement-breakpoint
CREATE INDEX "app_events_timestamp" ON "app_events" ("timestamp");