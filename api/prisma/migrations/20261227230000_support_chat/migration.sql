ALTER TABLE "organizations" ADD COLUMN "support_chat_enabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "agent_turns" ADD COLUMN "helped" BOOLEAN;
