-- CreateTable
CREATE TABLE "members" (
    "member_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "account" VARCHAR(255) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "members_pkey" PRIMARY KEY ("member_id")
);

-- CreateTable
CREATE TABLE "roles" (
    "role_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(24) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("role_id")
);

-- CreateTable
CREATE TABLE "role_grants" (
    "grant_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "member_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "role_grants_pkey" PRIMARY KEY ("grant_id")
);

-- CreateTable
CREATE TABLE "clubs" (
    "club_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,

    CONSTRAINT "clubs_pkey" PRIMARY KEY ("club_id")
);

-- CreateTable
CREATE TABLE "venues" (
    "venue_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "address" TEXT NOT NULL,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),

    CONSTRAINT "venues_pkey" PRIMARY KEY ("venue_id")
);

-- CreateTable
CREATE TABLE "club_grants" (
    "grant_id" UUID NOT NULL,
    "club_id" UUID NOT NULL,

    CONSTRAINT "club_grants_pkey" PRIMARY KEY ("grant_id","club_id")
);

-- CreateTable
CREATE TABLE "venue_grants" (
    "grant_id" UUID NOT NULL,
    "venue_id" UUID NOT NULL,

    CONSTRAINT "venue_grants_pkey" PRIMARY KEY ("grant_id","venue_id")
);

-- CreateTable
CREATE TABLE "role_applications" (
    "application_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "member_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" VARCHAR(16) NOT NULL,
    "reviewed_at" TIMESTAMPTZ(6),
    "application_type" VARCHAR(24) NOT NULL,
    "reason" TEXT NOT NULL,
    "reviewed_by" UUID,
    "rejection_reason" TEXT,

    CONSTRAINT "role_applications_pkey" PRIMARY KEY ("application_id")
);

-- CreateTable
CREATE TABLE "club_application_details" (
    "application_id" UUID NOT NULL,
    "club_id" UUID,
    "proposed_club_name" VARCHAR(100),
    "contact_phone" VARCHAR(32),
    "description" TEXT,

    CONSTRAINT "club_application_details_pkey" PRIMARY KEY ("application_id")
);

-- CreateTable
CREATE TABLE "venue_application_details" (
    "application_id" UUID NOT NULL,
    "venue_id" UUID,
    "proposed_venue_name" VARCHAR(100),
    "proposed_address" TEXT,
    "contact_phone" VARCHAR(32),

    CONSTRAINT "venue_application_details_pkey" PRIMARY KEY ("application_id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "log_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_id" UUID NOT NULL,
    "application_id" UUID,
    "grant_id" UUID,
    "action" VARCHAR(40) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("log_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "members_account_key" ON "members"("account");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE INDEX "role_grants_member_id_status_idx" ON "role_grants"("member_id", "status");

-- CreateIndex
CREATE INDEX "role_grants_role_id_idx" ON "role_grants"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_grants_active_member_role_uq" ON "role_grants"("member_id", "role_id") WHERE ("status" = 'ACTIVE');

-- CreateIndex
CREATE INDEX "club_grants_club_id_idx" ON "club_grants"("club_id");

-- CreateIndex
CREATE INDEX "venue_grants_venue_id_idx" ON "venue_grants"("venue_id");

-- CreateIndex
CREATE INDEX "role_applications_member_id_status_idx" ON "role_applications"("member_id", "status");

-- CreateIndex
CREATE INDEX "role_applications_status_submitted_at_idx" ON "role_applications"("status", "submitted_at");

-- CreateIndex
CREATE INDEX "role_applications_role_id_idx" ON "role_applications"("role_id");

-- CreateIndex
CREATE INDEX "role_applications_reviewed_by_idx" ON "role_applications"("reviewed_by");

-- CreateIndex
CREATE INDEX "club_application_details_club_id_idx" ON "club_application_details"("club_id");

-- CreateIndex
CREATE INDEX "venue_application_details_venue_id_idx" ON "venue_application_details"("venue_id");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_application_id_idx" ON "audit_logs"("application_id");

-- CreateIndex
CREATE INDEX "audit_logs_grant_id_idx" ON "audit_logs"("grant_id");

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("member_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_grants" ADD CONSTRAINT "role_grants_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("role_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_grants" ADD CONSTRAINT "club_grants_grant_id_fkey" FOREIGN KEY ("grant_id") REFERENCES "role_grants"("grant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_grants" ADD CONSTRAINT "club_grants_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("club_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_grants" ADD CONSTRAINT "venue_grants_grant_id_fkey" FOREIGN KEY ("grant_id") REFERENCES "role_grants"("grant_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_grants" ADD CONSTRAINT "venue_grants_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("venue_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_applications" ADD CONSTRAINT "role_applications_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("member_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_applications" ADD CONSTRAINT "role_applications_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("role_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_applications" ADD CONSTRAINT "role_applications_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "members"("member_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_application_details" ADD CONSTRAINT "club_application_details_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "role_applications"("application_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_application_details" ADD CONSTRAINT "club_application_details_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "clubs"("club_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_application_details" ADD CONSTRAINT "venue_application_details_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "role_applications"("application_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_application_details" ADD CONSTRAINT "venue_application_details_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("venue_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "members"("member_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "role_applications"("application_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_grant_id_fkey" FOREIGN KEY ("grant_id") REFERENCES "role_grants"("grant_id") ON DELETE RESTRICT ON UPDATE CASCADE;
