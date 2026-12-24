CREATE TABLE "parked_question" (
	"id" uuid PRIMARY KEY NOT NULL,
	"learner_id" text NOT NULL,
	"lesson_id" text NOT NULL,
	"ref" text NOT NULL,
	"step_title" text NOT NULL,
	"quote" text NOT NULL,
	"before" text NOT NULL,
	"after" text NOT NULL,
	"question" text NOT NULL,
	"own_answer" text,
	"answer" text,
	"sources" jsonb,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "parked_question" ADD CONSTRAINT "parked_question_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "parked_question_lesson_idx" ON "parked_question" USING btree ("learner_id","lesson_id");--> statement-breakpoint
CREATE UNIQUE INDEX "parked_question_ref_idx" ON "parked_question" USING btree ("ref");