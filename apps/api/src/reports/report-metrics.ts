import {
  CHAT_OBJECTIONS,
  CHAT_SENTIMENTS,
  CHAT_STAGES,
  detectProhibitedClaims,
  isExplicitOptOut,
} from '@smge/shared';
import type {
  ReportCampaign,
  ReportChatRef,
  ReportDay,
  ReportMetrics,
  ReportOutreach,
  ReportReplySpeed,
  ReportTotals,
} from '@smge/types';

/** Perhitungan angka laporan: fungsi murni tanpa database dan tanpa AI. */

export const DAY_MS = 86_400_000;
/** Chat belum dibalas dihitung setelah menunggu selama ini, dalam 30 hari terakhir */
const WAITING_MS = DAY_MS;
export const UNANSWERED_LOOKBACK_MS = 30 * DAY_MS;
/** Prospek dianggap dingin setelah tidak ada pesan selama ini, sampai batas COLD_LOOKBACK_MS */
export const COLD_MS = 7 * DAY_MS;
export const COLD_LOOKBACK_MS = 90 * DAY_MS;
/** Balasan dihitung bila datang dalam waktu ini sejak pesan pertama staf */
export const REPLY_WINDOW_MS = 3 * DAY_MS;
/** Pesan staf yang berjarak kurang dari ini dari pesan sebelumnya dianggap satu kontak (mis. suara lalu teks), bukan tindak lanjut */
export const FOLLOW_UP_GAP_MS = 6 * 3_600_000;
/** Tahap yang berurutan. MENOLAK dan BUKAN_PROSPEK adalah jalan keluar, bukan tahap lanjutan. */
const PATH: string[] = CHAT_STAGES.slice(0, CHAT_STAGES.indexOf('SIAP_DAFTAR') + 1);

export interface ReportMessage {
  direction: 'INBOUND' | 'OUTBOUND';
  status: string;
  body: string;
  sentAt: Date;
  /** Kirim terjadwal: tetap pesan keluar, tetapi bukan balasan staf atas pesan pelanggan */
  broadcast?: boolean;
}

export interface ReportInsight {
  analyzedThrough: Date;
  stage: string;
  interest: string;
  objections: string[];
  summary: string;
  nextAction: string;
  evidence?: string;
  sentiment?: string;
  openQuestion?: string;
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
  for (const m of c.messages) if (m.sentAt < asOf && delivered(m) && !m.broadcast) last = m;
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
    else if (pending && !m.broadcast) {
      if (inWindow(pending, p)) out.push((m.sentAt.getTime() - pending.getTime()) / 60_000);
      pending = null;
    }
  }
  return out;
}

const WIB_OFFSET_MS = 7 * 3_600_000; // Asia/Jakarta tidak memakai jam musim panas
const wibDay = (d: Date) => new Date(d.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
const wibHour = (d: Date) => new Date(d.getTime() + WIB_OFFSET_MS).getUTCHours();

/** Pesan dan nomor yang dihubungi per hari, serta sebaran pesan menurut jam, semuanya menurut WIB. */
export function activity(convs: Conversation[], p: Period): NonNullable<ReportMetrics['activity']> {
  const days = new Map<string, ReportDay>();
  // Periode yang tidak berawal tepat tengah malam WIB tetap aman: hari yang belum ada dibuat saat dibutuhkan.
  const bucket = (d: Date) => {
    const day = wibDay(d);
    let row = days.get(day);
    if (!row) days.set(day, (row = { day, contacted: 0, inbound: 0, outbound: 0 }));
    return row;
  };
  for (let t = p.from.getTime(); t < p.to.getTime(); t += DAY_MS) bucket(new Date(t));
  const hours = { inbound: Array<number>(24).fill(0), outbound: Array<number>(24).fill(0) };
  for (const c of convs) {
    const msgs = c.messages.filter(delivered);
    if (inWindow(c.firstAt, p) && msgs[0]?.direction === 'OUTBOUND')
      bucket(msgs[0].sentAt).contacted++;
    for (const m of msgs) {
      if (!inWindow(m.sentAt, p)) continue;
      const key = m.direction === 'INBOUND' ? 'inbound' : 'outbound';
      bucket(m.sentAt)[key]++;
      hours[key][wibHour(m.sentAt)]!++;
    }
  }
  return { days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)), hours };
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
    // Kirim terjadwal ikut memutus masa diam, tetapi tidak menentukan siapa yang belum membalas.
    let spoke: ReportMessage | undefined;
    for (const m of c.messages)
      if (m.sentAt < asOf && delivered(m)) {
        last = m;
        if (!m.broadcast) spoke = m;
      }
    if (!last || (spoke?.direction === 'INBOUND' && isExplicitOptOut(spoke.body))) return [];
    const quiet = asOf.getTime() - last.sentAt.getTime();
    if (quiet < COLD_MS || quiet > COLD_LOOKBACK_MS) return [];
    const silent = spoke?.direction === 'INBOUND' ? ('STAF' as const) : ('PELANGGAN' as const);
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

