-- CreateTable
CREATE TABLE "whatsapp_number_checks" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "registered" BOOLEAN NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_number_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_number_checks_owner_id_phone_key" ON "whatsapp_number_checks"("owner_id", "phone");

-- CreateIndex
CREATE INDEX "whatsapp_number_checks_checked_at_idx" ON "whatsapp_number_checks"("checked_at");

-- AddForeignKey
ALTER TABLE "whatsapp_number_checks" ADD CONSTRAINT "whatsapp_number_checks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Nomor yang pernah gagal dikirim karena tidak terdaftar menjadi catatan awal.
INSERT INTO "whatsapp_number_checks" ("id", "owner_id", "phone", "registered", "checked_at")
SELECT DISTINCT ON (b."owner_id", r."phone") gen_random_uuid(), b."owner_id", r."phone", false, COALESCE(r."sent_at", r."created_at")
FROM "whatsapp_broadcast_recipients" r
JOIN "whatsapp_broadcasts" b ON b."id" = r."broadcast_id"
WHERE r."reason" = 'not_registered'
ORDER BY b."owner_id", r."phone", r."created_at" DESC;
