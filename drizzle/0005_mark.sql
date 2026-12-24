CREATE TABLE "mark" (
	"id" uuid PRIMARY KEY NOT NULL,
	"learner_id" text NOT NULL,
	"lesson_id" text NOT NULL,
	"kind" text NOT NULL,
	"meaning" text,
	"step_title" text NOT NULL,
	"quote" text NOT NULL,
	"before" text NOT NULL,
	"after" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mark" ADD CONSTRAINT "mark_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mark_lesson_idx" ON "mark" USING btree ("learner_id","lesson_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mark_one_stop_idx" ON "mark" USING btree ("learner_id","lesson_id") WHERE "mark"."kind" = 'stop';