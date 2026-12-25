CREATE TABLE "study_clock" (
	"learner_id" text PRIMARY KEY NOT NULL,
	"counted_until" timestamp with time zone NOT NULL,
	"message_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "study_time" (
	"learner_id" text NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"minutes" integer NOT NULL,
	CONSTRAINT "study_time_learner_id_day_kind_pk" PRIMARY KEY("learner_id","day","kind")
);
--> statement-breakpoint
ALTER TABLE "study_clock" ADD CONSTRAINT "study_clock_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "study_time" ADD CONSTRAINT "study_time_learner_id_learner_id_fk" FOREIGN KEY ("learner_id") REFERENCES "public"."learner"("id") ON DELETE cascade ON UPDATE no action;