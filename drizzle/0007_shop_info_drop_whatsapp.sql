-- Contract step of D-037 (D-038): v1.1.0, which never reads or writes the bare WhatsApp number, is in production, so the
-- obsolete column kept by 0006 goes. Only this statement: the chat link lives in `whatsapp_url` since 0006.
ALTER TABLE `shop_info` DROP COLUMN `whatsapp`;
