-- Bukti dan penilaian staf atas analisis AI, serta jenis pemakaian AI untuk tanya jawab laporan.
ALTER TABLE "whatsapp_chat_insights"
  ADD COLUMN "evidence" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "verdict" TEXT,
  ADD COLUMN "verdict_at" TIMESTAMP(3);

ALTER TYPE "AiInteractionType" ADD VALUE 'REPORT_QA';
