-- CreateTable
CREATE TABLE "whatsapp_stage_events" (
    "id" UUID NOT NULL,
    "chat_id" UUID NOT NULL,
    "stage" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_stage_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "whatsapp_stage_events_chat_id_at_idx" ON "whatsapp_stage_events"("chat_id", "at");

-- AddForeignKey
ALTER TABLE "whatsapp_stage_events" ADD CONSTRAINT "whatsapp_stage_events_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "whatsapp_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tahap yang sudah dianalisis sebelumnya menjadi titik awal riwayat.
INSERT INTO "whatsapp_stage_events" ("id", "chat_id", "stage", "at")
SELECT gen_random_uuid(), "chat_id", "stage", "analyzed_through" FROM "whatsapp_chat_insights";
