/**
 * Kesimpulan laporan CRM yang dibuat oleh aturan kode (bukan AI) dan patokan dari laporan mingguan sendiri.
 * Tipe masukan sengaja struktural supaya modul ini tidak bergantung pada @smge/types.
 */

/** Angka persen hanya dinilai bila minimal sebanyak ini nomor yang batas balasnya sudah lewat. */
export const MIN_RATE_SAMPLE = 10;
const BASELINE_WEEKS = 4;
const BASELINE_MIN_WEEKS = 2;

export interface ReachLike {
  contacted: number;
  replied: number;
  waiting: number;
  notReplied: number;
  noFollowUp: number;
  checked: number;
  notOnWhatsapp: number;
}

export interface TrendLike {
  periodStart: string;
  medianReplyMinutes: number | null;
  outreach: { replied: number; notReplied: number } | null;
}

export interface Baseline {
  weeks: number;
  /** 0..1; null bila nomor yang sudah bisa dinilai kurang dari MIN_RATE_SAMPLE */
  replyRate: number | null;
  medianReplyMinutes: number | null;
}

/** Tingkat balas 0..1 dari nomor yang batas 3 harinya sudah lewat; yang masih menunggu tidak ikut. */
export function replyRate(o: { replied: number; notReplied: number }) {
  const closed = o.replied + o.notReplied;
  return { closed, value: closed ? o.replied / closed : null };
}

/** Patokan dari sampai 4 laporan mingguan terakhir yang selesai sebelum periode ini; null bila kurang dari 2 minggu. */
export function baselineOf(points: TrendLike[], before: string): Baseline | null {
  const cutoff = Date.parse(before);
  const used = points
    .filter((p) => p.outreach && Date.parse(p.periodStart) < cutoff)
    .sort((a, b) => Date.parse(a.periodStart) - Date.parse(b.periodStart))
    .slice(-BASELINE_WEEKS);
  if (used.length < BASELINE_MIN_WEEKS) return null;
  const sum = used.reduce(
    (n, p) => ({
      replied: n.replied + p.outreach!.replied,
      notReplied: n.notReplied + p.outreach!.notReplied,
    }),
    { replied: 0, notReplied: 0 },
  );
  const rate = replyRate(sum);
  const medians = used.flatMap((p) =>
    p.medianReplyMinutes === null ? [] : [p.medianReplyMinutes],
  );
  return {
    weeks: used.length,
    replyRate: rate.closed >= MIN_RATE_SAMPLE ? rate.value : null,
    medianReplyMinutes: medians.length
      ? Math.round(medians.reduce((a, b) => a + b, 0) / medians.length)
      : null,
  };
}

export interface Delta {
  /** Selisih mentah (cur - ref) */
  diff: number;
  dir: 'up' | 'down' | 'flat';
  tone: 'good' | 'bad' | 'neutral';
}

/** Arah perubahan; `flat` adalah selisih terbesar yang masih dianggap sama. `better` = arah yang baik. */
export function delta(
  cur: number | null,
  ref: number | null,
  better: 'up' | 'down' | 'none',
  flat: number,
): Delta | null {
  if (cur === null || ref === null) return null;
  const diff = cur - ref;
  const dir = Math.abs(diff) <= flat ? 'flat' : diff > 0 ? 'up' : 'down';
  const tone = dir === 'flat' || better === 'none' ? 'neutral' : dir === better ? 'good' : 'bad';
  return { diff, dir, tone };
}

export const minutesText = (m: number) =>
  m < 60 ? `${m} menit` : `${Math.floor(m / 60)} jam${m % 60 ? ` ${m % 60} menit` : ''}`;

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Rentang `span` jam berurutan dengan pesan terbanyak; null bila pesannya kurang dari `minTotal`. */
export function peakWindow(counts: number[], span = 3, minTotal = 20) {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total < minTotal) return null;
  let best = { from: 0, sum: -1 };
  for (let from = 0; from + span <= counts.length; from++) {
    const sum = counts.slice(from, from + span).reduce((a, b) => a + b, 0);
    if (sum > best.sum) best = { from, sum };
  }
  return { from: best.from, to: best.from + span, share: best.sum / total };
}

const hh = (h: number) => `${String(h).padStart(2, '0')}.00`;
export const hourRange = (w: { from: number; to: number }) => `${hh(w.from)}–${hh(w.to)}`;

/** Bagian halaman yang memuat daftar di balik kalimat itu; dipakai dashboard untuk tautan "Lihat". */
export type InsightTarget = 'follow' | 'unanswered' | 'claims' | 'reach';

export interface Insight {
  tone: 'warn' | 'good' | 'info';
  text: string;
  to?: InsightTarget;
}

export interface InsightInput {
  outreach: {
    current: ReachLike;
    previous: ReachLike;
    staff: Array<ReachLike & { name: string }>;
  } | null;
  totals: { unanswered: number; medianReplyMinutes: number | null };
  previousTotals: { medianReplyMinutes: number | null };
  baseline: Baseline | null;
  claims: number;
  /** Jumlah pesan menurut jam 0..23 (WIB) */
  hours?: { inbound: number[]; outbound: number[] } | null;
}

