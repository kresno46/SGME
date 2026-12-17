-- Nada pelanggan dan pertanyaan yang belum terjawab, dibaca AI dari chat untuk laporan yang lebih lengkap.
ALTER TABLE "whatsapp_chat_insights"
  ADD COLUMN "sentiment" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "open_question" TEXT NOT NULL DEFAULT '';
