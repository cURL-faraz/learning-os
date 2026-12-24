CREATE TABLE "sync_run" (
	"learner_id" text PRIMARY KEY NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	"holder" uuid,
	"held_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"learner_id" text NOT NULL,
	"kind" text NOT NULL,
	"repository" text NOT NULL,
	"files" jsonb,
	"checked_at" timestamp with time zone,
	"written_at" timestamp with time zone,
	"failure" text,
	"retry_at" timestamp with time zone,
	CONSTRAINT "sync_state_learner_id_kind_repository_pk" PRIMARY KEY("learner_id","kind","repository")
);
--> statement-breakpoint
ALTER TABLE "sync_run" ADD CONSTRAINT "sync_run_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_state" ADD CONSTRAINT "sync_state_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;