CREATE TABLE "skipped_exercise" (
	"learner_id" text NOT NULL,
	"exercise_id" text NOT NULL,
	"lesson_id" text NOT NULL,
	"skipped_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skipped_exercise_learner_id_exercise_id_pk" PRIMARY KEY("learner_id","exercise_id")
);
--> statement-breakpoint
ALTER TABLE "skipped_exercise" ADD CONSTRAINT "skipped_exercise_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;