-- CreateTable
CREATE TABLE "whatsapp_message_media" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "mimetype" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_message_media_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_message_media_message_id_key" ON "whatsapp_message_media"("message_id");

-- AddForeignKey
ALTER TABLE "whatsapp_message_media" ADD CONSTRAINT "whatsapp_message_media_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "whatsapp_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

