import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma, Report } from '@smge/database';
import {
  baselineOf,
  buildInsights,
  redactPersonalData,
  type ReportCreateInput,
  type ReportVerdictInput,
} from '@smge/shared';
import type {
  ReportAccuracyDto,
  ReportAnswerDto,
  ReportTrendPoint,
  ReportChatRef,
  ReportCostsDto,
  ReportCostSum,
  ReportDetailDto,
  ReportDto,
  ReportMetrics,
  ReportNarrative,
  ReportReplySpeed,
  ReportSettingsDto,
} from '@smge/types';
import { AiService } from '../ai/ai.service';
import { AuditService } from '../audit/audit.service';
import type { RequestUser } from '../common/decorators/auth.decorators';
import { SettingsService } from '../common/settings.service';
import { BUSINESS_TIMEZONE, startOfMonth, startOfToday } from '../common/utils/refs';
import { RequestMeta } from '../common/utils/request';
import { env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { csvSafe, toCsv } from '../whatsapp/csv';
import {
  activeIn,
  buildMetrics,
  COLD_LOOKBACK_MS,
  Conversation,
  DAY_MS,
  Period,
  UNANSWERED_LOOKBACK_MS,
  REPLY_WINDOW_MS,
} from './report-metrics';

const AI_SETTING = 'reports.ai_chat_analysis';

/** Laporan memuat hasil AI bila AI dipakai saat dibuat dan benar-benar menghasilkan sesuatu. Laporan lama: tebak dari isinya. */
function withAi(r: Report) {
  const ai = (r.metrics as ReportMetrics | null)?.ai;
  if (!ai) return false;
  return (ai.enabled ?? true) && (r.narrative !== null || ai.analyzed > 0);
}
const TICK_MS = 60_000;
/** Laporan RUNNING lebih lama dari ini dianggap terhenti (proses mati) */
const STALE_MS = 2 * 3600_000;
// shortcut: analisis berurutan dan dibatasi per laporan; sisanya dikerjakan laporan berikutnya. Paralelkan bila kurang.
const MAX_CHATS_PER_REPORT = 500;
const MAX_TRANSCRIPT_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 500;

/** Percakapan beserta baris chat tempat hasil analisisnya disimpan dan teks yang boleh dikirim ke model. */
interface LoadedConversation extends Conversation {
  chatRowId: string;
  contactName: string | null;
}

@Injectable()
export class ReportsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Reports');
  private timer?: NodeJS.Timeout;
  private running: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly ai: AiService,
    private readonly audit: AuditService,
  ) {}

  onApplicationBootstrap() {
    if (env().NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.kick(), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private kick() {
    void this.tick().catch((err) => this.logger.error(`Penjadwal gagal: ${(err as Error).name}`));
  }

  /** Membuat laporan mingguan yang jatuh tempo, lalu mengerjakan antrean. Satu jalan pada satu waktu per proses. */
  tick(now = new Date()) {
    this.running ??= this.work(now).finally(() => (this.running = null));
    return this.running;
  }

  private async work(now: Date) {
    await this.ensureWeekly(now);
    await this.prisma.report.updateMany({
      where: { status: 'RUNNING', startedAt: { lt: new Date(now.getTime() - STALE_MS) } },
      data: { status: 'FAILED', errorMessage: 'Penyusunan terhenti. Buat ulang.', finishedAt: now },
    });
    for (;;) {
      const next = await this.prisma.report.findFirst({
        where: { status: 'PENDING' },
        orderBy: { createdAt: 'asc' },
      });
      if (!next) return;
      // Klaim bersyarat: proses lain yang lebih cepat menang.
      const claimed = await this.prisma.report.updateMany({
        where: { id: next.id, status: 'PENDING' },
        data: { status: 'RUNNING', startedAt: new Date() },
      });
      if (claimed.count) await this.generate(next, now);
    }
  }

  /** Senin 06.00 WIB ke atas: laporan Senin–Minggu minggu lalu. Menyusul sendiri bila server sempat mati. */
  private async ensureWeekly(now: Date) {
    const today = startOfToday(now);
    const weekday = new Intl.DateTimeFormat('en-US', {
      timeZone: BUSINESS_TIMEZONE,
      weekday: 'short',
    }).format(now);
    const sinceMonday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(weekday);
    const monday = new Date(today.getTime() - sinceMonday * DAY_MS);
    if (now.getTime() < monday.getTime() + 6 * 3600_000) return;
    if (!(await this.prisma.whatsappChat.count())) return;
    const periodStart = new Date(monday.getTime() - 7 * DAY_MS);
    const weeklyKey = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE }).format(
      periodStart,
    );
    await this.prisma.report.createMany({
      data: [{ periodStart, periodEnd: monday, weeklyKey }],
      skipDuplicates: true,
    });
  }

  // ------------------------------------------------------------ API

  private dto(r: Report): ReportDto {
    return {
      id: r.id,
      periodStart: r.periodStart.toISOString(),
      periodEnd: r.periodEnd.toISOString(),
      status: r.status,
      weekly: !!r.weeklyKey,
      withAi: withAi(r),
      errorMessage: r.errorMessage,
      createdAt: r.createdAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
    };
  }

  async list(): Promise<ReportDto[]> {
    const rows = await this.prisma.report.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => this.dto(r));
  }

  async detail(id: string): Promise<ReportDetailDto> {
    const r = await this.prisma.report.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Laporan tidak ditemukan');
    return {
      ...this.dto(r),
      metrics: r.metrics as ReportMetrics | null,
      narrative: r.narrative as ReportNarrative | null,
    };
  }

  /** Dua belas minggu terakhir dari laporan mingguan, apa adanya seperti saat tiap laporan dibuat. */
  async trend(): Promise<ReportTrendPoint[]> {
    const rows = await this.prisma.report.findMany({
      where: { weeklyKey: { not: null }, status: 'DONE' },
      orderBy: { periodStart: 'desc' },
      take: 12,
    });
    return rows.reverse().flatMap((r) => {
      const m = r.metrics as ReportMetrics | null;
      if (!m) return [];
      const o = m.outreach?.current;
      return [
        {
          reportId: r.id,
          periodStart: r.periodStart.toISOString(),
          activeChats: m.current.activeChats,
          unanswered: m.current.unanswered,
          medianReplyMinutes: m.current.medianReplyMinutes,
          outreach: o
            ? {
                contacted: o.contacted,
                replied: o.replied,
                waiting: o.waiting,
                notReplied: o.notReplied,
              }
            : null,
          staff: (m.outreach?.staff ?? []).map((s) => ({
            userId: s.userId,
            name: s.name,
            contacted: s.contacted,
            replied: s.replied,
            notReplied: s.notReplied,
          })),
        },
      ];
    });
  }

  /** CSV ringkas untuk dibuka di Excel: jangkauan per staf, kecepatan membalas, kirim terjadwal, dan nomor yang perlu dikejar. */
  async exportCsv(user: RequestUser, id: string, meta: RequestMeta) {
    const out = this.csvOf(await this.detail(id));
    await this.audit.log({
      action: 'report.exported',
      actor: user,
      entityType: 'report',
      entityId: id,
      meta,
    });
    return out;
  }

  async exportLiveCsv(user: RequestUser, input: ReportCreateInput, meta: RequestMeta) {
    const out = this.csvOf(await this.live(input));
    await this.audit.log({
      action: 'report.exported',
      actor: user,
      entityType: 'report',
      metadata: { live: true, from: input.from, to: input.to },
      meta,
    });
    return out;
  }

  /** Laporan langsung: dihitung saat dibuka dari data terkini, tanpa AI dan tanpa disimpan. */
  async live(input: ReportCreateInput): Promise<ReportDetailDto> {
    const { periodStart, periodEnd } = this.period(input);
    const now = new Date();
    const metrics = await this.compute(periodStart, periodEnd, now);
    return {
      id: 'live',
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      status: 'DONE',
      weekly: false,
      withAi: false,
      errorMessage: null,
      createdAt: now.toISOString(),
      finishedAt: now.toISOString(),
      metrics,
      narrative: null,
    };
  }

  private period(input: ReportCreateInput) {
    const at = (d: string) => new Date(`${d}T00:00:00+07:00`);
    const periodStart = at(input.from);
    const periodEnd = new Date(at(input.to).getTime() + DAY_MS);
    if (periodStart > new Date())
      throw new BadRequestException('Periode belum dimulai. Pilih tanggal yang sudah lewat.');
    return { periodStart, periodEnd };
  }

  private csvOf(r: ReportDetailDto) {
    const m = r.metrics;
    if (r.status !== 'DONE' || !m) throw new BadRequestException('Laporan belum selesai disusun.');
    const date = (iso: string) =>
      new Intl.DateTimeFormat('id-ID', {
        timeZone: BUSINESS_TIMEZONE,
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso));
    const day = (iso: string) =>
      new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE }).format(new Date(iso));
    const pct = (part: number, whole: number) =>
      whole ? `${Math.round((part / whole) * 100)}%` : '-';
    const n = (v: number | null | undefined) => (v === null || v === undefined ? '-' : String(v));
    const rows: string[][] = [
      [
        'Laporan',
        `${day(r.periodStart)} s.d. ${day(new Date(new Date(r.periodEnd).getTime() - 1).toISOString())}`,
      ],
      [],
    ];

    if (m.outreach) {
      rows.push(
        ['JANGKAUAN NOMOR (balasan dihitung dalam 3 hari)'],
        [
          'Staf',
          'Dihubungi',
          'Membalas',
          'Tingkat balas',
          'Menunggu',
          'Tidak membalas',
          'Membalas setelah 3 hari',
          'Median waktu balas (menit)',
          'Tanpa tindak lanjut',
          'Tindak lanjut 1 kali',
          'Tindak lanjut 2 kali atau lebih',
          'Nomor dicek',
          'Tanpa WhatsApp',
          'Dilewati',
          'Gagal kirim',
        ],
      );
      const line = (name: string, o: NonNullable<ReportMetrics['outreach']>['current']) => [
        csvSafe(name),
        n(o.contacted),
        n(o.replied),
        pct(o.replied, o.replied + o.notReplied),
        n(o.waiting),
        n(o.notReplied),
        n(o.lateReplies),
        n(o.medianReplyMinutes),
        n(o.noFollowUp),
        n(o.followedOnce),
        n(o.followedMore),
        n(o.checked),
        n(o.notOnWhatsapp),
        n(o.skipped),
        n(o.failed),
      ];
      rows.push(
        line('Semua staf', m.outreach.current),
        ...m.outreach.staff.map((s) => line(s.name, s)),
        [],
      );
    }
    if (m.replySpeed) {
      rows.push(
        ['KECEPATAN MEMBALAS PELANGGAN'],
        [
          'Staf',
          'Balasan',
          'Sampai 5 menit',
          '5 menit sampai 1 jam',
          '1 sampai 24 jam',
          'Lebih dari 24 jam',
        ],
      );
      const line = (name: string, x: ReportReplySpeed) => {
        const sum = x.within5 + x.within60 + x.within1440 + x.over1440;
        return [
          csvSafe(name),
          n(sum),
          ...[x.within5, x.within60, x.within1440, x.over1440].map((v) => `${v} (${pct(v, sum)})`),
        ];
      };
      rows.push(
        line('Semua staf', m.replySpeed.total),
        ...m.replySpeed.staff.map((s) => line(s.name, s)),
        [],
      );
    }
    if (m.campaigns?.length) {
      rows.push(
        ['KIRIM TERJADWAL'],
        ['Kiriman', 'Staf', 'Terkirim', 'Membalas', 'Menunggu', 'Tidak membalas', 'Tingkat balas'],
        ...m.campaigns.map((c) => [
          csvSafe(c.name),
          csvSafe(c.staffName),
          n(c.sent),
          n(c.replied),
          n(c.waiting),
          n(c.notReplied),
          pct(c.replied, c.replied + c.notReplied),
        ]),
        [],
      );
    }
    if (m.activity) {
      rows.push(
        ['AKTIVITAS PER HARI (WIB)'],
        ['Tanggal', 'Nomor dihubungi', 'Pesan masuk', 'Pesan keluar'],
        ...m.activity.days.map((d) => [d.day, n(d.contacted), n(d.inbound), n(d.outbound)]),
        [],
        ['PESAN PER JAM (WIB)'],
        ['Jam', 'Pesan masuk', 'Pesan keluar'],
        ...m.activity.hours.inbound.map((v, h) => [
          `${String(h).padStart(2, '0')}.00`,
          n(v),
          n(m.activity!.hours.outbound[h]),
        ]),
        [],
      );
    }
    if (m.outreach?.toFollow?.items.length) {
      rows.push(
        [
          `PERLU DIKEJAR: tidak membalas dan belum ditindaklanjuti (${m.outreach.toFollow.total}, tampil ${m.outreach.toFollow.items.length})`,
        ],
        ['Kontak', 'Staf', 'Dihubungi pertama (WIB)'],
        ...m.outreach.toFollow.items.map((i) => [
          csvSafe(i.contact),
          csvSafe(i.staffName),
          date(i.contactedAt),
        ]),
      );
    }
    return { csv: toCsv(rows[0]!, rows.slice(1)), day: day(r.periodStart) };
  }

  async create(user: RequestUser, input: ReportCreateInput, meta: RequestMeta) {
    const { periodStart, periodEnd } = this.period(input);
    const waiting = await this.prisma.report.findFirst({
      where: { periodStart, periodEnd, status: { in: ['PENDING', 'RUNNING'] } },
    });
    if (waiting) return this.dto(waiting);
    const row = await this.prisma.report.create({
      data: { periodStart, periodEnd, requestedById: user.id },
    });
    await this.audit.log({
      action: 'report.requested',
      actor: user,
      entityType: 'report',
      entityId: row.id,
      metadata: { from: input.from, to: input.to },
      meta,
    });
    if (env().NODE_ENV !== 'test') this.kick();
    return this.dto(row);
  }

  async getSettings(): Promise<ReportSettingsDto> {
    const [aiChatAnalysis, status] = await Promise.all([
      this.settings.getJson<boolean>(AI_SETTING, false),
      this.ai.status(),
    ]);
    return { aiChatAnalysis, aiReady: status.configured };
  }

  async updateSettings(user: RequestUser, aiChatAnalysis: boolean, meta: RequestMeta) {
    await this.settings.set(AI_SETTING, aiChatAnalysis, user.id);
    await this.audit.log({
      action: 'report.settings_updated',
      actor: user,
      entityType: 'system_setting',
      metadata: { aiChatAnalysis },
      meta,
    });
    return this.getSettings();
  }

  /** Penilaian staf atas analisis AI: jumlah benar dan salah, dan chat mana yang sudah dinilai. */
  async accuracy(): Promise<ReportAccuracyDto> {
    const rows = await this.prisma.whatsappChatInsight.findMany({
      where: { verdict: { not: null } },
      select: { chatId: true, verdict: true },
    });
    const verdicts: ReportAccuracyDto['verdicts'] = {};
    for (const r of rows) verdicts[r.chatId] = r.verdict as 'RIGHT' | 'WRONG';
    const right = rows.filter((r) => r.verdict === 'RIGHT').length;
    return { right, wrong: rows.length - right, verdicts };
  }

  async setVerdict(
    user: RequestUser,
    chatId: string,
    verdict: ReportVerdictInput['verdict'],
    meta: RequestMeta,
  ) {
    const { count } = await this.prisma.whatsappChatInsight.updateMany({
      where: { chatId },
      data: { verdict, verdictAt: verdict ? new Date() : null },
    });
    if (!count) throw new NotFoundException('Analisis chat tidak ditemukan.');
    await this.audit.log({
      action: 'report.insight_rated',
      actor: user,
      entityType: 'whatsapp_chat',
      entityId: chatId,
      metadata: { verdict },
      meta,
    });
    return this.accuracy();
  }

  /** Tanya jawab atas laporan tersimpan. Hanya memakai angka dan hasil analisis di laporan itu. */
  async ask(id: string, question: string): Promise<ReportAnswerDto> {
    if (!env().REPORTS_AI_ENABLED)
      throw new ForbiddenException('AI untuk laporan belum dinyalakan di server.');
    const report = await this.prisma.report.findUnique({ where: { id } });
    if (!report) throw new NotFoundException('Laporan tidak ditemukan.');
    if (report.status !== 'DONE' || !report.metrics)
      throw new BadRequestException('Laporan belum selesai disusun.');
    const { facts } = await this.prepare(
      report.metrics as unknown as ReportMetrics,
      report.periodStart,
    );
    const out = await this.ai.askReport(facts, redactPersonalData(question), id);
    return { answer: out.answer, enoughData: out.enoughData };
  }

  /**
   * Biaya AI per laporan dari catatan pemakaian. Panggilan yang tercatat $0 karena harga model belum diisi
   * saat itu diperkirakan dengan harga sekarang dan ditandai.
   */
  async costs(): Promise<ReportCostsDto> {
    const [rows, reports, settings, status] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          reportId: string | null;
          model: string;
          simulated: boolean;
          uncosted: boolean;
          thisMonth: boolean;
          calls: number;
          chats: number;
          promptTokens: number;
          completionTokens: number;
          costUsd: number;
        }>
      >`
        SELECT input->>'reportId' AS "reportId",
               model,
               is_simulation AS simulated,
               cost_usd = 0 AS uncosted,
               created_at >= ${startOfMonth()} AS "thisMonth",
               count(*)::int AS calls,
               (count(*) FILTER (WHERE type = 'CHAT_INSIGHT' AND status = 'SUCCESS'))::int AS chats,
               sum(prompt_tokens)::int AS "promptTokens",
               sum(completion_tokens)::int AS "completionTokens",
               sum(cost_usd)::float8 AS "costUsd"
        FROM ai_interactions
        WHERE type IN ('CHAT_INSIGHT', 'SALES_REPORT', 'REPORT_QA')
        GROUP BY 1, 2, 3, 4, 5`,
      this.prisma.report.findMany({ orderBy: { createdAt: 'desc' }, take: 50 }),
      this.ai.getSettings(),
      this.ai.status(),
    ]);

    const empty = (): ReportCostSum => ({
      calls: 0,
      chats: 0,
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
      estimated: false,
      unpriced: false,
      simulated: false,
    });
    const thisMonth = empty();
    const allTime = empty();
    const perReport = new Map<string, ReportCostSum>(reports.map((r) => [r.id, empty()]));

    for (const row of rows) {
      let cost = row.costUsd;
      let estimated = false;
      let unpriced = false;
      if (!row.simulated && row.uncosted && row.promptTokens + row.completionTokens > 0) {
        // Penyedia sering membalas nama bertanggal (model-2024-07-18), harga diisi untuk nama dasarnya.
        const price =
          settings.pricing[row.model] ??
          settings.pricing[row.model.replace(/-\d{4}-\d{2}-\d{2}$/, '')];
        if (price) {
          cost =
            (row.promptTokens * price.inputPer1M + row.completionTokens * price.outputPer1M) / 1e6;
          estimated = true;
        } else unpriced = true;
      }
      const targets = [
        allTime,
        row.thisMonth ? thisMonth : undefined,
        perReport.get(row.reportId ?? ''),
      ];
      for (const t of targets) {
        if (!t) continue;
        t.calls += row.calls;
        t.chats += row.chats;
        t.promptTokens += row.promptTokens;
        t.completionTokens += row.completionTokens;
        t.costUsd += cost;
        t.estimated ||= estimated;
        t.unpriced ||= unpriced;
        t.simulated ||= row.simulated;
      }
    }

    return {
      model: status.model,
      priceConfigured: status.priceConfigured,
      thisMonth,
      allTime,
      reports: reports.map((r) => {
        const { errorMessage: _, finishedAt: __, ...info } = this.dto(r);
        return { ...info, ...perReport.get(r.id)! };
      }),
    };
  }

  // ------------------------------------------------------------ penyusunan

  /** Semua angka satu periode, dihitung kode dari data chat. AI hanya lewat `analyze` bila diberikan. */
  private async compute(
    from: Date,
    to: Date,
    now: Date,
    analyze?: (c: LoadedConversation[], period: Period) => Promise<ReportMetrics['ai']>,
  ): Promise<ReportMetrics> {
    const asOf = now < to ? now : to;
    const previousFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));
    const current: Period = { from, to, asOf };
    const previous: Period = { from: previousFrom, to: from, asOf: from };
    const since = new Date(
      Math.min(
        previousFrom.getTime(),
        from.getTime() - UNANSWERED_LOOKBACK_MS,
        asOf.getTime() - COLD_LOOKBACK_MS,
      ),
    );
    // Balasan yang datang sesudah periode (sampai batas 3 hari) tetap dibaca agar jangkauan nomor tidak terlalu rendah.
    const until = new Date(Math.min(now.getTime(), to.getTime() + REPLY_WINDOW_MS));
    const conversations = await this.load(since, to, until);

    const ai = analyze
      ? { ...(await analyze(conversations, current)), enabled: true }
      : {
          enabled: false,
          analyzed: 0,
          pending: 0,
          note: 'Analisis isi chat belum dinyalakan, jadi laporan ini hanya berisi angka.',
        };

    const within = (d: Date, p: Period) => ({ gte: p.from, lt: p.to });
    const optOutCount = (p: Period) =>
      this.prisma.doNotContactEntry.count({
        where: { channel: 'PHONE', createdAt: within(p.from, p) },
      });
    const reachOf = async (p: Period) => {
      const [checks, recipients] = await Promise.all([
        this.prisma.whatsappNumberCheck.findMany({
          where: { checkedAt: within(p.from, p) },
          select: { ownerId: true, registered: true },
        }),
        this.prisma.whatsappBroadcastRecipient.findMany({
          where: {
            createdAt: within(p.from, p),
            OR: [
              { status: 'SKIPPED', reason: { in: ['dnc', 'opt_out'] } },
              { status: 'FAILED', reason: { not: 'not_registered' } },
            ],
          },
          select: { status: true, broadcast: { select: { ownerId: true } } },
        }),
      ]);
      return {
        checks,
        blocked: recipients.map((r) => ({
          ownerId: r.broadcast.ownerId,
          kind: r.status === 'SKIPPED' ? ('skipped' as const) : ('failed' as const),
        })),
      };
    };
    const [dnc, optCurrent, optPrevious, sent, failed, reachNow, reachBefore, users, sentTo] =
      await Promise.all([
        this.prisma.doNotContactEntry.findMany({
          where: { channel: 'PHONE' },
          select: { valueNormalized: true },
        }),
        optOutCount(current),
        optOutCount(previous),
        this.prisma.whatsappBroadcastRecipient.count({
          where: { status: 'SENT', sentAt: within(from, current) },
        }),
        this.prisma.whatsappBroadcastRecipient.count({
          where: { status: 'FAILED', createdAt: within(from, current) },
        }),
        reachOf(current),
        reachOf(previous),
        this.prisma.user.findMany({ select: { id: true, name: true } }),
        this.prisma.whatsappBroadcastRecipient.findMany({
          where: { status: 'SENT', sentAt: within(from, current) },
          select: {
            phone: true,
            sentAt: true,
            broadcast: { select: { id: true, name: true, message: true, ownerId: true } },
          },
        }),
      ]);
    const metrics = buildMetrics({
      conversations,
      current,
      previous,
      optedOut: new Set(dnc.map((d) => d.valueNormalized)),
      optOuts: { current: optCurrent, previous: optPrevious },
      broadcast: { sent, failed },
      reach: {
        asOf: until,
        names: new Map(users.map((u) => [u.id, u.name])),
        current: reachNow,
        previous: reachBefore,
        sent: sentTo.flatMap((r) =>
          r.sentAt
            ? [
                {
                  broadcastId: r.broadcast.id,
                  name: r.broadcast.name,
                  message: r.broadcast.message,
                  ownerId: r.broadcast.ownerId,
                  phone: r.phone,
                  sentAt: r.sentAt,
                },
              ]
            : [],
        ),
      },
      ai,
    });
    return metrics;
  }

  private async generate(report: Report, now: Date) {
    try {
      const enabled =
        env().REPORTS_AI_ENABLED && (await this.settings.getJson<boolean>(AI_SETTING, false));
      const metrics = await this.compute(
        report.periodStart,
        report.periodEnd,
        now,
        enabled ? (c, period) => this.analyze(c, period, report.id) : undefined,
      );

      let narrative: ReportNarrative | null = null;
      if (enabled && metrics.current.activeChats > 0) {
        try {
          narrative = await this.narrate(report.id, metrics, report.periodStart);
        } catch (e) {
          metrics.ai.note = `Ringkasan AI tidak tersedia: ${(e as Error).message}`;
        }
      }

      await this.prisma.report.update({
        where: { id: report.id },
        data: {
          status: 'DONE',
          metrics: metrics as unknown as Prisma.InputJsonValue,
          ...(narrative ? { narrative: narrative as unknown as Prisma.InputJsonValue } : {}),
          finishedAt: new Date(),
        },
      });
    } catch (err) {
      this.logger.error(`Laporan ${report.id} gagal: ${(err as Error).message}`);
      await this.prisma.report.update({
        where: { id: report.id },
        data: {
          status: 'FAILED',
          errorMessage: 'Laporan gagal disusun. Coba buat ulang; bila berulang, cek log server.',
          finishedAt: new Date(),
        },
      });
    }
  }

  /**
   * Percakapan per (staf, nomor pelanggan). Nomor yang dihapus dari tampilan tetap ikut, dan nomor yang
   * ditautkan ulang tidak dihitung dobel (pesan yang sama dikenali dari ID WhatsApp-nya).
   */
  private async load(since: Date, to: Date, until: Date): Promise<LoadedConversation[]> {
    // shortcut: seluruh pesan jendela ini dibaca ke memori; agregasi di SQL bila sudah ratusan ribu pesan.
    const [chats, firsts, messages] = await Promise.all([
      this.prisma.whatsappChat.findMany({
        select: {
          id: true,
          chatId: true,
          contactName: true,
          contactPhone: true,
          ownerId: true,
          sessionId: true,
          owner: { select: { name: true } },
          session: { select: { deletedAt: true } },
          insight: true,
          stageEvents: { select: { stage: true, at: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.whatsappMessage.groupBy({
        by: ['chatId'],
        where: { sentAt: { lt: to } },
        _min: { sentAt: true },
      }),
      this.prisma.whatsappMessage.findMany({
        where: { sentAt: { gte: since, lt: until } },
        select: {
          chatId: true,
          externalId: true,
          id: true,
          direction: true,
          status: true,
          body: true,
          sentAt: true,
          media: { select: { filename: true } },
        },
        orderBy: [{ sentAt: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);

    const firstAt = new Map(firsts.map((f) => [f.chatId, f._min.sentAt!]));
    const byChat = new Map<string, typeof messages>();
    for (const m of messages) {
      const list = byChat.get(m.chatId);
      if (list) list.push(m);
      else byChat.set(m.chatId, [m]);
    }
    const groups = new Map<string, typeof chats>();
    for (const c of chats) {
      if (!firstAt.has(c.id)) continue;
      // Kunci memakai staf, bukan nomor staf: sesi lama dari sebelum nomor dicatat tidak punya nomor sama sekali.
      const key = `${c.ownerId}:${c.contactPhone ?? c.chatId}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }

    return [...groups.values()].map((rows) => {
      // Baris yang masih tampil di aplikasi didahulukan agar tautan chatnya bisa dibuka.
      const main = [...rows].reverse().find((r) => !r.session.deletedAt) ?? rows.at(-1)!;
      const seen = new Set<string>();
      const merged = rows
        .flatMap((r) => byChat.get(r.id) ?? [])
        .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
        .filter((m) => {
          const key = m.externalId ?? m.id;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((m) => ({
          direction: m.direction,
          status: m.status,
          // Nama berkas dokumen bisa memuat nama orang: cukup penandanya.
          body: m.media?.filename && m.body === m.media.filename ? '[Lampiran dokumen]' : m.body,
          sentAt: m.sentAt,
        }));
      const insight = rows
        .flatMap((r) => (r.insight ? [r.insight] : []))
        .sort((a, b) => b.analyzedThrough.getTime() - a.analyzedThrough.getTime())[0];
      const name =
        main.contactName ?? (main.contactPhone ? `+${main.contactPhone}` : 'Kontak tanpa nama');
      return {
        chatRowId: main.id,
        contactName: main.contactName,
        ref: {
          chatId: main.id,
          contact: name,
          staffName: main.owner.name,
          openable: !main.session.deletedAt,
        },
        ownerId: main.ownerId,
        phone: main.contactPhone,
        firstAt: new Date(Math.min(...rows.map((r) => firstAt.get(r.id)!.getTime()))),
        messages: merged,
        insight: insight ?? null,
        history: rows.flatMap((r) => r.stageEvents).sort((a, b) => a.at.getTime() - b.at.getTime()),
      };
    });
  }

  /** Teks yang dikirim ke model: tanpa nama kontak, nama staf, nomor, atau email. */
  private transcript(c: LoadedConversation) {
    const names = [c.contactName, c.ref.staffName]
      .flatMap((n) => (n ?? '').split(/\s+/))
      .filter((w) => /^\p{L}{3,}$/u.test(w));
    const hide = names.length
      ? new RegExp(`(?<!\\p{L})(${names.join('|')})(?!\\p{L})`, 'giu')
      : null;
    return c.messages
      .filter((m) => m.status !== 'FAILED')
      .slice(-MAX_TRANSCRIPT_MESSAGES)
      .map((m) => {
        const body = redactPersonalData(m.body);
        const clean = (hide ? body.replace(hide, '[nama]') : body).slice(0, MAX_MESSAGE_CHARS);
        return `${m.direction === 'INBOUND' ? 'PELANGGAN' : 'STAF'}: ${clean}`;
      })
      .join('\n');
  }

  /** Lapis 1: hanya percakapan berbalasan yang punya pesan lebih baru dari analisis terakhirnya. */
  private async analyze(conversations: LoadedConversation[], current: Period, reportId: string) {
    const lastAt = (c: LoadedConversation) => c.messages.at(-1)!.sentAt;
    const due = conversations.filter(
      (c) =>
        activeIn(c, current) &&
        c.messages.some((m) => m.direction === 'INBOUND') &&
        (!c.insight || c.insight.analyzedThrough < lastAt(c)),
    );
    let analyzed = 0;
    let failures = 0;
    let note: string | null = null;
    for (const c of due.slice(0, MAX_CHATS_PER_REPORT)) {
      try {
        const out = await this.ai.analyzeChat(this.transcript(c), c.chatRowId, reportId);
        const row = {
          ...out,
          evidence: redactPersonalData(out.evidence),
          openQuestion: redactPersonalData(out.openQuestion),
          objections: [...new Set(out.objections)],
          analyzedThrough: lastAt(c),
        };
        const changed = c.insight?.stage !== row.stage;
        const event = { stage: row.stage, at: row.analyzedThrough };
        await this.prisma.$transaction([
          this.prisma.whatsappChatInsight.upsert({
            where: { chatId: c.chatRowId },
            create: { chatId: c.chatRowId, ...row },
            update: { ...row, verdict: null, verdictAt: null },
          }),
          ...(changed
            ? [this.prisma.whatsappStageEvent.create({ data: { chatId: c.chatRowId, ...event } })]
            : []),
        ]);
        c.insight = row;
        if (changed) c.history.push(event);
        analyzed++;
        failures = 0;
      } catch (e) {
        // Batas biaya atau AI tidak terpasang: berhenti. Galat sesaat: coba chat berikutnya, menyerah setelah 3.
        const fatal = e instanceof ForbiddenException || e instanceof ServiceUnavailableException;
        if (fatal || ++failures >= 3) {
          note = `Analisis chat berhenti: ${(e as Error).message}`;
          break;
        }
      }
    }
    const pending = due.length - analyzed;
    if (pending && !note) note = `${pending} chat belum dianalisis.`;
    return { analyzed, pending, note };
  }

  /** Lapis 2: angka dan hasil analisis dikirim dengan kode (K1, Staf A), lalu dipetakan balik di sini. */
  /** Patokan 4 minggu dan kesimpulan otomatis, supaya AI membandingkan dengan norma tim dan sejalan dengan yang tampil di halaman. */
  private async context(m: ReportMetrics, from: Date, staffCode: Map<string, string>) {
    const baseline = baselineOf(await this.trend(), from.toISOString());
    const insights = buildInsights({
      outreach: m.outreach ?? null,
      totals: m.current,
      previousTotals: m.previous,
      baseline,
      claims: m.claims.length,
      hours: m.activity?.hours ?? null,
    });
    const hide = (text: string) =>
      [...staffCode].reduce((t, [name, code]) => t.split(name).join(code), text);
    return [
      baseline
        ? `RATA-RATA ${baseline.weeks} MINGGU SEBELUMNYA: tingkat balas ${baseline.replyRate === null ? 'belum cukup sampel' : `${Math.round(baseline.replyRate * 100)}%`}, median waktu balas ${baseline.medianReplyMinutes === null ? 'tidak ada' : `${baseline.medianReplyMinutes} menit`}`
        : 'RATA-RATA MINGGU SEBELUMNYA: belum ada (kurang dari 2 laporan mingguan)',
      'KESIMPULAN OTOMATIS (dihitung kode):',
      ...insights.map((i) => `- ${hide(i.text)}`),
    ];
  }

  private async prepare(m: ReportMetrics, from: Date) {
    const letters = (i: number) =>
      (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') +
      String.fromCharCode(65 + (i % 26));
    const staffNames = [...new Set(m.staff.map((s) => s.name))];
    const staffCode = new Map(staffNames.map((n, i) => [n, `Staf ${letters(i)}`]));
    const customers = new Map<string, ReportChatRef>();
    const codeByChat = new Map<string, string>();
    const customer = ({ chatId, contact, staffName, openable }: ReportChatRef) => {
      let code = codeByChat.get(chatId);
      if (!code) {
        code = `K${codeByChat.size + 1}`;
        codeByChat.set(chatId, code);
        customers.set(code, { chatId, contact, staffName, openable });
      }
      return `${code} (${staffCode.get(staffName) ?? 'Staf ?'})`;
    };
    const hours = (since: string) =>
      Math.round((Date.now() - new Date(since).getTime()) / 3600_000);
    const claimsByStaff = new Map<string, number>();
    for (const c of m.claims)
      claimsByStaff.set(c.staffName, (claimsByStaff.get(c.staffName) ?? 0) + 1);

    const context = await this.context(m, from, staffCode);
    const facts = [
      ...context,
      `ANGKA PERIODE INI: ${JSON.stringify(m.current)}`,
      `ANGKA PERIODE SEBELUMNYA: ${JSON.stringify(m.previous)}`,
      `PERMINTAAN BERHENTI (ini/sebelumnya): ${m.optOuts.current}/${m.optOuts.previous}`,
      `KIRIM TERJADWAL: ${m.broadcast.sent} terkirim, ${m.broadcast.failed} gagal`,
      ...(m.outreach
        ? [
            `JANGKAUAN NOMOR (balasan dihitung dalam 3 hari; waiting = batasnya belum lewat) ini/sebelumnya: ${JSON.stringify(m.outreach.current)} / ${JSON.stringify(m.outreach.previous)}`,
            ...m.outreach.staff.map(
              ({ userId: _, name, ...t }) =>
                `JANGKAUAN ${staffCode.get(name) ?? 'Staf ?'}: ${JSON.stringify(t)}`,
            ),
          ]
        : []),
      ...(m.replySpeed
        ? [
            `SEBARAN WAKTU BALAS (jumlah balasan: sampai 5 menit / 5-60 menit / 1-24 jam / lebih dari 24 jam): ${JSON.stringify(m.replySpeed.total)}`,
            ...m.replySpeed.staff.map(
              ({ userId: _, name, ...t }) =>
                `SEBARAN ${staffCode.get(name) ?? 'Staf ?'}: ${JSON.stringify(t)}`,
            ),
          ]
        : []),
      'PER STAF:',
      ...m.staff.map(({ userId: _, name, ...t }) => `${staffCode.get(name)}: ${JSON.stringify(t)}`),
      `TAHAP PELANGGAN: ${JSON.stringify(m.stages)}`,
      `CORONG (pernah sampai tiap tahap): ${JSON.stringify(m.funnel)}`,
      `KEBERATAN: ${JSON.stringify(m.objections)}`,
      `NADA PELANGGAN (hanya chat yang sudah dibaca ulang): ${JSON.stringify(m.sentiment ?? [])}`,
      'PERTANYAAN PELANGGAN YANG BELUM DIJAWAB:',
      ...(m.openQuestions ?? []).map((q) => `${customer(q)}: ${redactPersonalData(q.question)}`),
      `CHAT DIBACA AI: ${m.ai.analyzed}; BELUM DIBACA: ${m.ai.pending}`,
      'PELANGGAN PRIORITAS:',
      ...m.hot.map(
        (h) =>
          `${customer(h)}: ${h.stage}, minat ${h.interest}. ${redactPersonalData(h.summary)} Saran: ${redactPersonalData(h.nextAction)}`,
      ),
      'BELUM DIBALAS:',
      ...m.unanswered.map((u) => `${customer(u)}: menunggu ${hours(u.waitingSince)} jam`),
      `PROSPEK DINGIN (tidak ada pesan 7 hari atau lebih): ${m.cold?.total ?? 0}`,
      ...(m.cold?.items ?? [])
        .slice(0, 10)
        .map(
          (x) =>
            `${customer(x)}: ${x.stage ?? 'tahap belum diketahui'}, diam ${hours(x.lastAt)} jam`,
        ),
      'PESAN STAF BERISI KLAIM TERLARANG (misalnya menjanjikan profit):',
      ...[...claimsByStaff].map(([name, n]) => `${staffCode.get(name)}: ${n} pesan`),
    ].join('\n');

    const nameOfStaff = new Map([...staffCode].map(([name, code]) => [code, name]));
    const back = (text: string) =>
      text
        .replace(/\bStaf [A-Z]{1,2}\b/g, (code) => nameOfStaff.get(code) ?? code)
        .replace(/\bK\d{1,3}\b/g, (code) => customers.get(code)?.contact ?? code);
    return { facts, back, customers };
  }

  private async narrate(reportId: string, m: ReportMetrics, from: Date): Promise<ReportNarrative> {
    const { facts, back, customers } = await this.prepare(m, from);
    const out = await this.ai.writeSalesReport(facts, reportId);
    const text = (t: string) => back(t.trim());
    const filled = <T>(list: T[], max: number) => list.slice(0, max);
    return {
      summary: back(out.summary),
      highlights: filled(out.highlights, 4).map((h) => ({
        title: text(h.title),
        detail: text(h.detail),
      })),
      problems: filled(out.problems, 5).map((p) => ({
        title: text(p.title),
        detail: text(p.detail),
        severity: p.severity,
      })),
      actions: filled(out.actions, 6).map((a) => ({
        title: back(a.title),
        reason: back(a.reason),
        who: back(a.who),
        priority: a.priority,
        chats: [...new Set(a.refs)].flatMap((r) => customers.get(r.trim()) ?? []),
      })),
      staffNotes: out.staffNotes.map((s) => ({
        staff: back(s.staff),
        strength: text(s.strength),
        improvement: text(s.improvement),
      })),
      customerVoice: text(out.customerVoice),
      decisions: filled(out.decisions, 3).map(text),
      risks: filled(out.risks, 5).map(back),
      dataLimits: filled(out.dataLimits, 4).map(text),
    };
  }
}
