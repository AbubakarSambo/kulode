ALTER TABLE "agent_turns" ADD COLUMN "handover_due_at" TIMESTAMP(3);
CREATE INDEX "agent_turns_handover_due_at_idx" ON "agent_turns"("handover_due_at") WHERE "handover_due_at" IS NOT NULL;