/** Paling banyak delapan kalimat, urut dari yang perlu perhatian. Setiap kalimat disusun dari angka, bukan ditulis AI. */
export function buildInsights(i: InsightInput): Insight[] {
  const out: Insight[] = [];
  const o = i.outreach;
  const b = i.baseline;
  const label = b ? `rata-rata ${b.weeks} minggu` : 'periode sebelumnya';

  if (!o || o.current.contacted === 0) {
    out.push({ tone: 'info', text: 'Belum ada nomor yang dihubungi staf pada periode ini.' });
  } else {
    const cur = replyRate(o.current);
    if (cur.value === null || cur.closed < MIN_RATE_SAMPLE) {
      out.push({
        tone: 'info',
        text: `Tingkat balas belum bisa dinilai: baru ${cur.closed} nomor yang batas 3 harinya sudah lewat (minimal ${MIN_RATE_SAMPLE}).`,
      });
    } else {
      const prev = replyRate(o.previous);
      const ref = b ? b.replyRate : prev.closed >= MIN_RATE_SAMPLE ? prev.value : null;
      const d = delta(
        cur.value === null ? null : Math.round(cur.value * 100),
        ref === null ? null : Math.round(ref * 100),
        'up',
        2,
      );
      if (!d || ref === null) {
        out.push({
          tone: 'info',
          text: `Tingkat balas ${pct(cur.value)} dari ${cur.closed} nomor.`,
        });
      } else if (d.dir === 'flat') {
        out.push({
          tone: 'info',
          text: `Tingkat balas ${pct(cur.value)}, sebanding dengan ${label} (${pct(ref)}).`,
        });
      } else {
        out.push({
          tone: d.tone === 'good' ? 'good' : 'warn',
          text: `Tingkat balas ${pct(cur.value)}, ${d.dir === 'up' ? 'naik' : 'turun'} ${Math.abs(d.diff)} poin dari ${label} (${pct(ref)}).`,
        });
      }

      const team = cur.value;
      const low = o.staff.flatMap((s) => {
        const r = replyRate(s);
        return r.value !== null && r.closed >= MIN_RATE_SAMPLE && r.value <= team - 0.15
          ? [{ name: s.name, value: r.value, closed: r.closed }]
          : [];
      });
      for (const s of low.slice(0, 2))
        out.push({
          tone: 'warn',
          text: `${s.name}: tingkat balas ${pct(s.value)} dari ${s.closed} nomor, jauh di bawah tim (${pct(team)}). Periksa juga kualitas daftar nomornya.`,
        });
    }

    const c = o.current;
    if (c.notReplied >= 5 && c.noFollowUp / c.notReplied >= 0.5)
      out.push({
        tone: 'warn',
        text: `${c.noFollowUp} dari ${c.notReplied} nomor yang tidak membalas belum pernah dihubungi lagi (${pct(c.noFollowUp / c.notReplied)}). Ini peluang tercepat.`,
        to: 'follow',
      });
    if (c.checked >= MIN_RATE_SAMPLE && c.notOnWhatsapp / c.checked >= 0.2)
      out.push({
        tone: 'warn',
        text: `${c.notOnWhatsapp} dari ${c.checked} nomor yang dicek tidak punya WhatsApp (${pct(c.notOnWhatsapp / c.checked)}). Periksa sumber daftar nomor.`,
        to: 'reach',
      });
    if (c.waiting > 0)
      out.push({
        tone: 'info',
        text: `${c.waiting} nomor masih menunggu balasan (batas 3 hari belum lewat), jadi tingkat balas masih bisa berubah.`,
      });
  }

  if (i.totals.unanswered > 0)
    out.push({
      tone: 'warn',
      text: `${i.totals.unanswered} chat menunggu balasan staf lebih dari 24 jam.`,
      to: 'unanswered',
    });

  const med = i.totals.medianReplyMinutes;
  const medRef = b ? b.medianReplyMinutes : i.previousTotals.medianReplyMinutes;
  if (med !== null && medRef !== null && Math.abs(med - medRef) >= 5 && med / medRef >= 1.25)
    out.push({
      tone: 'warn',
      text: `Staf biasanya membalas dalam ${minutesText(med)}, lebih lambat dari ${label} (${minutesText(medRef)}).`,
    });
  else if (med !== null && medRef !== null && medRef - med >= 5 && med / medRef <= 0.8)
    out.push({
      tone: 'good',
      text: `Staf biasanya membalas dalam ${minutesText(med)}, lebih cepat dari ${label} (${minutesText(medRef)}).`,
    });

  if (i.claims > 0)
    out.push({
      tone: 'warn',
      text: `${i.claims} pesan staf berisi klaim terlarang (misalnya janji untung).`,
      to: 'claims',
    });

  const inPeak = i.hours ? peakWindow(i.hours.inbound) : null;
  if (i.hours && inPeak) {
    const outPeak = peakWindow(i.hours.outbound);
    out.push({
      tone: 'info',
      text: `Pelanggan paling sering mengirim pesan jam ${hourRange(inPeak)} WIB (${pct(inPeak.share)} dari pesan masuk).${
        outPeak ? ` Staf paling banyak mengirim jam ${hourRange(outPeak)}.` : ''
      }`,
    });
  }

  const rank = { warn: 0, good: 1, info: 2 } as const;
  return out.sort((a, b2) => rank[a.tone] - rank[b2.tone]).slice(0, 8);
}
