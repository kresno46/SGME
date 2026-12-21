/**
 * Angka di teks yang ditulis AI. AI tidak mengetik angka: ia menulis ID dari katalog, mis. [[tim.belum_dibalas]], dan
 * kode menggantinya dengan angka beserta labelnya ("1 chat menunggu balasan staf lebih dari 24 jam (tim)"). Dengan
 * begitu angka tidak bisa terpasang ke metrik, staf, atau periode yang salah.
 *
 * Teks diperiksa sebelum kode pelanggan dan staf (K3, Staf A) dipetakan balik ke nama.
 */
import {
  CHAT_OBJECTION_LABELS,
  CHAT_SENTIMENT_LABELS,
  CHAT_STAGE_LABELS,
  minutesText,
  replyRate,
  type Baseline,
  type Insight,
} from '@smge/shared';
import type { ReportMetrics, ReportOutreach, ReportReplySpeed, ReportTotals } from '@smge/types';
import type { ReportQaOutput, SalesReportOutput } from '../ai/ai.service';

/** ID ke teks jadinya. `staff` diisi bila angka itu milik satu staf. */
export type Catalog = Map<string, { text: string; staff?: string }>;

const pct = (part: number, whole: number) => Math.round((part / whole) * 100);
const label = (labels: Record<string, string>, key: string) => labels[key] ?? key;

