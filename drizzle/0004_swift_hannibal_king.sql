PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_shared_threads` (
	`uuid` text PRIMARY KEY NOT NULL,
	`thread_id` text NOT NULL,
	`tenant_id` text NOT NULL,
	`creator_discord_user_id` text NOT NULL,
	`expires_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`requireAuthentication` integer NOT NULL,
	`showInternalMessages` integer NOT NULL,
	`showAnonymousSenderName` integer NOT NULL,
	`showSystemMessages` integer NOT NULL,
	`enabled` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_shared_threads`("uuid", "thread_id", "tenant_id", "creator_discord_user_id", "expires_at", "created_at", "requireAuthentication", "showInternalMessages", "showAnonymousSenderName", "showSystemMessages", "enabled") SELECT "uuid", "thread_id", "tenant_id", "creator_discord_user_id", "expires_at", "created_at", "requireAuthentication", "showInternalMessages", "showAnonymousSenderName", "showSystemMessages", "enabled" FROM `shared_threads`;--> statement-breakpoint
DROP TABLE `shared_threads`;--> statement-breakpoint
ALTER TABLE `__new_shared_threads` RENAME TO `shared_threads`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `thread_id_idx` ON `shared_threads` (`thread_id`);