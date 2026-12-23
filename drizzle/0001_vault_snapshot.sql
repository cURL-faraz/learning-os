CREATE TABLE "vault_snapshot" (
	"source" text PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"files" text NOT NULL,
	"refreshed_at" timestamp with time zone NOT NULL,
	"attempted_at" timestamp with time zone NOT NULL,
	"failure" text
);