/** Hasil cek nomor WhatsApp, satu baris per (staf, nomor). */
export interface NumberCheck {
  ownerId: string;
  registered: boolean;
}
/** Penerima kirim terjadwal yang tidak jadi terkirim, selain karena nomor tanpa WhatsApp. */
export interface BlockedRecipient {
  ownerId: string;
  kind: 'skipped' | 'failed';
}

const INTERESTED = new Set(['TERTARIK', 'MEMPERTIMBANGKAN', 'SIAP_DAFTAR']);
const emptyOutreach = (): ReportOutreach => ({
  contacted: 0,
  replied: 0,
  waiting: 0,
  notReplied: 0,
  lateReplies: 0,
  medianReplyMinutes: null,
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

/** Berapa kali staf menghubungi lagi dalam batas balasan setelah pesan pertamanya. */
function followUps(msgs: ReportMessage[], first: ReportMessage): number {
  const end = first.sentAt.getTime() + REPLY_WINDOW_MS;
  let last = first.sentAt.getTime();
  let n = 0;
  for (const m of msgs) {
    const t = m.sentAt.getTime();
    if (m.direction !== 'OUTBOUND' || t <= first.sentAt.getTime()) continue;
    if (t > end) break;
    if (t - last >= FOLLOW_UP_GAP_MS) {
      n++;
      last = t;
    }
  }
  return n;
}

/**
 * Posisi satu percakapan dalam jangkauan nomor, atau null bila bukan jangkauan pada periode itu (pesan pertamanya di
 * luar periode, atau pelanggan yang menghubungi duluan). Dipakai untuk menghitung dan untuk daftar di balik angkanya.
 */
export function reachOf(c: Conversation, p: Period, asOf: Date) {
  if (!inWindow(c.firstAt, p)) return null;
  const msgs = c.messages.filter(delivered);
  const first = msgs[0];
  if (first?.direction !== 'OUTBOUND') return null;
  const reply = msgs.find((m) => m.direction === 'INBOUND' && m.sentAt > first.sentAt);
  const wait = reply ? reply.sentAt.getTime() - first.sentAt.getTime() : null;
  if (wait !== null && wait <= REPLY_WINDOW_MS)
    return { bucket: 'replied' as const, first, wait, followUps: 0 };
  if (wait === null && asOf.getTime() < first.sentAt.getTime() + REPLY_WINDOW_MS)
    return { bucket: 'waiting' as const, first, wait, followUps: 0 };
  return { bucket: 'notReplied' as const, first, wait, followUps: followUps(msgs, first) };
}

/**
 * Jangkauan nomor untuk satu periode. Yang dihitung adalah percakapan yang pesan pertamanya (yang terkirim) dikirim staf
 * pada periode itu; pelanggan yang menghubungi duluan bukan jangkauan. Batas balasan dihitung sampai `asOf`, jadi
 * kelompok yang batasnya belum lewat masuk "waiting", bukan "tidak membalas".
 */
export function outreach(input: {
  conversations: Conversation[];
  period: Period;
  asOf: Date;
  checks: NumberCheck[];
  blocked: BlockedRecipient[];
  names: Map<string, string>;
  /** Nomor yang minta berhenti atau masuk daftar larangan tidak ikut daftar tindak lanjut */
  optedOut?: Set<string>;
}): {
  total: ReportOutreach;
  staff: Array<ReportOutreach & { userId: string; name: string }>;
  toFollow: NonNullable<NonNullable<ReportMetrics['outreach']>['toFollow']>;
} {
  const { period: p, asOf } = input;
  const byOwner = new Map<string, ReportOutreach>();
  const minutes = new Map<string, number[]>();
  const toFollow: Array<ReportChatRef & { contactedAt: string }> = [];
  const of = (id: string) => {
    let o = byOwner.get(id);
    if (!o) byOwner.set(id, (o = emptyOutreach()));
    return o;
  };

  for (const c of input.conversations) {
    const r = reachOf(c, p, asOf);
    if (!r) continue;
    const o = of(c.ownerId);
    o.contacted++;
    o[r.bucket]++;
    if (r.bucket === 'replied') {
      minutes.set(c.ownerId, [...(minutes.get(c.ownerId) ?? []), r.wait / 60_000]);
      if (c.insight) {
        o.analyzedReplies++;
        if (INTERESTED.has(c.insight.stage)) o.interested++;
      }
    } else if (r.bucket === 'notReplied') {
      if (r.wait !== null) o.lateReplies++;
      if (r.followUps === 0) {
        o.noFollowUp++;
        if (r.wait === null && !(c.phone && input.optedOut?.has(c.phone)))
          toFollow.push({ ...c.ref, contactedAt: r.first.sentAt.toISOString() });
      } else if (r.followUps === 1) o.followedOnce++;
      else o.followedMore++;
    }
  }
  for (const c of input.checks) {
    const o = of(c.ownerId);
    o.checked++;
    if (!c.registered) o.notOnWhatsapp++;
  }
  for (const b of input.blocked) of(b.ownerId)[b.kind]++;

  const total = emptyOutreach();
  const staff = [...byOwner].map(([userId, o]) => {
    o.medianReplyMinutes = median(minutes.get(userId) ?? []);
    for (const k of Object.keys(total) as Array<keyof ReportOutreach>)
      if (k !== 'medianReplyMinutes') total[k] += o[k] as number;
    return { userId, name: input.names.get(userId) ?? 'Staf', ...o };
  });
  total.medianReplyMinutes = median([...minutes.values()].flat());
  staff.sort((a, b) => b.contacted - a.contacted || a.name.localeCompare(b.name));
  toFollow.sort((a, b) => b.contactedAt.localeCompare(a.contactedAt));
  return { total, staff, toFollow: { total: toFollow.length, items: toFollow.slice(0, 30) } };
}

const speedBucket = (minutes: number): keyof ReportReplySpeed =>
  minutes <= 5
    ? 'within5'
    : minutes <= 60
      ? 'within60'
      : minutes <= 1440
        ? 'within1440'
        : 'over1440';

/** Sebaran waktu staf membalas pelanggan: tiap pesan pelanggan yang menunggu dihitung sekali, per kelompok waktu. */
export function replySpeed(
  convs: Conversation[],
  p: Period,
  names: Map<string, string>,
): NonNullable<ReportMetrics['replySpeed']> {
  const empty = (): ReportReplySpeed => ({ within5: 0, within60: 0, within1440: 0, over1440: 0 });
  const total = empty();
  const byOwner = new Map<string, ReportReplySpeed>();
  for (const c of convs) {
    for (const m of replyMinutes(c, p)) {
      const b = speedBucket(m);
      total[b]++;
      const o = byOwner.get(c.ownerId) ?? empty();
      o[b]++;
      byOwner.set(c.ownerId, o);
    }
  }
  const sum = (r: ReportReplySpeed) => r.within5 + r.within60 + r.within1440 + r.over1440;
  const staff = [...byOwner]
    .map(([userId, r]) => ({ userId, name: names.get(userId) ?? 'Staf', ...r }))
    .sort((a, b) => sum(b) - sum(a) || a.name.localeCompare(b.name));
  return { total, staff };
}

/** Penerima kirim terjadwal yang terkirim pada periode, untuk menghitung tingkat balas per kiriman. */
export interface SentRecipient {
  broadcastId: string;
  name: string;
  message: string;
  ownerId: string;
  phone: string;
  sentAt: Date;
}

/** Tingkat balas per kirim terjadwal; balasan dicari di percakapan staf yang sama dengan nomor yang sama. */
export function campaigns(
  sent: SentRecipient[],
  convs: Conversation[],
  asOf: Date,
  names: Map<string, string>,
): ReportCampaign[] {
  const byKey = new Map<string, Conversation>();
  for (const c of convs) if (c.phone) byKey.set(`${c.ownerId}:${c.phone}`, c);
  const out = new Map<string, ReportCampaign>();
  for (const r of sent) {
    const row =
      out.get(r.broadcastId) ??
      ({
        broadcastId: r.broadcastId,
        name: r.name,
        message: r.message.slice(0, 160),
        staffName: names.get(r.ownerId) ?? 'Staf',
        sent: 0,
        replied: 0,
        waiting: 0,
        notReplied: 0,
      } satisfies ReportCampaign);
    out.set(r.broadcastId, row);
    row.sent++;
    const end = r.sentAt.getTime() + REPLY_WINDOW_MS;
    const replied = byKey
      .get(`${r.ownerId}:${r.phone}`)
      ?.messages.some(
        (m) =>
          m.direction === 'INBOUND' &&
          delivered(m) &&
          m.sentAt > r.sentAt &&
          m.sentAt.getTime() <= end,
      );
    if (replied) row.replied++;
    else if (asOf.getTime() < end) row.waiting++;
    else row.notReplied++;
  }
  return [...out.values()]
    .sort((a, b) => b.sent - a.sent || a.name.localeCompare(b.name))
    .slice(0, 20);
}

export function buildMetrics(input: {
  conversations: Conversation[];
  current: Period;
  previous: Period;
  optedOut: Set<string>;
  optOuts: ReportMetrics['optOuts'];
  broadcast: ReportMetrics['broadcast'];
  reach: {
    /** Sampai kapan balasan terbaca: sekarang, paling lambat 3 hari setelah periode */
    asOf: Date;
    names: Map<string, string>;
    current: { checks: NumberCheck[]; blocked: BlockedRecipient[] };
    previous: { checks: NumberCheck[]; blocked: BlockedRecipient[] };
    sent: SentRecipient[];
  };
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
      evidence: c.insight!.evidence,
    }));

  const sentiment = CHAT_SENTIMENTS.map((s) => ({
    sentiment: s,
    count: active.filter((c) => c.insight?.sentiment === s).length,
  })).filter((s) => s.count);
  const openQuestions = active
    .filter((c) => c.insight?.openQuestion && !(c.phone && optedOut.has(c.phone)))
    .slice(0, 10)
    .map((c) => ({ ...c.ref, question: c.insight!.openQuestion! }));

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
    sentiment,
    openQuestions,
    stages,
    objections,
    claims,
    outreach: (() => {
      // Kedua periode diukur sampai reach.asOf agar balasan yang datang belakangan ikut terhitung.
      const now = outreach({
        conversations: convs,
        period: current,
        asOf: input.reach.asOf,
        names: input.reach.names,
        optedOut,
        ...input.reach.current,
      });
      const before = outreach({
        conversations: convs,
        period: previous,
        asOf: input.reach.asOf,
        names: input.reach.names,
        ...input.reach.previous,
      });
      return {
        current: now.total,
        previous: before.total,
        staff: now.staff,
        toFollow: now.toFollow,
      };
    })(),
    replySpeed: replySpeed(convs, current, input.reach.names),
    activity: activity(convs, current),
    campaigns: campaigns(input.reach.sent, convs, input.reach.asOf, input.reach.names),
    funnel: buildFunnel(active, current.asOf),
    cold: coldLeads(convs, current.asOf, optedOut),
    ai: input.ai,
  };
}
