CREATE TABLE "interview" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"learner_id" text NOT NULL,
	"minutes" integer NOT NULL,
	"questions" jsonb NOT NULL,
	"given" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"began_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "question_answer" ADD COLUMN "interview_id" uuid;--> statement-breakpoint
ALTER TABLE "interview" ADD CONSTRAINT "interview_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interview_learner_idx" ON "interview" USING btree ("learner_id","began_at");--> statement-breakpoint
ALTER TABLE "question_answer" ADD CONSTRAINT "question_answer_interview_id_interview_id_fk" FOREIGN KEY ("interview_id") REFERENCES "public"."interview"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "question_answer_interview_idx" ON "question_answer" USING btree ("interview_id","question_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quiz_bank_day_idx" ON "quiz" USING btree ("learner_id","day") WHERE "quiz"."origin" = 'bank';