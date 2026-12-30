-- The message a customer was replying to (WhatsApp's id for it), when they used "reply" or tapped a button.
ALTER TABLE "inbound_whatsapp_messages" ADD COLUMN "reply_to_provider_message_id" TEXT;

-- Finds the last message sent to a number, for replies that don't name one.
CREATE INDEX "whatsapp_messages_to_phone_created_at_idx" ON "whatsapp_messages"("to_phone", "created_at");

-- The replies list is newest first.
CREATE INDEX "inbound_whatsapp_messages_created_at_idx" ON "inbound_whatsapp_messages"("created_at");
