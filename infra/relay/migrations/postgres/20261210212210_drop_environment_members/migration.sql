-- A member link would read as an owner link once the role column is gone.
DELETE FROM "relay_environment_links" WHERE "role" <> 'owner';--> statement-breakpoint
DROP TABLE "relay_environment_invites";--> statement-breakpoint
ALTER TABLE "relay_environment_links" DROP COLUMN "role";--> statement-breakpoint
ALTER TABLE "relay_environment_links" DROP COLUMN "member_id";--> statement-breakpoint
ALTER TABLE "relay_environment_links" DROP COLUMN "shared_by_user_id";