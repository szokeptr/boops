CREATE TABLE "relay_custom_addresses" (
	"label" varchar(63) PRIMARY KEY,
	"user_id" varchar(191) NOT NULL,
	"environment_id" varchar(191) NOT NULL,
	"dns_record_id" varchar(191),
	"replaced_at" varchar(64),
	"created_at" varchar(64) NOT NULL,
	"updated_at" varchar(64) NOT NULL
);
--> statement-breakpoint
CREATE INDEX "idx_relay_custom_addresses_machine" ON "relay_custom_addresses" ("user_id","environment_id");