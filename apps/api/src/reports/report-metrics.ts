import {
  CHAT_OBJECTIONS,
  CHAT_STAGES,
  detectProhibitedClaims,
  isExplicitOptOut,
} from '@smge/shared';
import type { ReportChatRef, ReportMetrics, ReportTotals } from '@smge/types';

/** Perhitungan angka laporan: fungsi murni tanpa database dan tanpa AI. */

export const DAY_MS = 86_400_000;
/** Chat belum dibalas dihitung setelah menunggu selama ini, dalam 30 hari terakhir */
const WAITING_MS = DAY_MS;
export const UNANSWERED_LOOKBACK_MS = 30 * DAY_MS;
/** Prospek dianggap dingin setelah tidak ada pesan selama ini, sampai batas COLD_LOOKBACK_MS */
export const COLD_MS = 7 * DAY_MS;
export const COLD_LOOKBACK_MS = 90 * DAY_MS;
/** Tahap yang berurutan. MENOLAK dan BUKAN_PROSPEK adalah jalan keluar, bukan tahap lanjutan. */
const PATH: string[] = CHAT_STAGES.slice(0, CHAT_STAGES.indexOf('SIAP_DAFTAR') + 1);

export interface ReportMessage {
  direction: 'INBOUND' | 'OUTBOUND';
  status: string;
  body: string;
  sentAt: Date;
}

export interface ReportInsight {
  analyzedThrough: Date;
  stage: string;
  interest: string;
  objections: string[];
  summary: string;
  nextAction: string;
}

/** Satu pelanggan pada satu staf, sudah digabung lintas slot dan nomor, dan bebas pesan dobel. */
export interface Conversation {
  ref: ReportChatRef;
  ownerId: string;
  phone: string | null;
  /** Pesan pertama yang pernah ada, termasuk di luar periode */
  firstAt: Date;
  /** Terurut dari terlama; hanya yang masuk jendela periode */
  messages: ReportMessage[];
  insight: ReportInsight | null;
  /** Perubahan tahap, terurut dari terlama */
  history: Array<{ stage: string; at: Date }>;
}

export interface Period {
  from: Date;
  to: Date;
  /** Saat "belum dibalas" diukur: akhir periode, atau sekarang bila periodenya belum selesai */
  asOf: Date;
}

const delivered = (m: ReportMessage) => m.status !== 'FAILED';
const inWindow = (d: Date, p: Period) => d >= p.from && d < p.to;
export const activeIn = (c: Conversation, p: Period) =>
  c.messages.some((m) => delivered(m) && inWindow(m.sentAt, p));

/** Menunggu sejak kapan bila pesan terakhir dari pelanggan belum dibalas lebih dari 24 jam; selain itu null. */
export function waitingSince(c: Conversation, asOf: Date, optedOut: Set<string>): Date | null {
  if (c.phone && optedOut.has(c.phone)) return null;
  if (c.insight?.stage === 'MENOLAK' || c.insight?.stage === 'BUKAN_PROSPEK') return null;
  let last: ReportMessage | undefined;
  for (const m of c.messages) if (m.sentAt < asOf && delivered(m)) last = m;
  if (!last || last.direction !== 'INBOUND' || isExplicitOptOut(last.body)) return null;
  const waited = asOf.getTime() - last.sentAt.getTime();
  return waited > WAITING_MS && waited <= UNANSWERED_LOOKBACK_MS ? last.sentAt : null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2);
}

/** Menit dari pesan pelanggan pertama yang menunggu sampai balasan berikutnya. */
function replyMinutes(c: Conversation, p: Period): number[] {
  const out: number[] = [];
  let pending: Date | null = null;
  for (const m of c.messages) {
    if (!delivered(m)) continue;
    if (m.direction === 'INBOUND') pending ??= m.sentAt;
    else if (pending) {
      if (inWindow(pending, p)) out.push((m.sentAt.getTime() - pending.getTime()) / 60_000);
      pending = null;
    }
  }
  return out;
}

