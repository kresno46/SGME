import { z } from 'zod';

/** Tahap pelanggan yang dibaca AI dari percakapan; staf tidak perlu mengisinya. */
export const CHAT_STAGES = [
  'BARU',
  'BERTANYA',
  'TERTARIK',
  'MEMPERTIMBANGKAN',
  'SIAP_DAFTAR',
  'MENOLAK',
  'BUKAN_PROSPEK',
] as const;
export type ChatStage = (typeof CHAT_STAGES)[number];
export const CHAT_STAGE_LABELS: Record<ChatStage, string> = {
  BARU: 'Baru',
  BERTANYA: 'Bertanya',
  TERTARIK: 'Tertarik',
  MEMPERTIMBANGKAN: 'Mempertimbangkan',
  SIAP_DAFTAR: 'Siap daftar',
  MENOLAK: 'Menolak',
  BUKAN_PROSPEK: 'Bukan prospek',
};

export const CHAT_INTERESTS = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type ChatInterest = (typeof CHAT_INTERESTS)[number];

export const CHAT_OBJECTIONS = [
  'HARGA',
  'KEPERCAYAAN_LEGALITAS',
  'CARA_DAFTAR',
  'FITUR',
  'WAKTU',
  'LAINNYA',
] as const;
export type ChatObjection = (typeof CHAT_OBJECTIONS)[number];
export const CHAT_OBJECTION_LABELS: Record<ChatObjection, string> = {
  HARGA: 'Harga atau modal',
  KEPERCAYAAN_LEGALITAS: 'Kepercayaan dan legalitas',
  CARA_DAFTAR: 'Cara daftar',
  FITUR: 'Fitur',
  WAKTU: 'Belum sempat',
  LAINNYA: 'Lainnya',
};

export const REPORT_MAX_DAYS = 92;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tanggal tidak valid');

/** Rentang tanggal WIB, kedua ujung ikut dihitung. */
export const reportCreateSchema = z
  .object({ from: day, to: day })
  .refine((v) => v.from <= v.to, {
    message: 'Tanggal awal harus sebelum tanggal akhir',
    path: ['to'],
  })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < REPORT_MAX_DAYS, {
    message: `Rentang maksimal ${REPORT_MAX_DAYS} hari`,
    path: ['to'],
  });
export type ReportCreateInput = z.infer<typeof reportCreateSchema>;

export const reportSettingsSchema = z.object({ aiChatAnalysis: z.boolean() });
export type ReportSettingsInput = z.infer<typeof reportSettingsSchema>;

/**
 * Menyensor data pribadi yang berpola sebelum isi chat dikirim ke model: email, nomor telepon atau rekening
 * (8 digit atau lebih, boleh dipisah spasi/strip), dan kode setelah "OTP/PIN/password". Harga bertitik tetap.
 * Nama orang di dalam kalimat tidak bisa dikenali dan tetap terkirim.
 */
export function redactPersonalData(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(
      /\b(otp|pin|password|sandi|kode)(\W{0,5}(?:nya|saya)?\W{0,5})\d{4,8}\b/gi,
      '$1$2[rahasia]',
    )
    .replace(/\+?\d(?:[\s-]?\d){7,}/g, '[nomor]');
}
