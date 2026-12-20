-- CreateTable
CREATE TABLE "agent_turns" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT,
    "channel" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'real',
    "user_id" TEXT,
    "identity_confidence" TEXT,
    "prompt_version" TEXT,
    "kb_commit" TEXT,
    "model" TEXT,
    "question_redacted" TEXT NOT NULL,
    "answer_redacted" TEXT,
    "final_answer_redacted" TEXT,
    "handoff" BOOLEAN NOT NULL DEFAULT false,
    "handoff_reason" TEXT,
    "verdict" TEXT,
    "latency_ms" INTEGER,
    "tokens_in" INTEGER,
    "tokens_out" INTEGER,
    "cost_usd" DECIMAL(10,6),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_turns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_steps" (
    "id" TEXT NOT NULL,
    "turn_id" TEXT NOT NULL,
    "organization_id" TEXT,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "args_redacted" JSONB,
    "result_summary" JSONB,
    "row_count" INTEGER,
    "error" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL,
    "duration_ms" INTEGER NOT NULL,

    CONSTRAINT "agent_steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_turns_organization_id_created_at_idx" ON "agent_turns"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "agent_steps_organization_id_idx" ON "agent_steps"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_steps_turn_id_seq_key" ON "agent_steps"("turn_id", "seq");

-- AddForeignKey
ALTER TABLE "agent_turns" ADD CONSTRAINT "agent_turns_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_steps" ADD CONSTRAINT "agent_steps_turn_id_fkey" FOREIGN KEY ("turn_id") REFERENCES "agent_turns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