export function buildCatalog(input: {
  metrics: ReportMetrics;
  /** Nama staf ke kodenya, mis. "Rina" ke "Staf A" */
  staffCode: Map<string, string>;
  baseline: Baseline | null;
  insights: Insight[];
  /** Fakta per pelanggan yang dihitung saat data disusun, mis. K1.menunggu */
  customers: Array<[id: string, text: string]>;
}): { catalog: Catalog; listing: string } {
  const m = input.metrics;
  const catalog: Catalog = new Map();
  const listing: string[] = [];
  const heading = (title: string) => listing.push(`${title}:`);
  const add = (id: string, text: string, staff?: string) => {
    catalog.set(id, { text, staff });
    listing.push(`[[${id}]] = ${text}`);
  };

  const scope = (
    prefix: string,
    suffix: string,
    data: { totals?: ReportTotals; reach?: ReportOutreach; speed?: ReportReplySpeed },
    staff?: string,
  ) => {
    const put = (key: string, text: string) => add(`${prefix}.${key}`, text + suffix, staff);
    const { totals: t, reach: o, speed: s } = data;
    if (t) {
      put('chat_aktif', `${t.activeChats} chat aktif`);
      put('chat_baru', `${t.newChats} chat baru`);
      put('pesan_masuk', `${t.inbound} pesan masuk dari pelanggan`);
      put('pesan_keluar', `${t.outbound} pesan keluar dari staf`);
      put('belum_dibalas', `${t.unanswered} chat menunggu balasan staf lebih dari 24 jam`);
      if (t.medianReplyMinutes !== null)
        put(
          'waktu_balas_staf',
          `staf biasanya membalas dalam ${minutesText(t.medianReplyMinutes)}`,
        );
    }
    if (o) {
      put('dihubungi', `${o.contacted} nomor dihubungi`);
      put('membalas', `${o.replied} nomor membalas dalam 3 hari`);
      put('masih_menunggu', `${o.waiting} nomor belum membalas dan batas 3 harinya belum lewat`);
      put('tidak_membalas', `${o.notReplied} nomor tidak membalas dalam 3 hari`);
      put('membalas_terlambat', `${o.lateReplies} nomor baru membalas setelah 3 hari`);
      const rate = replyRate(o);
      if (rate.value !== null)
        put(
          'tingkat_balas',
          `tingkat balas ${pct(o.replied, rate.closed)}% (${o.replied} dari ${rate.closed} nomor)`,
        );
      if (o.medianReplyMinutes !== null)
        put(
          'waktu_balas_pelanggan',
          `pelanggan biasanya membalas dalam ${minutesText(o.medianReplyMinutes)}`,
        );
      if (o.notReplied) {
        put(
          'belum_dikejar',
          `${o.noFollowUp} dari ${o.notReplied} nomor yang tidak membalas belum dihubungi lagi (${pct(o.noFollowUp, o.notReplied)}%)`,
        );
        put(
          'dikejar_sekali',
          `${o.followedOnce} dari ${o.notReplied} nomor yang tidak membalas dihubungi lagi 1 kali`,
        );
        put(
          'dikejar_lebih',
          `${o.followedMore} dari ${o.notReplied} nomor yang tidak membalas dihubungi lagi 2 kali atau lebih`,
        );
      }
      if (o.checked)
        put(
          'tanpa_whatsapp',
          `${o.notOnWhatsapp} dari ${o.checked} nomor yang dicek tidak punya WhatsApp (${pct(o.notOnWhatsapp, o.checked)}%)`,
        );
      put('dilewati', `${o.skipped} penerima dilewati karena daftar larangan atau minta berhenti`);
      put('gagal_kirim', `${o.failed} penerima gagal dikirimi`);
      if (o.analyzedReplies)
        put(
          'berminat',
          `${o.interested} dari ${o.analyzedReplies} balasan yang dibaca AI terlihat berminat`,
        );
    }
    if (s) {
      const fast = s.within5 + s.within60;
      const total = fast + s.within1440 + s.over1440;
      if (total) {
        put(
          'dibalas_5_menit',
          `${s.within5} dari ${total} pesan pelanggan dibalas staf dalam 5 menit`,
        );
        put(
          'dibalas_1_jam',
          `${fast} dari ${total} pesan pelanggan dibalas staf dalam 1 jam (${pct(fast, total)}%)`,
        );
        put(
          'dibalas_lewat_24_jam',
          `${s.over1440} dari ${total} pesan pelanggan dibalas staf setelah lebih dari 24 jam`,
        );
      }
    }
  };

  heading('ANGKA TIM, PERIODE INI');
  scope('tim', ' (tim)', {
    totals: m.current,
    reach: m.outreach?.current,
    speed: m.replySpeed?.total,
  });
  add('tim.minta_berhenti', `${m.optOuts.current} permintaan berhenti dihubungi (tim)`);
  add('tim.terjadwal_terkirim', `${m.broadcast.sent} pesan terjadwal terkirim (tim)`);
  add('tim.terjadwal_gagal', `${m.broadcast.failed} pesan terjadwal gagal (tim)`);
  add('tim.klaim', `${m.claims.length} pesan staf berisi klaim terlarang (tim)`);

  heading('ANGKA TIM, PERIODE SEBELUMNYA');
  scope('lalu', ' (tim, periode sebelumnya)', { totals: m.previous, reach: m.outreach?.previous });
  add(
    'lalu.minta_berhenti',
    `${m.optOuts.previous} permintaan berhenti dihubungi (tim, periode sebelumnya)`,
  );

  heading('PERUBAHAN TIM DARI PERIODE SEBELUMNYA');
  const change = (key: string, name: string, now: number, before: number) => {
    const diff = now - before;
    const share = before && diff ? ` (${pct(Math.abs(diff), before)}%)` : '';
    add(
      `perubahan.${key}`,
      diff
        ? `${name} ${diff > 0 ? 'naik' : 'turun'} ${Math.abs(diff)}${share} dari periode sebelumnya`
        : `${name} sama dengan periode sebelumnya`,
    );
  };
  change('chat_aktif', 'chat aktif', m.current.activeChats, m.previous.activeChats);
  change('chat_baru', 'chat baru', m.current.newChats, m.previous.newChats);
  change('pesan_masuk', 'pesan masuk', m.current.inbound, m.previous.inbound);
  change('pesan_keluar', 'pesan keluar', m.current.outbound, m.previous.outbound);
  change(
    'belum_dibalas',
    'chat yang menunggu balasan staf',
    m.current.unanswered,
    m.previous.unanswered,
  );
  if (m.outreach) {
    const { current, previous } = m.outreach;
    change('dihubungi', 'nomor dihubungi', current.contacted, previous.contacted);
    const now = replyRate(current).value;
    const before = replyRate(previous).value;
    if (now !== null && before !== null) {
      const diff = Math.round((now - before) * 100);
      add(
        'perubahan.tingkat_balas',
        diff
          ? `tingkat balas ${diff > 0 ? 'naik' : 'turun'} ${Math.abs(diff)} poin dari periode sebelumnya`
          : 'tingkat balas sama dengan periode sebelumnya',
      );
    }
  }

  for (const [name, code] of input.staffCode) {
    heading(`ANGKA ${code}, PERIODE INI (hanya untuk kalimat tentang ${code})`);
    const prefix = code.replace('Staf ', '');
    scope(
      prefix,
      '',
      {
        totals: m.staff.find((s) => s.name === name),
        reach: m.outreach?.staff.find((s) => s.name === name),
        speed: m.replySpeed?.staff.find((s) => s.name === name),
      },
      code,
    );
    const claims = m.claims.filter((c) => c.staffName === name).length;
    add(`${prefix}.klaim`, `${claims} pesan berisi klaim terlarang`, code);
  }

  heading('RATA-RATA MINGGU SEBELUMNYA');
  const b = input.baseline;
  if (!b) listing.push('belum ada (kurang dari 2 laporan mingguan)');
  else {
    if (b.replyRate !== null)
      add(
        'rata.tingkat_balas',
        `rata-rata tingkat balas ${Math.round(b.replyRate * 100)}% dalam ${b.weeks} minggu sebelumnya (tim)`,
      );
    if (b.medianReplyMinutes !== null)
      add(
        'rata.waktu_balas_staf',
        `staf biasanya membalas dalam ${minutesText(b.medianReplyMinutes)} selama ${b.weeks} minggu sebelumnya (tim)`,
      );
  }

  if (input.insights.length) {
    heading('KESIMPULAN OTOMATIS (kalimat jadi, dihitung kode)');
    const hide = (text: string) =>
      [...input.staffCode].reduce((t, [name, code]) => t.split(name).join(code), text);
    input.insights.forEach((i, n) => add(`kesimpulan.${n + 1}`, hide(i.text).replace(/\.+$/, '')));
  }

  heading('PELANGGAN DI AI DAN PERJALANANNYA');
  add('ai.dibaca', `${m.ai.analyzed} chat dibaca AI`);
  add('ai.belum_dibaca', `${m.ai.pending} chat belum dibaca AI`);
  for (const s of m.stages)
    add(`tahap.${s.stage}`, `${s.count} pelanggan di tahap ${label(CHAT_STAGE_LABELS, s.stage)}`);
  if (m.funnel) {
    for (const s of m.funnel.stages)
      add(
        `perjalanan.${s.stage}`,
        `${s.reached} pelanggan pernah sampai tahap ${label(CHAT_STAGE_LABELS, s.stage)}`,
      );
    add('perjalanan.menolak', `${m.funnel.rejected} pelanggan menolak`);
    add('perjalanan.bukan_prospek', `${m.funnel.notProspect} chat bukan prospek`);
  }
  for (const o of m.objections)
    add(
      `ragu.${o.objection}`,
      `${o.count} pelanggan ragu dengan alasan "${label(CHAT_OBJECTION_LABELS, o.objection)}"`,
    );

  heading('NADA PELANGGAN (hanya chat yang sudah dibaca ulang)');
  const read = (m.sentiment ?? []).reduce((n, s) => n + s.count, 0);
  for (const s of m.sentiment ?? [])
    if (read)
      add(
        `nada.${s.sentiment}`,
        `${s.count} dari ${read} chat bernada ${label(CHAT_SENTIMENT_LABELS, s.sentiment).toLowerCase()} (${pct(s.count, read)}%)`,
      );

  heading('ANGKA PER PELANGGAN');
  add('dingin.total', `${m.cold?.total ?? 0} prospek tanpa pesan 7 hari atau lebih`);
  for (const [id, text] of input.customers) add(id, text);

  return { catalog, listing: listing.join('\n') };
}

