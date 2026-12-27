ALTER TABLE "agent_turns" ADD COLUMN "conversation_id" TEXT;

CREATE INDEX "agent_turns_conversation_id_created_at_idx" ON "agent_turns"("conversation_id", "created_at");
