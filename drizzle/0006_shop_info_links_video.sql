ALTER TABLE `shop_info` ADD `whatsapp_url` text;--> statement-breakpoint
ALTER TABLE `shop_info` ADD `video_mp4_url` text;--> statement-breakpoint
ALTER TABLE `shop_info` ADD `video_webm_url` text;--> statement-breakpoint
ALTER TABLE `shop_info` ADD `video_poster_url` text;--> statement-breakpoint
-- Existing rows (D-037): the real networks. A WhatsApp number typed in the panel becomes its wa.me link, otherwise the
-- shop's real chat link; Facebook replaces only the value seeded before (or none); Instagram fills only a null.
-- The concurrency token moves like a panel save, so a form opened before the migration cannot overwrite these values.
-- Additive only: `whatsapp` stays (obsolete, unused) so v1.0.0 keeps working until the deploy; a migration after the v1.1.0 release drops it (expand/contract).
UPDATE `shop_info` SET
  `whatsapp_url` = CASE
    WHEN trim(coalesce(`whatsapp`, '')) <> '' THEN 'https://wa.me/' || replace(replace(replace(replace(replace(`whatsapp`, ' ', ''), '-', ''), '(', ''), ')', ''), '+', '')
    ELSE 'https://wa.me/593992579079?text=Hola%2C%20Rosinelda'
  END,
  `facebook_url` = CASE
    WHEN `facebook_url` IS NULL OR `facebook_url` = 'https://www.facebook.com/rosineldaec/' THEN 'https://www.facebook.com/rosineldaec'
    ELSE `facebook_url`
  END,
  `instagram_url` = coalesce(`instagram_url`, 'https://www.instagram.com/rosinelda_ec'),
  `updated_at` = MAX(CAST(unixepoch('subsec') * 1000 AS INTEGER), `updated_at` + 1);
