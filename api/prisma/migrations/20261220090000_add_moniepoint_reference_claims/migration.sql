CREATE TABLE "moniepoint_reference_claims" (
    "organization_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "moniepoint_reference_claims_pkey" PRIMARY KEY ("organization_id","reference")
);