export function totals(convs: Conversation[], p: Period, optedOut: Set<string>): ReportTotals {
  const t = { activeChats: 0, newChats: 0, inbound: 0, outbound: 0, unanswered: 0 };
  const replies: number[] = [];
  for (const c of convs) {
    if (activeIn(c, p)) t.activeChats++;
    if (inWindow(c.firstAt, p)) t.newChats++;
    for (const m of c.messages) {
      if (!delivered(m) || !inWindow(m.sentAt, p)) continue;
      if (m.direction === 'INBOUND') t.inbound++;
      else t.outbound++;
    }
    if (waitingSince(c, p.asOf, optedOut)) t.unanswered++;
    replies.push(...replyMinutes(c, p));
  }
  return { ...t, medianReplyMinutes: median(replies) };
}

/** Percakapan tanpa satu pun balasan pelanggan berstatus BARU tanpa perlu AI; null = belum dianalisis. */
const stageOf = (c: Conversation) =>
  c.insight?.stage ?? (c.messages.some((m) => m.direction === 'INBOUND') ? null : 'BARU');

function buildFunnel(active: Conversation[], asOf: Date): NonNullable<ReportMetrics['funnel']> {
  const reached = PATH.map(() => 0);
  const days: number[][] = PATH.map(() => []);
  const now = PATH.map(() => 0);
  let rejected = 0;
  let notProspect = 0;
  for (const c of active) {
    const stage = stageOf(c);
    if (stage === 'BUKAN_PROSPEK') {
      notProspect++;
      continue;
    }
    const at = PATH.indexOf(stage ?? '');
    const best = Math.max(0, at, ...c.history.map((h) => PATH.indexOf(h.stage)));
    for (let i = 0; i <= best; i++) reached[i]!++;
    if (stage === 'MENOLAK') rejected++;
    if (at < 0) continue;
    now[at]!++;
    // Masuk tahap ini = awal deretan terakhir yang tahapnya sama.
    let since: Date | null = null;
    for (let i = c.history.length - 1; i >= 0 && c.history[i]!.stage === stage; i--)
      since = c.history[i]!.at;
    if (since && since <= asOf) days[at]!.push((asOf.getTime() - since.getTime()) / DAY_MS);
  }
  return {
    stages: PATH.map((stage, i) => ({
      stage,
      reached: reached[i]!,
      now: now[i]!,
      medianDays: median(days[i]!),
    })),
    rejected,
    notProspect,
  };
}

/** Pelanggan yang pernah membalas, belum menolak, dan sudah lama tidak ada pesan dari kedua pihak. */
function coldLeads(
  convs: Conversation[],
  asOf: Date,
  optedOut: Set<string>,
): NonNullable<ReportMetrics['cold']> {
  const items = convs.flatMap((c) => {
    const stage = stageOf(c);
    if (stage === 'BARU' || stage === 'MENOLAK' || stage === 'BUKAN_PROSPEK') return [];
    if (c.phone && optedOut.has(c.phone)) return [];
    let last: ReportMessage | undefined;
    for (const m of c.messages) if (m.sentAt < asOf && delivered(m)) last = m;
    if (!last || (last.direction === 'INBOUND' && isExplicitOptOut(last.body))) return [];
    const quiet = asOf.getTime() - last.sentAt.getTime();
    if (quiet < COLD_MS || quiet > COLD_LOOKBACK_MS) return [];
    const silent = last.direction === 'INBOUND' ? ('STAF' as const) : ('PELANGGAN' as const);
    return [{ ...c.ref, stage, lastAt: last.sentAt.toISOString(), silent }];
  });
  // Yang tahapnya paling jauh dan paling baru diam masih paling mungkin dihidupkan lagi.
  items.sort(
    (a, b) =>
      PATH.indexOf(b.stage ?? '') - PATH.indexOf(a.stage ?? '') || b.lastAt.localeCompare(a.lastAt),
  );
  return { total: items.length, items: items.slice(0, 30) };
}