const PLACEHOLDER = /\[\[\s*([^[\]\s]+)\s*\]\]/g;
const CODES = /\bK\d{1,3}\b|\bStaf [A-Z]{1,2}\b/g;
const STAFF = /\bStaf [A-Z]{1,2}\b/g;
/** Batas yang merupakan bagian definisi laporan, bukan hasil hitungan. */
const DEFINITIONS = /\b(?:24 jam|3 hari|7 hari|1 jam)\b/gi;
/** Titik sebelum tiga digit = pemisah ribuan (1.250); koma atau titik lainnya = desimal (27,5 / 27.5). */
const NUMBER = /(\d{1,3}(?:\.\d{3})+(?!\d)|\d+)(?:[,.](\d+))?(\s*(?:%|persen\b))?/gi;

/** Angka dalam bentuk baku: "1.250" jadi "1250", "27,0 persen" jadi "27%". */
export function numbersIn(text: string): string[] {
  return [...text.matchAll(NUMBER)].map((m) => {
    const n = Number(`${m[1]!.replace(/\./g, '')}.${m[2] ?? 0}`);
    return m[3] ? `${n}%` : String(n);
  });
}

interface ScanOptions {
  /** Staf pemilik teks ini, untuk catatan per staf yang kalimatnya tidak menyebut kode */
  staff?: string;
  /** Saran ("balas dalam 15 menit") boleh memuat angka yang diketik AI; ID-nya tetap diperiksa */
  suggestion?: boolean;
  /** Teks ini boleh mengutip angka dari ucapan pelanggan */
  quotes?: boolean;
}

