DROP TABLE `notification_icons`;--> statement-breakpoint
CREATE TABLE `notification_icons` (
	`project_id` text,
	`state` text NOT NULL,
	`version` integer NOT NULL,
	`image` blob NOT NULL,
	CONSTRAINT `fk_notification_icons_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_icons_unique` ON `notification_icons` (coalesce("project_id", ''),`state`,`version`);
