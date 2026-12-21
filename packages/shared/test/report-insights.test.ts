import { describe, expect, it } from 'vitest';
import {
  baselineOf,
  buildInsights,
  delta,
  peakWindow,
  replyRate,
  type ReachLike,
} from '../src/report-insights';

const reach = (o: Partial<ReachLike> = {}): ReachLike => ({
  contacted: 100,
  replied: 30,
  waiting: 0,
  notReplied: 70,
  noFollowUp: 10,
  checked: 0,
  notOnWhatsapp: 0,
  ...o,
});
const week = (periodStart: string, replied: number, notReplied: number, median: number | null) => ({
  periodStart,
  medianReplyMinutes: median,
  outreach: { replied, notReplied },
});
const base = {
  totals: { unanswered: 0, medianReplyMinutes: 10 },
  previousTotals: { medianReplyMinutes: 10 },
  baseline: null,
  claims: 0,
};

describe('replyRate dan delta', () => {
  it('yang masih menunggu tidak ikut dihitung', () => {
    expect(replyRate({ replied: 3, notReplied: 7 })).toEqual({ closed: 10, value: 0.3 });
    expect(replyRate({ replied: 0, notReplied: 0 })).toEqual({ closed: 0, value: null });
  });
  it('selisih kecil dianggap sama dan nada mengikuti arah yang baik', () => {
    expect(delta(27, 26, 'up', 2)).toMatchObject({ dir: 'flat', tone: 'neutral' });
    expect(delta(27, 20, 'up', 2)).toMatchObject({ dir: 'up', tone: 'good' });
    expect(delta(30, 20, 'down', 2)).toMatchObject({ dir: 'up', tone: 'bad' });
    expect(delta(null, 20, 'up', 2)).toBeNull();
  });
});

describe('baselineOf', () => {
  const pts = [
    week('2026-10-05', 5, 45, 60),
    week('2026-10-12', 10, 40, 40),
    week('2026-10-19', 15, 35, null),
    week('2026-10-26', 20, 30, 20),
    week('2026-11-02', 25, 25, 10),
  ];
  it('memakai sampai 4 minggu terakhir sebelum periode, tanpa minggu yang sama', () => {
    const b = baselineOf(pts, '2026-11-09')!;
    expect(b.weeks).toBe(4);
    // minggu 12 Okt sampai 2 Nov: (10+15+20+25) / 200 = 35%
    expect(b.replyRate).toBeCloseTo(0.35);
    expect(b.medianReplyMinutes).toBe(23); // rata-rata 40, 20, 10 (yang kosong dilewati)
    expect(baselineOf(pts, '2026-11-02')!.weeks).toBe(4);
    expect(baselineOf(pts, '2026-10-12')).toBeNull(); // baru 1 minggu
  });
  it('laporan tanpa jangkauan nomor tidak dihitung', () => {
    expect(baselineOf([{ ...pts[0]!, outreach: null }, pts[1]!], '2026-12-01')).toBeNull();
  });
  it('tingkat balas kosong bila nomor yang sudah dinilai kurang dari 10', () => {
    const b = baselineOf([week('2026-10-05', 1, 2, 5), week('2026-10-12', 1, 2, 5)], '2026-11-01')!;
    expect(b.replyRate).toBeNull();
  });
});

describe('buildInsights', () => {
  const outreach = (current: Partial<ReachLike>, previous: Partial<ReachLike> = {}) => ({
    current: reach(current),
    previous: reach(previous),
    staff: [] as Array<ReachLike & { name: string }>,
  });

  it('tanpa nomor yang dihubungi hanya satu kalimat', () => {
    const r = buildInsights({ ...base, outreach: outreach({ contacted: 0 }) });
    expect(r).toEqual([
      { tone: 'info', text: 'Belum ada nomor yang dihubungi staf pada periode ini.' },
    ]);
  });
  it('sampel kecil tidak dinilai', () => {
    const r = buildInsights({ ...base, outreach: outreach({ replied: 2, notReplied: 3 }) });
    expect(r[0]!.text).toContain('belum bisa dinilai');
  });
  it('naik dari rata-rata 4 minggu dan turun dari periode sebelumnya', () => {
    const up = buildInsights({
      ...base,
      baseline: { weeks: 4, replyRate: 0.2, medianReplyMinutes: 10 },
      outreach: outreach({ replied: 30, notReplied: 70 }),
    });
    expect(up[0]).toEqual({
      tone: 'good',
      text: 'Tingkat balas 30%, naik 10 poin dari rata-rata 4 minggu (20%).',
    });
    const down = buildInsights({
      ...base,
      outreach: outreach({ replied: 10, notReplied: 90 }, { replied: 30, notReplied: 70 }),
    });
    expect(down[0]!.tone).toBe('warn');
    expect(down[0]!.text).toContain('turun 20 poin dari periode sebelumnya (30%)');
  });
  it('menandai yang belum dihubungi lagi, tanpa WhatsApp, menunggu, klaim, dan staf jauh di bawah tim', () => {
    const r = buildInsights({
      ...base,
      claims: 2,
      totals: { unanswered: 3, medianReplyMinutes: 30 },
      baseline: { weeks: 4, replyRate: 0.3, medianReplyMinutes: 10 },
      outreach: {
        ...outreach({ noFollowUp: 50, checked: 50, notOnWhatsapp: 15, waiting: 4 }),
        staff: [
          { ...reach({ replied: 4, notReplied: 36 }), name: 'Rina' },
          { ...reach({ replied: 1, notReplied: 3 }), name: 'Baru' },
        ],
      },
    });
    const text = r.map((x) => x.text).join('\n');
    expect(text).toContain(
      '50 dari 70 nomor yang tidak membalas belum pernah dihubungi lagi (71%)',
    );
    expect(text).toContain('15 dari 50 nomor yang dicek tidak punya WhatsApp (30%)');
    expect(text).toContain('4 nomor masih menunggu');
    expect(text).toContain('3 chat menunggu balasan');
    expect(text).toContain('2 pesan staf berisi klaim terlarang');
    expect(text).toContain('Rina: tingkat balas 10% dari 40 nomor');
    expect(text).not.toContain('Baru:'); // sampel kecil tidak dinilai
    expect(text).toContain('Staf biasanya membalas dalam 30 menit, lebih lambat');
    // Yang perlu perhatian di depan, catatan di belakang.
    expect(r.at(-1)!.tone).toBe('info');
    expect(r).toHaveLength(8);
  });
});

describe('peakWindow dan kalimat jam sibuk', () => {
  const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] ?? 0);
  it('mencari 3 jam berurutan terbanyak dan menahan sampel kecil', () => {
    const w = peakWindow(hours({ 19: 10, 20: 15, 21: 5, 9: 10 }))!;
    expect(w).toMatchObject({ from: 19, to: 22 });
    expect(w.share).toBeCloseTo(0.75);
    expect(peakWindow(hours({ 19: 5 }))).toBeNull();
  });
  it('menjadi satu kalimat info di kesimpulan', () => {
    const r = buildInsights({
      outreach: null,
      totals: { unanswered: 0, medianReplyMinutes: null },
      previousTotals: { medianReplyMinutes: null },
      baseline: null,
      claims: 0,
      hours: { inbound: hours({ 19: 10, 20: 15, 21: 5 }), outbound: hours({ 9: 30, 10: 30 }) },
    });
    expect(r.at(-1)).toEqual({
      tone: 'info',
      text: 'Pelanggan paling sering mengirim pesan jam 19.00–22.00 WIB (100% dari pesan masuk). Staf paling banyak mengirim jam 08.00–11.00.',
    });
  });
});