type Scan = (
  text: string,
  options?: ScanOptions,
) => { text: string; wrong: string[]; removed: number };

/**
 * Pemeriksa sekaligus pengisi: kalimat yang sah dikembalikan dengan ID sudah diganti, kalimat yang tidak sah dibuang.
 * `customerText` adalah teks berasal dari percakapan, sumber angka yang boleh dikutip bila `quotes`.
 *
 * shortcut: angka yang ditulis dengan kata ("dua belas") tidak terdeteksi.
 */
export function scanner(catalog: Catalog, customerText = ''): Scan {
  const quotable = new Set(numbersIn(customerText.replace(CODES, ' ')));
  return (input, options = {}) => {
    const wrong: string[] = [];
    let removed = 0;
    const kept = input.split(/(?<=[.!?])\s+|\n+/).flatMap((sentence) => {
      const problems: string[] = [];
      const named = new Set<string>(sentence.match(STAFF));
      if (!named.size && options.staff) named.add(options.staff);

      for (const [, id] of sentence.matchAll(PLACEHOLDER)) {
        const fact = catalog.get(id!);
        if (!fact) problems.push(`[[${id}]] tidak ada di daftar`);
        else if (fact.staff && !named.has(fact.staff))
          problems.push(`[[${id}]] milik ${fact.staff}, dipakai di kalimat yang bukan tentangnya`);
      }
      const rest = sentence.replace(PLACEHOLDER, ' ');
      if (/\[\[|\]\]/.test(rest)) problems.push('penulisan ID rusak, bentuknya harus [[id]]');
      if (!options.suggestion)
        for (const n of numbersIn(rest.replace(CODES, ' ').replace(DEFINITIONS, ' ')))
          if (!options.quotes || !quotable.has(n))
            problems.push(`angka ${n} ditulis langsung, pakai ID dari daftar`);

      if (problems.length) {
        wrong.push(...problems);
        removed++;
        return [];
      }
      const filled = sentence.replace(PLACEHOLDER, (_, id: string) => catalog.get(id)!.text);
      return [
        /^\s*\[\[/.test(sentence) ? filled.replace(/\p{L}|\d/u, (c) => c.toUpperCase()) : filled,
      ];
    });
    return { text: kept.join(' '), wrong, removed };
  };
}

export interface Checked<T> {
  out: T;
  /** Kesalahan yang ditemukan, untuk diberitahukan ke AI saat diminta menulis ulang */
  wrong: string[];
  /** Kalimat yang dibuang dari `out` */
  removed: number;
}

export function checkSalesReport(raw: SalesReportOutput, scan: Scan): Checked<SalesReportOutput> {
  const wrong = new Set<string>();
  let removed = 0;
  const clean = (text: string, options?: ScanOptions) => {
    const r = scan(text, options);
    r.wrong.forEach((w) => wrong.add(w));
    removed += r.removed;
    return r;
  };
  // Judul yang salah menggugurkan butirnya; penjelasan yang habis dibuang juga.
  const items = <T extends { title: string; detail: string }>(list: T[]) =>
    list.flatMap((item) => {
      const title = clean(item.title);
      if (title.removed) return [];
      const detail = clean(item.detail);
      return detail.text || !detail.removed
        ? [{ ...item, title: title.text, detail: detail.text }]
        : [];
    });
  const lines = (list: string[], options?: ScanOptions) =>
    list.map((t) => clean(t, options).text).filter(Boolean);
  const out: SalesReportOutput = {
    summary:
      clean(raw.summary).text ||
      'Ringkasan AI tidak ditampilkan karena angkanya tidak bisa dipastikan dari data. Lihat angka di bawah.',
    highlights: items(raw.highlights),
    problems: items(raw.problems),
    actions: raw.actions.flatMap((a) => {
      const title = clean(a.title, { suggestion: true }).text;
      return title ? [{ ...a, title, reason: clean(a.reason).text }] : [];
    }),
    staffNotes: raw.staffNotes.map((s) => {
      const staff = s.staff.match(STAFF)?.[0];
      return {
        ...s,
        strength: clean(s.strength, { staff }).text,
        improvement: clean(s.improvement, { staff }).text,
      };
    }),
    customerVoice: clean(raw.customerVoice, { quotes: true }).text,
    decisions: lines(raw.decisions, { suggestion: true }),
    risks: lines(raw.risks),
    dataLimits: lines(raw.dataLimits),
  };
  return { out, wrong: [...wrong], removed };
}

export function checkAnswer(raw: ReportQaOutput, scan: Scan): Checked<ReportQaOutput> {
  const r = scan(raw.answer);
  const answer = !r.removed
    ? r.text
    : r.text
      ? `${r.text} (Sebagian jawaban dibuang karena angkanya tidak bisa dipastikan dari data.)`
      : 'Jawaban AI tidak ditampilkan karena angkanya tidak bisa dipastikan dari data laporan ini. Coba tanyakan dengan kalimat lain.';
  return { out: { ...raw, answer }, wrong: [...new Set(r.wrong)], removed: r.removed };
}

/** Panggil AI; bila ada yang tidak sah, minta tulis ulang sekali dan ambil hasil yang paling sedikit dibuang. */
export async function writeChecked<T>(
  call: (wrong: string[]) => Promise<T>,
  check: (out: T) => Checked<T>,
): Promise<Checked<T>> {
  const first = check(await call([]));
  if (!first.wrong.length) return first;
  try {
    const second = check(await call(first.wrong));
    return second.removed <= first.removed ? second : first;
  } catch {
    // Batas biaya atau AI gangguan saat menulis ulang: hasil pertama yang sudah dibersihkan tetap berguna.
    return first;
  }
}
