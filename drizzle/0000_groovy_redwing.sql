CREATE TABLE `bus_positions` (
	`snapshot_id` integer NOT NULL,
	`source` integer NOT NULL,
	`bus_id` text NOT NULL,
	`lat` real NOT NULL,
	`lon` real NOT NULL,
	`passenger_count` real NOT NULL,
	`capacity` integer NOT NULL,
	`last_updated` integer NOT NULL,
	`heading_deg` real NOT NULL,
	`speed_mph` real,
	`route_id` text,
	`path_distance_m` real,
	PRIMARY KEY(`snapshot_id`, `source`, `bus_id`),
	FOREIGN KEY (`snapshot_id`) REFERENCES `snapshots`(`id`) ON UPDATE no action ON DELETE cascade
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE `snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`timestamp` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `snapshots_timestamp_idx` ON `snapshots` (`timestamp`);