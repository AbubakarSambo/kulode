-- CreateTable
CREATE TABLE "moniepoint_statement_uploads" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "account_number" TEXT NOT NULL,
    "account_name" TEXT,
    "from_at" TIMESTAMP(3) NOT NULL,
    "to_at" TIMESTAMP(3) NOT NULL,
    "line_count" INTEGER NOT NULL,
    "new_line_count" INTEGER NOT NULL,
    "uploaded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moniepoint_statement_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moniepoint_statement_lines" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "upload_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "type" TEXT NOT NULL,
    "terminal_id" TEXT,
    "rrn" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "credit" DECIMAL(14,2) NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL,
    "balance_before" DECIMAL(14,2) NOT NULL,
    "balance_after" DECIMAL(14,2) NOT NULL,
    "charge" DECIMAL(14,2) NOT NULL,
    "narration" TEXT,
    "counterparty" TEXT,
    "institution" TEXT,
    "matched_payment_id" TEXT,
    "note" TEXT,
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "moniepoint_statement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "moniepoint_terminals" (
    "organization_id" TEXT NOT NULL,
    "terminal_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "moniepoint_terminals_pkey" PRIMARY KEY ("organization_id","terminal_id")
);

-- CreateIndex
CREATE INDEX "moniepoint_statement_uploads_organization_id_idx" ON "moniepoint_statement_uploads"("organization_id");

-- CreateIndex
CREATE INDEX "moniepoint_statement_lines_organization_id_at_idx" ON "moniepoint_statement_lines"("organization_id", "at");

-- CreateIndex
CREATE INDEX "moniepoint_statement_lines_upload_id_idx" ON "moniepoint_statement_lines"("upload_id");

-- CreateIndex
CREATE UNIQUE INDEX "moniepoint_statement_lines_organization_id_reference_key" ON "moniepoint_statement_lines"("organization_id", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "moniepoint_statement_lines_organization_id_matched_payment__key" ON "moniepoint_statement_lines"("organization_id", "matched_payment_id");

-- AddForeignKey
ALTER TABLE "moniepoint_statement_uploads" ADD CONSTRAINT "moniepoint_statement_uploads_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moniepoint_statement_lines" ADD CONSTRAINT "moniepoint_statement_lines_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moniepoint_statement_lines" ADD CONSTRAINT "moniepoint_statement_lines_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "moniepoint_statement_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "moniepoint_terminals" ADD CONSTRAINT "moniepoint_terminals_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

