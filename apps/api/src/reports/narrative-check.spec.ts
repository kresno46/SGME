import type { ReportMetrics, ReportOutreach, ReportTotals } from '@smge/types';
import { buildCatalog, numbersIn, scanner } from './narrative-check';

const totals: ReportTotals = {
  activeChats: 42,
  newChats: 11,
  inbound: 180,
  outbound: 165,
  unanswered: 3,
  medianReplyMinutes: 95,
};
const reach = (contacted: number, replied: number, notReplied: number): ReportOutreach => ({
  contacted,
  replied,
  waiting: 0,
  notReplied,
  lateReplies: 0,
  medianReplyMinutes: 40,
  interested: 0,
  analyzedReplies: 0,
  noFollowUp: 0,
  followedOnce: 0,
  followedMore: 0,
  checked: 0,
  notOnWhatsapp: 0,
  skipped: 0,
  failed: 0,
});

const { catalog } = buildCatalog({
  metrics: {
    current: totals,
    previous: { ...totals, activeChats: 30 },
    optOuts: { current: 2, previous: 1 },
    broadcast: { sent: 40, failed: 1 },
    staff: [
      { userId: 'a', name: 'Rina', ...totals },
      { userId: 'b', name: 'Doni', ...totals },
    ],
    outreach: {
      current: reach(165, 30, 80),
      previous: reach(100, 20, 80),
      staff: [
        { userId: 'a', name: 'Rina', ...reach(120, 25, 60) },
        { userId: 'b', name: 'Doni', ...reach(45, 5, 20) },
      ],
    },
    unanswered: [],
    claims: [],
    hot: [],
    stages: [],
    objections: [],
    ai: { analyzed: 10, pending: 0, note: null },
  } as unknown as ReportMetrics,
  staffCode: new Map([
    ['Rina', 'Staf A'],
    ['Doni', 'Staf B'],
  ]),
  baseline: null,
  insights: [],
  customers: [['K1.menunggu', 'menunggu balasan staf 30 jam']],
});
const scan = scanner(catalog, 'K1 (Staf A): Biaya daftarnya 500 ribu ya?');

describe('angka di teks AI', () => {
  it('katalog membedakan periode, staf, dan dua waktu balas yang berbeda', () => {
    expect(catalog.get('tim.chat_aktif')?.text).toBe('42 chat aktif (tim)');
    expect(catalog.get('lalu.chat_aktif')?.text).toBe('30 chat aktif (tim, periode sebelumnya)');
    expect(catalog.get('perubahan.chat_aktif')?.text).toBe(
      'chat aktif naik 12 (40%) dari periode sebelumnya',
    );
    expect(catalog.get('B.dihubungi')).toEqual({ text: '45 nomor dihubungi', staff: 'Staf B' });
    expect(catalog.get('tim.waktu_balas_staf')?.text).toContain(
      'staf biasanya membalas dalam 1 jam 35 menit',
    );
    expect(catalog.get('tim.waktu_balas_pelanggan')?.text).toContain(
      'pelanggan biasanya membalas dalam 40 menit',
    );
  });

  it('mengisi ID dengan angka beserta labelnya', () => {
    expect(scan('Ada [[tim.belum_dibalas]]. K1 [[K1.menunggu]].')).toEqual({
      text: 'Ada 3 chat menunggu balasan staf lebih dari 24 jam (tim). K1 menunggu balasan staf 30 jam.',
      wrong: [],
      removed: 0,
    });
    expect(scan('[[perubahan.chat_aktif]].').text).toBe(
      'Chat aktif naik 12 (40%) dari periode sebelumnya.',
    );
  });

  it('angka yang diketik ditolak, walaupun angkanya ada di data', () => {
    expect(scan('Ada 42 chat menunggu.').wrong).toEqual([
      'angka 42 ditulis langsung, pakai ID dari daftar',
    ]);
    expect(scan('Tingkat balas 27 persen.').removed).toBe(1);
  });

  it('batas definisi, kode pelanggan, dan saran boleh memuat angka', () => {
    expect(scan('K12 belum dibalas lebih dari 24 jam.').removed).toBe(0);
    expect(scan('Balas dalam 15 menit.', { suggestion: true }).removed).toBe(0);
  });

  it('angka dari ucapan pelanggan hanya boleh dikutip di suara pelanggan', () => {
    expect(scan('Pelanggan bertanya apakah biayanya 500 ribu.', { quotes: true }).removed).toBe(0);
    expect(scan('Pelanggan bertanya apakah biayanya 500 ribu.').removed).toBe(1);
  });

  it('ID milik staf hanya sah di kalimat tentang staf itu', () => {
    expect(scan('Staf A punya [[A.dihubungi]].').removed).toBe(0);
    expect(scan('Staf A punya [[B.dihubungi]].').wrong).toEqual([
      '[[B.dihubungi]] milik Staf B, dipakai di kalimat yang bukan tentangnya',
    ]);
    expect(scan('Tim punya [[A.dihubungi]].').removed).toBe(1);
    expect(scan('Punya [[A.dihubungi]].', { staff: 'Staf A' }).removed).toBe(0);
    expect(scan('Punya [[B.dihubungi]].', { staff: 'Staf A' }).removed).toBe(1);
    expect(scan('Staf A punya [[A.dihubungi]], Staf B [[B.dihubungi]].').removed).toBe(0);
  });

  it('ID karangan atau rusak membuang kalimatnya saja', () => {
    expect(scan('Ada [[tim.untung]]. Tim perlu bergerak.')).toEqual({
      text: 'Tim perlu bergerak.',
      wrong: ['[[tim.untung]] tidak ada di daftar'],
      removed: 1,
    });
    expect(scan('Ada [[tim.chat_aktif].').removed).toBe(1);
  });

  it('membaca format angka Indonesia', () => {
    expect(numbersIn('1.250 pesan, naik 27,5% (30 persen) sejak 09.00')).toEqual([
      '1250',
      '27.5%',
      '30%',
      '9',
    ]);
  });
});
