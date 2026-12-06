CREATE TABLE IF NOT EXISTS `notes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`x` float NOT NULL,
	`z` float NOT NULL,
	`drawing` text NOT NULL,
	`hidden` tinyint NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `notes_id` PRIMARY KEY(`id`),
	CONSTRAINT `notes_userId_unique` UNIQUE(`userId`)
);
