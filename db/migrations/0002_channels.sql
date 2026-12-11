ALTER TABLE `chats`
  MODIFY COLUMN `type` ENUM('direct', 'group', 'channel') NOT NULL,
  ADD COLUMN `username` VARCHAR(32) NULL,
  ADD COLUMN `description` VARCHAR(280) NOT NULL DEFAULT '',
  ADD COLUMN `isPublic` BOOLEAN NOT NULL DEFAULT TRUE;

CREATE UNIQUE INDEX `chats_username_unique` ON `chats` (`username`);
