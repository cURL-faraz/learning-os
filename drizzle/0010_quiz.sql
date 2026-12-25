CREATE TABLE "quiz" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"learner_id" text NOT NULL,
	"origin" text NOT NULL,
	"day" date NOT NULL,
	"title" text NOT NULL,
	"questions" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"opened_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "question_answer" ADD COLUMN "quiz_id" uuid;--> statement-breakpoint
ALTER TABLE "quiz" ADD CONSTRAINT "quiz_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quiz_exchange_day_idx" ON "quiz" USING btree ("learner_id","day") WHERE "quiz"."origin" = 'exchange';--> statement-breakpoint
ALTER TABLE "question_answer" ADD CONSTRAINT "question_answer_quiz_id_quiz_id_fk" FOREIGN KEY ("quiz_id") REFERENCES "public"."quiz"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "question_answer_quiz_idx" ON "question_answer" USING btree ("quiz_id","question_id");