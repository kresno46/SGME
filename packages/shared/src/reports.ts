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

export const CHAT_SENTIMENTS = ['POSITIF', 'NETRAL', 'NEGATIF'] as const;
export type ChatSentiment = (typeof CHAT_SENTIMENTS)[number];
export const CHAT_SENTIMENT_LABELS: Record<ChatSentiment, string> = {
  POSITIF: 'Positif',
  NETRAL: 'Netral',
  NEGATIF: 'Negatif',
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

/** Penilaian staf atas analisis AI satu chat; null menghapus penilaian. */
export const reportVerdictSchema = z.object({ verdict: z.enum(['RIGHT', 'WRONG']).nullable() });
export type ReportVerdictInput = z.infer<typeof reportVerdictSchema>;

export const REPORT_QUESTION_MAX = 300;
export const reportAskSchema = z.object({
  question: z.string().trim().min(5).max(REPORT_QUESTION_MAX),
});
export type ReportAskInput = z.infer<typeof reportAskSchema>;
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

const staffId = z.string().uuid().optional();

/** Laporan langsung: rentang tanggal, boleh dipersempit ke satu staf. */
export const reportLiveQuerySchema = reportCreateSchema.and(z.object({ staffId }));
export type ReportLiveQuery = z.infer<typeof reportLiveQuerySchema>;

export const LIVE_DRILL_METRICS = [
  'activeChats',
  'newChats',
  'unanswered',
  'contacted',
  'replied',
  'waiting',
  'notReplied',
  'noFollowUp',
  'followedOnce',
  'followedMore',
] as const;
export const liveDrillQuerySchema = reportLiveQuerySchema.and(
  z.object({ metric: z.enum(LIVE_DRILL_METRICS) }),
);
export type LiveDrillQuery = z.infer<typeof liveDrillQuerySchema>;

export const complianceQuerySchema = z
  .object({
    days: z.coerce.number().int().min(1).max(92).default(30),
    /** Bersama `to`: rentang tanggal WIB, menggantikan `days` */
    from: day.optional(),
    to: day.optional(),
    staffId,
  })
  .refine((v) => !v.from === !v.to, { message: 'Isi tanggal awal dan akhir', path: ['to'] })
  .refine(
    (v) =>
      !v.from ||
      !v.to ||
      (v.from <= v.to && (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 < REPORT_MAX_DAYS),
    {
      message: `Rentang tanggal tidak valid atau lebih dari ${REPORT_MAX_DAYS} hari`,
      path: ['to'],
    },
  );

export const COMPLIANCE_DRILL_METRICS = [
  'dncActive',
  'dncAdded',
  'blocked',
  'unverified',
  'noConsent',
] as const;
export const complianceDrillQuerySchema = complianceQuerySchema.and(
  z.object({ metric: z.enum(COMPLIANCE_DRILL_METRICS) }),
);
export type ComplianceDrillQuery = z.infer<typeof complianceDrillQuerySchema>;
export type ComplianceQuery = z.infer<typeof complianceQuerySchema>;
