import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@smge/database';
import {
  CONVERSION_EVENT_TYPE_LABELS,
  LEAD_SOURCE_LABELS,
  LEAD_STATUS_LABELS,
  type AnalyticsDrillQuery,
  type AnalyticsQuery,
  type DataSource,
  type MarketingLane,
} from '@smge/shared';
import type { AnalyticsReportDto, FunnelStageDto, ReportDrillDto } from '@smge/types';
import { BUSINESS_TIMEZONE, DRILL_LIMIT, reportRange } from '../common/utils/refs';
import { PrismaService } from '../prisma/prisma.service';
import { percent, ratio } from '../tracking/attribution';

const CLIENT_TYPES = ['LANDING_VISIT', 'CTA_CLICK', 'STORE_CLICK'] as const;
const VERIFIED_TYPES = ['INSTALL_VERIFIED', 'REGISTRATION', 'ACTIVATION'] as const;
const LANES: MarketingLane[] = ['OFFICIAL', 'OUTBOUND'];

type Raw = Prisma.Sql;
const empty = Prisma.empty;

type Outcome = keyof AnalyticsReportDto['tiktok']['outcomes'];
const leadTitle = (l: {
  name: string | null;
  tiktokUsername: string | null;
  phone: string | null;
  email: string | null;
}) => l.name || (l.tiktokUsername && `@${l.tiktokUsername}`) || l.phone || l.email || 'Tanpa nama';

/** Filter prospek dan tugas. Dipakai untuk menghitung angka dan untuk daftar di balik angka itu, supaya keduanya sama. */
function scopes(q: AnalyticsQuery) {
  const { from, to, days } = reportRange(q);
  const withUnassigned = Boolean(q.lane) && q.includeUnassigned === 'true';
  const leadWhere = (lane?: MarketingLane | null): Prisma.LeadWhereInput => {
    const l = lane ?? q.lane;
    return {
      deletedAt: null,
      dataSource: { not: 'SIMULATED' },
      ...(q.staffId ? { ownerId: q.staffId } : {}),
      ...(q.campaignId ? { sourceCampaignId: q.campaignId } : {}),
      ...(q.accountId ? { sourceAccountId: q.accountId } : {}),
      ...(l
        ? {
            OR: [
              { sourceAccount: { lane: l } },
              { sourceAccountId: null, sourceCampaign: { lane: l } },
              // hanya untuk total; angka per jalur (lane diisi) tetap ketat
              ...(withUnassigned && !lane
                ? [{ sourceAccountId: null, sourceCampaignId: null }]
                : []),
            ],
          }
        : {}),
    };
  };
  const taskWhere = (lane?: MarketingLane | null): Prisma.OutreachTaskWhereInput => {
    const l = lane ?? q.lane;
    return {
      ...(q.staffId ? { ownerId: q.staffId } : {}),
      ...(q.campaignId ? { campaignId: q.campaignId } : {}),
      ...(q.accountId ? { tiktokAccountId: q.accountId } : {}),
      ...(l ? { tiktokAccount: { lane: l } } : {}),
    };
  };
  const inRange = { gte: from, lte: to };
  const dm = { ...taskWhere(), channel: 'TIKTOK_DM' as const };
  return {
    from,
    to,
    days,
    inRange,
    withUnassigned,
    leadWhere,
    taskWhere,
    dmCreated: { ...dm, createdAt: inRange },
    dmSent: { ...dm, sentConfirmedAt: inRange },
    dmReplied: { ...dm, repliedAt: inRange },
  };
}

/**
 * Laporan analitik. Prinsip:
 * - Data simulasi tidak dihitung.
 * - Klik/kunjungan = tidak terverifikasi; instal/registrasi/aktivasi hanya dari Conversion API (terverifikasi).
 * - Registrasi yang hanya dikonfirmasi operator dilaporkan terpisah.
 * - Biaya = total biaya campaign yang berjalan dalam periode (biaya belum tersedia per hari).
 */
@Injectable()
export class AnalyticsReportService {
  constructor(private readonly prisma: PrismaService) {}