const STAGE_HEAT: Record<string, number> = { SIAP_DAFTAR: 3, MEMPERTIMBANGKAN: 2, TERTARIK: 1 };
const INTEREST_HEAT: Record<string, number> = { HIGH: 2, MEDIUM: 1, LOW: 0 };

export function buildMetrics(input: {
  conversations: Conversation[];
  current: Period;
  previous: Period;
  optedOut: Set<string>;
  optOuts: ReportMetrics['optOuts'];
  broadcast: ReportMetrics['broadcast'];
  ai: ReportMetrics['ai'];
}): ReportMetrics {
  const { conversations: convs, current, previous, optedOut } = input;
  const active = convs.filter((c) => activeIn(c, current));

  const owners = new Map<string, Conversation[]>();
  for (const c of convs) owners.set(c.ownerId, [...(owners.get(c.ownerId) ?? []), c]);
  const staff = [...owners]
    .map(([userId, list]) => ({
      userId,
      name: list[0]!.ref.staffName,
      ...totals(list, current, optedOut),
    }))
    .filter((s) => s.activeChats || s.unanswered)
    .sort((a, b) => b.activeChats - a.activeChats);

  const unanswered = convs
    .flatMap((c) => {
      const since = waitingSince(c, current.asOf, optedOut);
      return since ? [{ ...c.ref, waitingSince: since.toISOString() }] : [];
    })
    .sort((a, b) => a.waitingSince.localeCompare(b.waitingSince))
    .slice(0, 20);

  const stages = CHAT_STAGES.map((stage) => ({
    stage,
    count: active.filter((c) => stageOf(c) === stage).length,
  })).filter((s) => s.count);
  const objections = CHAT_OBJECTIONS.map((objection) => ({
    objection,
    count: active.filter((c) => c.insight?.objections.includes(objection)).length,
  }))
    .filter((o) => o.count)
    .sort((a, b) => b.count - a.count);

  const hot = active
    .filter(
      (c) =>
        c.insight &&
        (c.insight.stage === 'SIAP_DAFTAR' ||
          c.insight.stage === 'MEMPERTIMBANGKAN' ||
          c.insight.interest === 'HIGH') &&
        !(c.phone && optedOut.has(c.phone)),
    )
    .sort(
      (a, b) =>
        (STAGE_HEAT[b.insight!.stage] ?? 0) - (STAGE_HEAT[a.insight!.stage] ?? 0) ||
        (INTEREST_HEAT[b.insight!.interest] ?? 0) - (INTEREST_HEAT[a.insight!.interest] ?? 0),
    )
    .slice(0, 15)
    .map((c) => ({
      ...c.ref,
      stage: c.insight!.stage,
      interest: c.insight!.interest,
      summary: c.insight!.summary,
      nextAction: c.insight!.nextAction,
    }));

  const claims = active
    .flatMap((c) =>
      c.messages
        .filter((m) => m.direction === 'OUTBOUND' && delivered(m) && inWindow(m.sentAt, current))
        .flatMap((m) => {
          const found = detectProhibitedClaims(m.body);
          return found.length
            ? [
                {
                  ...c.ref,
                  sentAt: m.sentAt.toISOString(),
                  label: found.map((f) => f.label).join(', '),
                  quote: m.body.slice(0, 200),
                },
              ]
            : [];
        }),
    )
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt))
    .slice(0, 50);

  return {
    current: totals(convs, current, optedOut),
    previous: totals(convs, previous, optedOut),
    optOuts: input.optOuts,
    broadcast: input.broadcast,
    staff,
    unanswered,
    hot,
    stages,
    objections,
    claims,
    funnel: buildFunnel(active, current.asOf),
    cold: coldLeads(convs, current.asOf, optedOut),
    ai: input.ai,
  };
}