  async report(q: AnalyticsQuery): Promise<AnalyticsReportDto> {
    const scope = scopes(q);
    const { from, to, inRange, withUnassigned, leadWhere, taskWhere } = scope;
    const model = q.model;

    // ---------- fragmen SQL filter
    /** Filter event klik/kunjungan (campaign langsung pada event). */
    const clientFilter: Raw = Prisma.sql`
      ${q.campaignId ? Prisma.sql`AND ce.campaign_id = ${q.campaignId}::uuid` : empty}
      ${q.accountId ? Prisma.sql`AND ce.tiktok_account_id = ${q.accountId}::uuid` : empty}
      ${q.lane ? Prisma.sql`AND EXISTS (SELECT 1 FROM campaigns c WHERE c.id = ce.campaign_id AND c.lane = ${q.lane}::"MarketingLane")` : empty}`;
    /** Filter event terverifikasi (lewat atribusi model terpilih). */
    const verifiedFilter = (laneOverride?: MarketingLane | null): Raw => {
      const lane = laneOverride ?? q.lane;
      const needAttr = q.campaignId || lane;
      return Prisma.sql`
        ${q.accountId ? Prisma.sql`AND ce.tiktok_account_id = ${q.accountId}::uuid` : empty}
        ${
          needAttr
            ? Prisma.sql`AND EXISTS (
                SELECT 1 FROM campaign_attributions ca JOIN campaigns c ON c.id = ca.campaign_id
                WHERE ca.conversion_event_id = ce.id AND ca.model = ${model}::"AttributionModel"
                ${q.campaignId ? Prisma.sql`AND ca.campaign_id = ${q.campaignId}::uuid` : empty}
                ${lane ? Prisma.sql`AND c.lane = ${lane}::"MarketingLane"` : empty})`
            : empty
        }`;
    };
    const campaignWhere = (lane?: MarketingLane | null): Prisma.CampaignWhereInput => {
      const l = lane ?? q.lane;
      return {
        ...(q.campaignId ? { id: q.campaignId } : {}),
        ...(q.accountId ? { accounts: { some: { tiktokAccountId: q.accountId } } } : {}),
        ...(l ? { lane: l } : {}),
        AND: [
          { OR: [{ startDate: null }, { startDate: { lte: to } }] },
          { OR: [{ endDate: null }, { endDate: { gte: from } }] },
        ],
      };
    };

    // ---------- helper hitung
    const distinctClient = async (types: readonly string[], extra: Raw = empty) => {
      const r = await this.prisma.$queryRaw<[{ n: bigint }]>`
        SELECT count(DISTINCT coalesce(ce.visitor_id, ce.id::text)) AS n FROM conversion_events ce
        WHERE ce.type::text = ANY(${types as string[]}) AND ce.data_source <> 'SIMULATED'
          AND ce.occurred_at >= ${from} AND ce.occurred_at <= ${to} ${clientFilter} ${extra}`;
      return Number(r[0].n);
    };
    const distinctVerified = async (
      type: string,
      lane?: MarketingLane | null,
      extra: Raw = empty,
    ) => {
      const r = await this.prisma.$queryRaw<[{ n: bigint }]>`
        SELECT count(DISTINCT ce.external_user_id) AS n FROM conversion_events ce
        WHERE ce.type::text = ${type} AND ce.is_verified = true AND ce.data_source <> 'SIMULATED'
          AND ce.occurred_at >= ${from} AND ce.occurred_at <= ${to} ${verifiedFilter(lane)} ${extra}`;
      return Number(r[0].n);
    };
    const spendOf = async (lane?: MarketingLane | null) => {
      const rows = await this.prisma.campaign.findMany({
        where: campaignWhere(lane),
        select: { spend: true, spendSource: true },
      });
      return {
        spend: rows.reduce((n, r) => n + Number(r.spend), 0),
        sources: [
          ...new Set(rows.filter((r) => Number(r.spend) > 0).map((r) => r.spendSource)),
        ] as DataSource[],
      };
    };
    // ---------- KPI
    const [
      leads,
      laneLeads,
      contacted,
      replies,
      visitors,
      storeClicks,
      installs,
      regs,
      acts,
      regsOperator,
      spend,
      ai,
    ] = await Promise.all([
      this.prisma.lead.count({ where: { ...leadWhere(), createdAt: inRange } }),
      this.prisma.lead.count({ where: { ...leadWhere(q.lane), createdAt: inRange } }),
      this.prisma.outreachTask.count({ where: { ...taskWhere(), sentConfirmedAt: inRange } }),
      this.prisma.outreachTask.count({ where: { ...taskWhere(), repliedAt: inRange } }),
      distinctClient(CLIENT_TYPES),
      distinctClient(['STORE_CLICK']),
      distinctVerified('INSTALL_VERIFIED'),
      distinctVerified('REGISTRATION'),
      distinctVerified('ACTIVATION'),
      this.prisma.lead.count({
        where: { ...leadWhere(), registeredAt: inRange, registrationVerifiedAt: null },
      }),
      spendOf(),
      this.prisma.aiInteraction.aggregate({
        where: { createdAt: inRange, isSimulation: false },
        _sum: { costUsd: true },
      }),
    ]);

    // ---------- funnel
    const funnelTypes = ['LANDING_VISIT', 'CTA_CLICK', 'STORE_CLICK', ...VERIFIED_TYPES] as const;
    const funnel: FunnelStageDto[] = await Promise.all(
      funnelTypes.map(async (t) => {
        const verified = (VERIFIED_TYPES as readonly string[]).includes(t);
        return {
          type: t,
          label: CONVERSION_EVENT_TYPE_LABELS[t],
          count: verified ? await distinctVerified(t) : await distinctClient([t]),
          verified,
        };
      }),
    );

    // ---------- per jalur
    const lanes = await Promise.all(
      LANES.filter((l) => !q.lane || q.lane === l).map(async (lane) => {
        const [ld, ct, rp, rg, ac, sp] = await Promise.all([
          this.prisma.lead.count({ where: { ...leadWhere(lane), createdAt: inRange } }),
          this.prisma.outreachTask.count({
            where: { ...taskWhere(lane), sentConfirmedAt: inRange },
          }),
          this.prisma.outreachTask.count({ where: { ...taskWhere(lane), repliedAt: inRange } }),
          distinctVerified('REGISTRATION', lane),
          distinctVerified('ACTIVATION', lane),
          spendOf(lane),
        ]);
        return {
          lane,
          leads: ld,
          contacted: ct,
          replies: rp,
          registrations: rg,
          activations: ac,
          spend: sp.spend,
          costPerLead: ratio(sp.spend, ld),
          costPerRegistration: ratio(sp.spend, rg),
        };
      }),
    );

    // ---------- pertumbuhan prospek per hari & jalur
    const growthRows = await this.prisma.$queryRaw<
      Array<{ day: string; lane: string | null; n: bigint }>
    >`
      SELECT to_char(l.created_at AT TIME ZONE 'UTC' AT TIME ZONE ${BUSINESS_TIMEZONE}, 'YYYY-MM-DD') AS day,
             coalesce(a.lane::text, c.lane::text) AS lane, count(*) AS n
      FROM leads l
      LEFT JOIN tiktok_accounts a ON a.id = l.source_account_id
      LEFT JOIN campaigns c ON c.id = l.source_campaign_id
      WHERE l.created_at >= ${from} AND l.created_at <= ${to}
        AND l.deleted_at IS NULL AND l.data_source <> 'SIMULATED'
        ${q.staffId ? Prisma.sql`AND l.owner_id = ${q.staffId}::uuid` : empty}
        ${q.campaignId ? Prisma.sql`AND l.source_campaign_id = ${q.campaignId}::uuid` : empty}
        ${q.accountId ? Prisma.sql`AND l.source_account_id = ${q.accountId}::uuid` : empty}
      GROUP BY 1, 2`;
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE });
    const leadsGrowth = Array.from({ length: scope.days }, (_, i) => {
      const date = fmt.format(new Date(from.getTime() + i * 86_400_000 + 3_600_000));
      const pick = (lane: string | null) =>
        growthRows
          .filter((r) => r.day === date && r.lane === lane)
          .reduce((n, r) => n + Number(r.n), 0);
      return { date, OFFICIAL: pick('OFFICIAL'), OUTBOUND: pick('OUTBOUND'), NONE: pick(null) };
    }).map((d) =>
      q.lane
        ? {
            ...d,
            [q.lane === 'OFFICIAL' ? 'OUTBOUND' : 'OFFICIAL']: 0,
            NONE: withUnassigned ? d.NONE : 0,
          }
        : d,
    );

    // ---------- status prospek (snapshot)
    const statusGroups = await this.prisma.lead.groupBy({
      by: ['status'],
      where: leadWhere(),
      _count: { _all: true },
    });

    // ---------- sumber prospek
    const sourceGroups = await this.prisma.lead.groupBy({
      by: ['source'],
      where: { ...leadWhere(), createdAt: inRange },
      _count: { _all: true },
    });

    // ---------- campaign
    const campaignRows = await this.prisma.campaign.findMany({
      where: { ...campaignWhere(), status: { not: 'ARCHIVED' } },
      select: { id: true, name: true, lane: true, status: true, spend: true, spendSource: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const campaigns = await Promise.all(
      campaignRows.map(async (c) => {
        const cf = Prisma.sql`AND ce.campaign_id = ${c.id}::uuid`;
        const attr = (type: string) => this.prisma.$queryRaw<[{ n: bigint }]>`
          SELECT count(DISTINCT ce.external_user_id) AS n FROM conversion_events ce
          JOIN campaign_attributions ca ON ca.conversion_event_id = ce.id AND ca.model = ${model}::"AttributionModel"
          WHERE ca.campaign_id = ${c.id}::uuid AND ce.type::text = ${type} AND ce.is_verified = true
            AND ce.occurred_at >= ${from} AND ce.occurred_at <= ${to}`;
        const [ld, vis, rg, ac] = await Promise.all([
          this.prisma.lead.count({
            where: {
              ...(q.staffId ? { ownerId: q.staffId } : {}),
              sourceCampaignId: c.id,
              deletedAt: null,
              dataSource: { not: 'SIMULATED' },
              createdAt: inRange,
            },
          }),
          distinctClient(CLIENT_TYPES, cf),
          attr('REGISTRATION'),
          attr('ACTIVATION'),
        ]);
        const spendN = Number(c.spend);
        const registrations = Number(rg[0].n);
        const activations = Number(ac[0].n);
        return {
          id: c.id,
          name: c.name,
          lane: c.lane,
          status: c.status,
          spend: spendN,
          spendSource: c.spendSource,
          leads: ld,
          visitors: vis,
          registrations,
          activations,
          costPerLead: ratio(spendN, ld),
          costPerRegistration: ratio(spendN, registrations),
          costPerActivatedUser: ratio(spendN, activations),
          conversionRate: percent(registrations, vis),
        };
      }),
    );

    // ---------- akun TikTok
    const accountRows = await this.prisma.tikTokAccount.findMany({
      where: {
        ...(q.accountId ? { id: q.accountId } : {}),
        ...(q.staffId ? { ownerId: q.staffId } : {}),
        ...(q.lane ? { lane: q.lane } : {}),
        ...(q.campaignId ? { campaignLinks: { some: { campaignId: q.campaignId } } } : {}),
      },
      select: {
        id: true,
        username: true,
        lane: true,
        status: true,
        followersCount: true,
        followersSource: true,
      },
      orderBy: { followersCount: 'desc' },
    });
    const accounts = await Promise.all(
      accountRows.map(async (a) => {
        const af = Prisma.sql`AND ce.tiktok_account_id = ${a.id}::uuid`;
        const [ld, sent, rp, vis, rg] = await Promise.all([
          this.prisma.lead.count({
            where: {
              ...(q.staffId ? { ownerId: q.staffId } : {}),
              sourceAccountId: a.id,
              deletedAt: null,
              dataSource: { not: 'SIMULATED' },
              createdAt: inRange,
            },
          }),
          this.prisma.outreachTask.count({
            where: { ...taskWhere(), tiktokAccountId: a.id, sentConfirmedAt: inRange },
          }),
          this.prisma.outreachTask.count({
            where: { ...taskWhere(), tiktokAccountId: a.id, repliedAt: inRange },
          }),
          distinctClient(CLIENT_TYPES, af),
          this.prisma.$queryRaw<[{ n: bigint }]>`
            SELECT count(DISTINCT ce.external_user_id) AS n FROM conversion_events ce
            WHERE ce.type = 'REGISTRATION' AND ce.is_verified = true AND ce.tiktok_account_id = ${a.id}::uuid
              AND ce.occurred_at >= ${from} AND ce.occurred_at <= ${to}`,
        ]);
        return {
          id: a.id,
          username: a.username,
          lane: a.lane,
          followers: a.followersCount,
          followersSource: a.followersSource,
          leads: ld,
          messagesSent: sent,
          replies: rp,
          replyRate: percent(rp, sent),
          visitors: vis,
          registrations: Number(rg[0].n),
        };
      }),
    );

    const [outcomeOf, dmSent, dmReplied] = await Promise.all([
      this.dmOutcomes(scope.dmCreated),
      this.prisma.outreachTask.count({ where: scope.dmSent }),
      this.prisma.outreachTask.count({ where: scope.dmReplied }),
    ]);
    const outcomes = { browser: 0, manual: 0, pending: 0, unverified: 0, failed: 0, cancelled: 0 };
    for (const o of outcomeOf.values()) outcomes[o]++;
    const tiktok = {
      accountsTotal: accountRows.length,
      accountsActive: accountRows.filter((a) => a.status === 'ACTIVE').length,
      tasksCreated: outcomeOf.size,
      sent: dmSent,
      replied: dmReplied,
      outcomes,
    };

    // ---------- produktivitas operator
    const users = await this.prisma.user.findMany({
      where: {
        ...(q.staffId ? { id: q.staffId } : {}),
        status: 'ACTIVE',
        role: { code: { in: ['SUPER_ADMIN', 'ADMIN', 'MARKETING_OPERATOR'] } },
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const operators = (
      await Promise.all(
        users.map(async (u) => {
          const base = { operatorId: u.id, ...taskWhere() };
          const [assigned, created, sent, rp, done, regOut] = await Promise.all([
            this.prisma.lead.count({
              where: { operatorId: u.id, ...leadWhere() },
            }),
            this.prisma.outreachTask.count({ where: { ...base, createdAt: inRange } }),
            this.prisma.outreachTask.count({ where: { ...base, sentConfirmedAt: inRange } }),
            this.prisma.outreachTask.count({ where: { ...base, repliedAt: inRange } }),
            this.prisma.outreachTask.count({ where: { ...base, completedAt: inRange } }),
            this.prisma.outreachTask.count({
              where: { ...base, completedAt: inRange, outcome: 'REGISTERED' },
            }),
          ]);
          return {
            id: u.id,
            name: u.name,
            leadsAssigned: assigned,
            tasksCreated: created,
            messagesSent: sent,
            replies: rp,
            tasksCompleted: done,
            registeredOutcomes: regOut,
          };
        }),
      )
    ).filter((o) => o.leadsAssigned + o.tasksCreated + o.messagesSent > 0);

    return {
      range: { days: scope.days, from: from.toISOString(), to: to.toISOString(), model },
      kpis: {
        leads,
        contacted,
        replies,
        visitors,
        storeClicks,
        installsVerified: installs,
        registrationsVerified: regs,
        registrationsOperator: regsOperator,
        activationsVerified: acts,
        conversionRate: percent(regs, visitors),
        spend: spend.spend,
        spendSources: spend.sources,
        // prospek manual tidak memakai biaya campaign, jadi tidak ikut membagi
        costPerLead: ratio(spend.spend, withUnassigned ? laneLeads : leads),
        costPerRegistration: ratio(spend.spend, regs),
        costPerActivatedUser: ratio(spend.spend, acts),
        aiCostUsd: Number(ai._sum.costUsd ?? 0),
      },
      funnel,
      lanes,
      leadsGrowth,
      leadStatus: statusGroups
        .map((g) => ({ status: g.status, count: g._count._all }))
        .sort((a, b) => b.count - a.count),
      leadSources: sourceGroups
        .map((g) => ({ source: g.source, count: g._count._all }))
        .sort((a, b) => b.count - a.count),
      tiktok,
      campaigns,
      accounts,
      operators,
    };
  }

  /** Daftar di balik satu angka pada tab Prospek atau TikTok. */
  async detail(q: AnalyticsDrillQuery): Promise<ReportDrillDto> {
    const s = scopes(q);
    const leads = async (where: Prisma.LeadWhereInput) => {
      const [total, rows] = await Promise.all([
        this.prisma.lead.count({ where }),
        this.prisma.lead.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: DRILL_LIMIT,
          select: {
            id: true,
            name: true,
            tiktokUsername: true,
            phone: true,
            email: true,
            status: true,
            source: true,
            createdAt: true,
            owner: { select: { name: true } },
          },
        }),
      ]);
      return {
        total,
        items: rows.map((l) => ({
          id: l.id,
          title: leadTitle(l),
          detail: [LEAD_STATUS_LABELS[l.status], LEAD_SOURCE_LABELS[l.source], l.owner?.name]
            .filter(Boolean)
            .join(', '),
          at: l.createdAt.toISOString(),
          atLabel: 'Masuk',
          href: `/leads/${l.id}`,
        })),
      };
    };
    const tasks = async (
      where: Prisma.OutreachTaskWhereInput,
      field: 'createdAt' | 'sentConfirmedAt' | 'repliedAt',
      atLabel: string,
    ) => {
      const [total, rows] = await Promise.all([
        this.prisma.outreachTask.count({ where }),
        this.prisma.outreachTask.findMany({
          where,
          orderBy: { [field]: 'desc' },
          take: DRILL_LIMIT,
          select: {
            id: true,
            createdAt: true,
            sentConfirmedAt: true,
            repliedAt: true,
            tiktokAccountId: true,
            tiktokAccount: { select: { username: true } },
            owner: { select: { name: true } },
            lead: { select: { name: true, tiktokUsername: true, phone: true, email: true } },
          },
        }),
      ]);
      return {
        total,
        items: rows.map((t) => ({
          id: t.id,
          title: leadTitle(t.lead),
          detail: [`dari @${t.tiktokAccount.username}`, t.owner?.name].filter(Boolean).join(', '),
          at: t[field]?.toISOString() ?? null,
          atLabel,
          href: `/outbound?account=${t.tiktokAccountId}&tab=tasks&task=${t.id}`,
        })),
      };
    };

    switch (q.metric) {
      case 'leads':
        return leads({ ...s.leadWhere(), createdAt: s.inRange });
      case 'source':
        return leads({
          ...s.leadWhere(),
          createdAt: s.inRange,
          source: oneOf(q.value, LEAD_SOURCE_LABELS),
        });
      case 'status':
        return leads({ ...s.leadWhere(), status: oneOf(q.value, LEAD_STATUS_LABELS) });
      case 'tasks':
        return tasks(s.dmCreated, 'createdAt', 'Dibuat');
      case 'sent':
        return tasks(s.dmSent, 'sentConfirmedAt', 'Terkirim');
      case 'replied':
        return tasks(s.dmReplied, 'repliedAt', 'Balasan dicatat');
      case 'outcome': {
        const ids = [...(await this.dmOutcomes(s.dmCreated))]
          .filter(([, outcome]) => outcome === q.value)
          .map(([id]) => id);
        return tasks({ id: { in: ids } }, 'createdAt', 'Dibuat');
      }
    }
  }

  /** Hasil kirim tiap tugas DM; satu tugas masuk tepat satu kelompok. */
  private async dmOutcomes(where: Prisma.OutreachTaskWhereInput) {
    const tasks = await this.prisma.outreachTask.findMany({
      where,
      select: {
        id: true,
        status: true,
        sentConfirmedAt: true,
        browserDelivery: { select: { status: true } },
      },
    });
    // Status tugas berubah setelah dibalas atau di-follow-up; cara kirimnya dibaca dari catatan kirim pertama.
    const sentIds = tasks.filter((t) => t.sentConfirmedAt).map((t) => t.id);
    const firstSends = sentIds.length
      ? await this.prisma.$queryRaw<Array<{ taskId: string; byBrowser: boolean }>>`
          SELECT DISTINCT ON (metadata->>'taskId')
                 metadata->>'taskId' AS "taskId",
                 (metadata->>'deliveryId' IS NOT NULL
                  AND coalesce(metadata->>'evidence', '') NOT LIKE 'Operator memeriksa%') AS "byBrowser"
          FROM lead_activities
          WHERE type = 'MESSAGE_SENT' AND metadata->>'taskId' = ANY(${sentIds})
          ORDER BY metadata->>'taskId', created_at`
      : [];
    const byBrowser = new Set(firstSends.filter((s) => s.byBrowser).map((s) => s.taskId));
    return new Map<string, Outcome>(
      tasks.map((t) => {
        const delivery = t.browserDelivery?.status;
        if (t.sentConfirmedAt) return [t.id, byBrowser.has(t.id) ? 'browser' : 'manual'];
        if (t.status === 'CANCELLED' || t.status === 'COMPLETED') return [t.id, 'cancelled'];
        if (delivery === 'UNVERIFIED') return [t.id, 'unverified'];
        if (delivery === 'FAILED') return [t.id, 'failed'];
        return [t.id, 'pending'];
      }),
    );
  }
}

function oneOf<T extends string>(value: string | undefined, labels: Record<T, string>): T {
  if (!value || !Object.hasOwn(labels, value)) throw new BadRequestException('Nilai tidak dikenal');
  return value as T;
}
