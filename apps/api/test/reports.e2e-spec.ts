import { INestApplication } from '@nestjs/common';
import { redactPersonalData } from '@smge/shared';
import type { ReportMetrics } from '@smge/types';
import type { LlmProvider, LlmRequest, LlmResponse } from '../src/ai/providers/llm-provider';
import type { PrismaService } from '../src/prisma/prisma.service';
import { env } from '../src/config/env';
import { SettingsService } from '../src/common/settings.service';
import { ReportsService } from '../src/reports/reports.service';
import { createTestApp, loginAs, resetDatabase, Session, TEST_USERS } from './utils';

class FakeProvider implements LlmProvider {
  readonly name = 'openai' as const;
  readonly simulated = false;
  readonly defaultModel = 'model-uji';
  requests: LlmRequest[] = [];
  fail = false;
  stage = 'SIAP_DAFTAR';
  /** Jawaban pengganti untuk ringkasan dan tanya laporan, dipakai berurutan */
  replies: object[] = [];

  async complete(req: LlmRequest): Promise<LlmResponse> {
    this.requests.push(req);
    if (this.fail) throw new Error('mati');
    const scripted = req.schemaName === 'chat_insight' ? undefined : this.replies.shift();
    const out = scripted
      ? scripted
      : req.schemaName === 'report_qa'
        ? { answer: 'Staf A punya satu pelanggan siap daftar.', enoughData: true }
        : req.schemaName === 'chat_insight'
          ? {
              stage: this.stage,
              interest: 'HIGH',
              objections: ['HARGA'],
              summary: 'Bertanya cara daftar.',
              nextAction: 'Kirim tautan daftar.',
              evidence: 'Cara daftar gimana? WA saya 0812 3456 7890',
              sentiment: 'POSITIF',
              openQuestion: 'Cara daftar gimana? Hubungi 0812 3456 7890',
            }
          : {
              summary: 'Staf A punya pelanggan siap daftar, yaitu K1.',
              highlights: [{ title: 'Pelanggan siap daftar', detail: 'K1 sudah siap daftar.' }],
              problems: [
                { title: 'Balasan staf lambat', detail: 'Staf A menunggu.', severity: 'TINGGI' },
              ],
              actions: [
                {
                  title: 'Hubungi K1',
                  reason: 'Sudah siap daftar',
                  who: 'Staf A',
                  refs: ['K1'],
                  priority: 'SEGERA',
                },
              ],
              staffNotes: [
                { staff: 'Staf A', strength: 'Jangkauan luas.', improvement: 'Balas lebih cepat.' },
              ],
              customerVoice: 'K1 menanyakan cara daftar dan bernada positif.',
              decisions: ['Putuskan jadwal kirim ulang.'],
              risks: [],
              dataLimits: ['Sampel kecil.'],
            };
    return {
      content: JSON.stringify(out),
      // OpenAI membalas nama bertanggal, bukan nama yang dikonfigurasi.
      model: `${req.model}-2024-07-18`,
      promptTokens: 100,
      completionTokens: 20,
    };
  }
}

/** Senin 9 Nov 2026 07.00 WIB: laporan mingguan mencakup Senin 2 s.d. Minggu 8 Nov. */
const MONDAY = new Date('2026-11-09T07:00:00+07:00');
const at = (s: string) => new Date(`${s}+07:00`);

describe('Laporan untuk atasan (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let reports: ReportsService;
  let root: Session;
  let operatorId: string;
  const fake = new FakeProvider();

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp({ llm: fake }));
    reports = app.get(ReportsService);
  });
  beforeEach(async () => {
    await resetDatabase(prisma);
    fake.requests = [];
    fake.fail = false;
    fake.replies = [];
    fake.stage = 'SIAP_DAFTAR';
    root = await loginAs(app, 'SUPER_ADMIN');
    operatorId = (
      await prisma.user.findUniqueOrThrow({ where: { email: TEST_USERS.MARKETING_OPERATOR } })
    ).id;
  });
  afterAll(() => app.close());

  let seq = 0;
  type Msg = [dir: 'INBOUND' | 'OUTBOUND', when: string, body: string, externalId?: string];
  const session = (name: string, extra: object = {}) =>
    prisma.wahaSession.create({
      data: { userId: operatorId, sessionName: name, ownPhone: '628111222333', ...extra },
    });
  const chat = (sessionId: string, phone: string, name: string, messages: Msg[]) =>
    prisma.whatsappChat.create({
      data: {
        sessionId,
        ownerId: operatorId,
        chatId: `${phone}@c.us`,
        contactPhone: phone,
        contactName: name,
        messages: {
          create: messages.map(([direction, when, body, externalId]) => ({
            direction,
            status: direction === 'INBOUND' ? 'RECEIVED' : 'SENT',
            body,
            sentAt: at(when),
            externalId: externalId ?? `M${++seq}`,
          })),
        },
      },
    });

  /** Budi: tanya lalu dibalas 10 menit. Sari: belum dibalas. Tono: hanya dikirimi. Plus salinan Budi di slot lama. */
  async function seed() {
    const live = await session('s1');
    // Sesi lama dari sebelum nomor staf dicatat: tanpa nomor, tetapi pesannya sama dengan sesi baru.
    const old = await session('s0~lama', { deletedAt: at('2026-11-01T00:00:00'), ownPhone: null });
    const budi: Msg[] = [
      ['INBOUND', '2026-11-03T09:00:00', 'Halo, saya Budi. Nomor saya 0812 3456 7890', 'B1'],
      ['OUTBOUND', '2026-11-03T09:10:00', 'Halo Budi, dijamin profit 30% kak', 'B2'],
    ];
    await chat(old.id, '6281234567890', 'Budi Santoso', budi);
    await chat(live.id, '6281234567890', 'Budi Santoso', budi);
    await chat(live.id, '6281300000000', 'Sari', [
      ['INBOUND', '2026-11-05T10:00:00', 'Berapa harganya? email saya sari@contoh.id'],
    ]);
    await chat(live.id, '6281400000000', 'Tono', [['OUTBOUND', '2026-11-04T10:00:00', 'Halo kak']]);
    await prisma.doNotContactEntry.create({
      data: {
        channel: 'PHONE',
        valueNormalized: '628999',
        createdAt: at('2026-11-06T00:00:00'),
      },
    });
  }

  const weekly = async () => {
    await reports.tick(MONDAY);
    const list = (await root.agent.get('/api/reports').expect(200)).body;
    return (await root.agent.get(`/api/reports/${list[0].id}`).expect(200)).body;
  };
  const enableAi = () =>
    root.agent
      .put('/api/reports/settings')
      .set('x-csrf-token', root.csrf)
      .send({ aiChatAnalysis: true })
      .expect(200);

  const WEEK = { from: '2026-11-02', to: '2026-11-08' };
  /** Laporan dari tombol Buat laporan: satu-satunya yang boleh memakai AI. */
  const clicked = async () => {
    const made = await root.agent
      .post('/api/reports')
      .set('x-csrf-token', root.csrf)
      .send(WEEK)
      .expect(201);
    await reports.tick(MONDAY);
    return (await root.agent.get(`/api/reports/${made.body.id}`).expect(200)).body;
  };

  it('laporan mingguan dibuat mulai Senin 06.00 WIB, sekali saja, dan angkanya tidak dobel', async () => {
    await seed();
    await reports.tick(at('2026-11-09T05:59:00'));
    // Minggu sebelumnya (26 Okt) memang sudah jatuh tempo sebelum jam itu.
    expect(await prisma.report.count({ where: { weeklyKey: '2026-11-02' } })).toBe(0);
    await prisma.report.deleteMany();

    const r = await weekly();
    await reports.tick(MONDAY);
    expect(await prisma.report.count()).toBe(1);
    expect(r).toMatchObject({ status: 'DONE', weekly: true, narrative: null });
    expect(r.periodStart).toBe(at('2026-11-02T00:00:00').toISOString());
    expect(r.metrics.current).toEqual({
      activeChats: 3,
      newChats: 3,
      inbound: 2,
      outbound: 2,
      unanswered: 1,
      medianReplyMinutes: 10,
    });
    expect(r.metrics.optOuts).toEqual({ current: 1, previous: 0 });
    expect(r.metrics.unanswered).toMatchObject([{ contact: 'Sari', openable: true }]);
    expect(r.metrics.claims).toHaveLength(1);
    expect(r.metrics.claims[0]).toMatchObject({ contact: 'Budi Santoso' });
    // Tanpa balasan pelanggan = BARU, tanpa AI.
    expect(r.metrics.stages).toEqual([{ stage: 'BARU', count: 1 }]);
    expect(r.metrics.ai.note).toContain('belum dinyalakan');
    expect(r).toMatchObject({ withAi: false, metrics: { ai: { enabled: false } } });
    expect(fake.requests).toHaveLength(0);
    // Hanya Tono yang dihubungi duluan oleh staf; Budi dan Sari yang menghubungi lebih dulu.
    expect(r.metrics.outreach.current).toMatchObject({ contacted: 1, replied: 0, notReplied: 1 });
    // Budi dibalas 10 menit: satu-satunya balasan staf pada periode.
    expect(r.metrics.replySpeed.total).toEqual({
      within5: 0,
      within60: 1,
      within1440: 0,
      over1440: 0,
    });
    expect(r.metrics.replySpeed.staff).toMatchObject([{ userId: operatorId, within60: 1 }]);
    // Tono dikirimi sekali dan tidak pernah ditindaklanjuti.
    expect(r.metrics.outreach.current).toMatchObject({ noFollowUp: 1, followedOnce: 0 });
  });

  it('jangkauan nomor: dibalas dalam 3 hari, menunggu, tanpa WhatsApp, dan dilewati dihitung per staf', async () => {
    const live = await session('s1');
    await chat(live.id, '6281500000001', 'Dewi', [
      ['OUTBOUND', '2026-11-03T09:00:00', 'Halo Dewi'],
      ['INBOUND', '2026-11-03T11:00:00', 'Ya, kenapa?'],
    ]);
    await chat(live.id, '6281500000002', 'Eko', [
      ['OUTBOUND', '2026-11-02T09:00:00', 'Halo Eko'],
      ['INBOUND', '2026-11-08T09:00:00', 'Baru lihat'],
    ]);
    await chat(live.id, '6281500000003', 'Fani', [
      ['OUTBOUND', '2026-11-08T22:00:00', 'Halo Fani'],
    ]);
    await prisma.whatsappNumberCheck.createMany({
      data: [
        {
          ownerId: operatorId,
          phone: '6281600000001',
          registered: false,
          checkedAt: at('2026-11-05T10:00:00'),
        },
        {
          ownerId: operatorId,
          phone: '6281600000002',
          registered: true,
          checkedAt: at('2026-11-05T10:00:00'),
        },
        {
          ownerId: operatorId,
          phone: '6281600000003',
          registered: false,
          checkedAt: at('2026-10-20T10:00:00'),
        },
      ],
    });
    const b = await prisma.whatsappBroadcast.create({
      data: {
        ownerId: operatorId,
        sessionId: live.id,
        name: 'Uji',
        message: 'Halo',
        consentConfirmedAt: at('2026-11-04T00:00:00'),
        createdAt: at('2026-11-04T00:00:00'),
      },
    });
    const recipient = (phone: string, status: 'SKIPPED' | 'FAILED', reason: string) => ({
      broadcastId: b.id,
      phone,
      status,
      reason,
      createdAt: at('2026-11-04T00:00:00'),
    });
    await prisma.whatsappBroadcastRecipient.createMany({
      data: [
        recipient('6281700000001', 'SKIPPED', 'dnc'),
        recipient('6281700000002', 'SKIPPED', 'cancelled'),
        recipient('6281700000003', 'FAILED', 'send_failed:timeout'),
        recipient('6281700000004', 'FAILED', 'not_registered'),
      ],
    });
    await prisma.whatsappBroadcastRecipient.createMany({
      data: [
        {
          ...recipient('6281500000001', 'SKIPPED', ''),
          status: 'SENT',
          reason: null,
          sentAt: at('2026-11-03T09:00:00'),
        },
        {
          ...recipient('6281500000003', 'SKIPPED', ''),
          status: 'SENT',
          reason: null,
          sentAt: at('2026-11-08T22:00:00'),
        },
      ],
    });

    const r = await weekly();
    const o = r.metrics.outreach;
    // Fani dikirimi 9 jam sebelum laporan dibuat: batas 3 harinya belum lewat.
    expect(o.current).toMatchObject({
      contacted: 3,
      replied: 1,
      waiting: 1,
      notReplied: 1,
      lateReplies: 1,
      medianReplyMinutes: 120,
      checked: 2,
      notOnWhatsapp: 1,
      skipped: 1,
      failed: 1,
    });
    expect(o.staff).toHaveLength(1);
    expect(r.metrics.campaigns).toEqual([
      expect.objectContaining({
        name: 'Uji',
        staffName: expect.any(String),
        sent: 2,
        replied: 1,
        waiting: 1,
        notReplied: 0,
      }),
    ]);
    expect(o.staff[0]).toMatchObject({ userId: operatorId, contacted: 3, replied: 1 });
  });

  it('laporan periode lama membaca balasan yang datang setelah periode, sampai batas 3 hari', async () => {
    const live = await session('s1');
    await chat(live.id, '6281800000001', 'Gina', [
      ['OUTBOUND', '2026-11-08T20:00:00', 'Halo Gina'],
      ['INBOUND', '2026-11-10T10:00:00', 'Halo juga'],
    ]);
    await chat(live.id, '6281800000002', 'Hadi', [
      ['OUTBOUND', '2026-11-08T20:00:00', 'Halo Hadi'],
      ['INBOUND', '2026-11-11T22:00:00', 'Telat sedikit'],
    ]);
    await prisma.report.create({
      data: { periodStart: at('2026-11-02T00:00:00'), periodEnd: at('2026-11-09T00:00:00') },
    });
    await reports.tick(at('2026-11-20T07:00:00'));
    const row = await prisma.report.findFirstOrThrow({ where: { weeklyKey: null } });
    const o = (row.metrics as unknown as ReportMetrics).outreach!.current;
    // Gina membalas 14 jam setelah periode berakhir dan terhitung; Hadi membalas 3 hari 2 jam kemudian: terlambat.
    expect(o).toMatchObject({
      contacted: 2,
      replied: 1,
      waiting: 0,
      notReplied: 1,
      lateReplies: 1,
    });
  });

  it('daftar perlu dihubungi lagi, tren mingguan, dan ekspor CSV', async () => {
    const live = await session('s1');
    await chat(live.id, '6281900000001', '=HYPERLINK("http://x")', [
      ['OUTBOUND', '2026-11-03T09:00:00', 'Halo'],
    ]);
    await chat(live.id, '6281900000002', 'Intan', [
      ['OUTBOUND', '2026-11-03T09:00:00', 'Halo'],
      ['OUTBOUND', '2026-11-03T20:00:00', 'Halo lagi'],
    ]);
    await chat(live.id, '6281900000003', 'Joko', [
      ['OUTBOUND', '2026-11-03T09:00:00', 'Halo'],
      ['INBOUND', '2026-11-03T10:00:00', 'Ya'],
    ]);
    const r = await weekly();
    const toFollow = r.metrics.outreach.toFollow;
    // Hanya yang tidak membalas dan tidak pernah ditindaklanjuti; Intan sudah dihubungi lagi sekali.
    expect(toFollow.total).toBe(1);
    expect(toFollow.items[0]).toMatchObject({ contact: '=HYPERLINK("http://x")', openable: true });
    expect(r.metrics.outreach.current).toMatchObject({
      noFollowUp: 1,
      followedOnce: 1,
      replied: 1,
    });

    // Ritme harian dan per jam cocok dengan angka utama; hari tanpa pesan tetap ada.
    const { days, hours } = r.metrics.activity;
    const sum = (rows: Array<Record<string, number>>, k: string) =>
      rows.reduce((t, x) => t + x[k]!, 0);
    expect(days).toHaveLength(7);
    expect(sum(days, 'inbound')).toBe(r.metrics.current.inbound);
    expect(sum(days, 'outbound')).toBe(r.metrics.current.outbound);
    expect(sum(days, 'contacted')).toBe(r.metrics.outreach.current.contacted);
    expect(hours.inbound.reduce((t: number, v: number) => t + v, 0)).toBe(
      r.metrics.current.inbound,
    );
    expect(hours.outbound.reduce((t: number, v: number) => t + v, 0)).toBe(
      r.metrics.current.outbound,
    );
    const trend = (await root.agent.get('/api/reports/trend').expect(200)).body;
    expect(trend).toHaveLength(1);
    expect(trend[0]).toMatchObject({
      reportId: r.id,
      outreach: { contacted: 3, replied: 1, notReplied: 2 },
      staff: [{ userId: operatorId, contacted: 3 }],
    });

    const res = await root.agent.get(`/api/reports/${r.id}/export`).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('laporan-2026-11-02.csv');
    expect(res.text).toContain('JANGKAUAN NOMOR');
    expect(res.text).toContain('PERLU DIHUBUNGI LAGI');
    expect(res.text).toContain('AKTIVITAS PER HARI');
    expect(res.text).toContain('PESAN PER JAM');
    // Nama yang diawali rumus diberi tanda kutip agar Excel tidak menjalankannya.
    expect(res.text).toContain(`'=HYPERLINK`);
    expect(res.text).not.toMatch(/(^|,)"?=HYPERLINK/m);
    expect(await prisma.auditLog.count({ where: { action: 'report.exported' } })).toBe(1);
  });

  it('laporan langsung: muncul tanpa tombol, angkanya sama dengan laporan tersimpan, tanpa AI dan tanpa menyimpan', async () => {
    await seed();
    await enableAi();
    const query = '?from=2026-11-02&to=2026-11-08';
    const live = (await root.agent.get(`/api/reports/live${query}`).expect(200)).body;
    expect(await prisma.report.count()).toBe(0);
    expect(fake.requests).toHaveLength(0);
    expect(live).toMatchObject({ id: 'live', status: 'DONE', narrative: null });
    expect(live.metrics.ai.note).toContain('belum dinyalakan');

    const saved = await weekly();
    expect(live.metrics.current).toEqual(saved.metrics.current);
    expect(live.metrics.outreach.current).toEqual(saved.metrics.outreach.current);
    expect(live.metrics.replySpeed).toEqual(saved.metrics.replySpeed);

    const csv = await root.agent.get(`/api/reports/live/export${query}`).expect(200);
    expect(csv.text).toContain('JANGKAUAN NOMOR');
    expect(csv.headers['content-disposition']).toContain('laporan-2026-11-02.csv');
    await root.agent.get('/api/reports/live?from=2026-11-08&to=2026-11-02').expect(400);
    await root.agent.get('/api/reports/live').expect(400);
    await root.agent.get('/api/reports/live?from=2099-01-01&to=2099-01-07').expect(400);
  });

  it('pesan kirim terjadwal tidak dihitung sebagai balasan staf', async () => {
    const old = await session('s0~lama', { deletedAt: at('2026-11-01T00:00:00'), ownPhone: null });
    const live = await session('s1');
    const rina: Msg[] = [
      ['INBOUND', '2026-11-03T09:00:00', 'Mau tanya dong', 'R1'],
      ['OUTBOUND', '2026-11-03T14:00:00', 'Promo minggu ini kak', 'R2'],
    ];
    // Salinan hasil sinkron riwayat di slot lama tidak punya clientMessageId.
    await chat(old.id, '6281500000001', 'Rina', rina);
    const current = await chat(live.id, '6281500000001', 'Rina', rina);
    await chat(live.id, '6281500000002', 'Wawan', [
      ['INBOUND', '2026-11-03T09:00:00', 'Cara daftar?', 'W1'],
      ['OUTBOUND', '2026-11-03T10:00:00', '', 'W2'],
      ['OUTBOUND', '2026-11-03T11:00:00', 'Begini caranya kak', 'W3'],
    ]);
    await chat(live.id, '6281500000003', 'Lia', [
      ['INBOUND', '2026-11-03T09:00:00', 'Halo', 'L1'],
      ['OUTBOUND', '2026-11-03T09:03:00', 'Halo kak', 'L2'],
    ]);
    const hex = '0123456789abcdef0123456789abcdef';
    const sentAs = (externalId: string, clientMessageId: string, where: object = {}) =>
      prisma.whatsappMessage.updateMany({
        where: { externalId, ...where },
        data: { clientMessageId },
      });
    await sentAs('R2', `bc${hex}`, { chatId: current.id });
    await sentAs('W2', `bv${hex}`);
    // ID balasan manual berupa UUID, yang kebetulan boleh berawalan "bc".
    await sentAs('L2', 'bc123456-89ab-4cde-8f01-23456789abcd');

    const { metrics } = (
      await root.agent.get('/api/reports/live?from=2026-11-02&to=2026-11-15').expect(200)
    ).body;
    expect(metrics.current).toMatchObject({ outbound: 4, unanswered: 1, medianReplyMinutes: 62 });
    expect(metrics.unanswered).toMatchObject([
      { contact: 'Rina', waitingSince: at('2026-11-03T09:00:00').toISOString() },
    ]);
    expect(metrics.replySpeed.total).toEqual({
      within5: 1,
      within60: 0,
      within1440: 1,
      over1440: 0,
    });
    const silent = Object.fromEntries(
      metrics.cold.items.map((i: { contact: string; silent: string }) => [i.contact, i.silent]),
    );
    expect(silent).toEqual({ Rina: 'STAF', Wawan: 'PELANGGAN', Lia: 'PELANGGAN' });
  });

  it('hanya Super Admin yang boleh membuka, membuat, dan mengubah pengaturan laporan', async () => {
    for (const role of ['ADMIN', 'MARKETING_OPERATOR', 'VIEWER'] as const) {
      const s = await loginAs(app, role);
      await s.agent.get('/api/reports').expect(403);
      await s.agent.get('/api/reports/settings').expect(403);
      await s.agent.get('/api/reports/costs').expect(403);
      await s.agent.get('/api/reports/trend').expect(403);
      await s.agent.get('/api/reports/live?from=2026-11-02&to=2026-11-08').expect(403);
      await s.agent.get('/api/reports/live/export?from=2026-11-02&to=2026-11-08').expect(403);
      await s.agent.get('/api/reports/5a6e4f2a-0f4b-4c55-9d6a-1d2f3a4b5c6d/export').expect(403);
      await s.agent
        .post('/api/reports')
        .set('x-csrf-token', s.csrf)
        .send({ from: '2026-11-02', to: '2026-11-08' })
        .expect(403);
    }
    const post = (body: object) =>
      root.agent.post('/api/reports').set('x-csrf-token', root.csrf).send(body);
    await post({ from: '2026-11-08', to: '2026-11-02' }).expect(400);
    await post({ from: '2026-01-01', to: '2026-11-02' }).expect(400);
    await post({ from: '2099-01-01', to: '2099-01-07' }).expect(400);
    const a = await post({ from: '2026-11-02', to: '2026-11-08' }).expect(201);
    const b = await post({ from: '2026-11-02', to: '2026-11-08' }).expect(201);
    expect(b.body.id).toBe(a.body.id);
    expect(a.body).toMatchObject({ status: 'PENDING', weekly: false });
    await reports.tick(MONDAY);
    expect((await root.agent.get(`/api/reports/${a.body.id}`).expect(200)).body.status).toBe(
      'DONE',
    );
  });

  it('AI hanya jalan lewat tombol: laporan mingguan tidak memanggil AI, klik saat mingguan masih antre tetap dapat AI', async () => {
    await seed();
    await enableAi();
    const auto = await prisma.report.create({
      data: {
        periodStart: at('2026-11-02T00:00:00'),
        periodEnd: at('2026-11-09T00:00:00'),
        weeklyKey: '2026-11-02',
      },
    });
    const made = await root.agent
      .post('/api/reports')
      .set('x-csrf-token', root.csrf)
      .send(WEEK)
      .expect(201);
    expect(made.body.id).not.toBe(auto.id);

    await reports.tick(MONDAY);
    const get = async (id: string) => (await root.agent.get(`/api/reports/${id}`).expect(200)).body;
    expect(await get(auto.id)).toMatchObject({
      status: 'DONE',
      withAi: false,
      narrative: null,
      metrics: { ai: { enabled: false, analyzed: 0 } },
    });
    expect(await get(made.body.id)).toMatchObject({ status: 'DONE', withAi: true });
    expect(
      await prisma.aiInteraction.count({
        where: { input: { path: ['reportId'], equals: auto.id } },
      }),
    ).toBe(0);
  });

  it('dengan AI: nama, nomor, dan email tidak ikut terkirim; kode dipetakan balik; chat lama tidak dianalisis ulang', async () => {
    await seed();
    await enableAi();
    const r = await clicked();

    const sent = fake.requests.map((q) => q.user).join('\n');
    for (const secret of ['Budi', 'Santoso', 'Sari', '6281234567890', '3456', 'sari@contoh.id'])
      expect(sent).not.toContain(secret);
    expect(sent).not.toContain('Pengguna Marketing');
    expect(sent).toContain('[nomor]');
    expect(sent).toContain('[email]');

    // Budi dan Sari punya balasan pelanggan; Tono tidak perlu AI.
    expect(fake.requests.filter((q) => q.schemaName === 'chat_insight')).toHaveLength(2);
    expect(await prisma.whatsappChatInsight.count()).toBe(2);
    const contacts = ['Budi Santoso', 'Sari'];
    const staff = 'Pengguna Marketing Operator';
    expect(r.narrative.summary).toContain(staff);
    expect(contacts).toContain(r.narrative.actions[0].chats[0].contact);
    expect(r.narrative.actions[0].who).toBe(staff);
    expect(r.metrics.hot.map((h: { contact: string }) => h.contact).sort()).toEqual(contacts);
    expect(r.metrics.objections).toEqual([{ objection: 'HARGA', count: 2 }]);
    expect(r.metrics.ai).toMatchObject({ analyzed: 2, pending: 0, note: null, enabled: true });
    expect(r.withAi).toBe(true);
    // Laporan lengkap: bagian baru terisi dan kode dipetakan balik; bahan AI memuat patokan, kesimpulan, nada, dan pertanyaan.
    expect(r.narrative).toMatchObject({
      highlights: [{ title: 'Pelanggan siap daftar' }],
      problems: [{ severity: 'TINGGI', detail: `${staff} menunggu.` }],
      actions: [{ priority: 'SEGERA' }],
      staffNotes: [{ staff, strength: 'Jangkauan luas.', improvement: 'Balas lebih cepat.' }],
      decisions: ['Putuskan jadwal kirim ulang.'],
      dataLimits: ['Sampel kecil.'],
    });
    expect(r.narrative.customerVoice).toContain('bernada positif');
    expect(r.metrics.sentiment).toEqual([{ sentiment: 'POSITIF', count: 2 }]);
    expect(r.metrics.openQuestions).toHaveLength(2);
    expect(r.metrics.openQuestions[0].question).toBe('Cara daftar gimana? Hubungi [nomor]');
    const facts = fake.requests.find((q) => q.schemaName === 'sales_report')!.user;
    for (const part of [
      'RATA-RATA MINGGU SEBELUMNYA',
      'KESIMPULAN OTOMATIS',
      'NADA PELANGGAN',
      'PERTANYAAN PELANGGAN YANG BELUM DIJAWAB',
      'Cara daftar gimana? Hubungi [nomor]',
      '[[ai.dibaca]] = 2 chat dibaca AI',
    ])
      expect(facts).toContain(part);
    expect(facts).not.toContain('Pengguna Marketing');
    const listed = (await root.agent.get('/api/reports').expect(200)).body;
    expect(listed.find((x: { id: string }) => x.id === r.id).withAi).toBe(true);
    expect(await prisma.aiInteraction.count({ where: { type: 'CHAT_INSIGHT' } })).toBe(2);

    fake.requests = [];
    await prisma.report.deleteMany();
    await clicked();
    expect(fake.requests.map((q) => q.schemaName)).toEqual(['sales_report']);
  });

  it('penilaian staf atas analisis AI: bukti tersimpan tanpa nomor, penilaian dihitung, dan dikosongkan saat dianalisis ulang', async () => {
    await seed();
    await enableAi();
    const r = await clicked();
    const hot = r.metrics.hot as Array<{ chatId: string; contact: string; evidence: string }>;
    expect(hot[0]!.evidence).toBe('Cara daftar gimana? WA saya [nomor]');
    const rate = (chatId: string, verdict: string | null) =>
      root.agent
        .put(`/api/reports/insights/${chatId}/verdict`)
        .set('x-csrf-token', root.csrf)
        .send({ verdict });

    expect((await root.agent.get('/api/reports/ai-accuracy').expect(200)).body).toEqual({
      right: 0,
      wrong: 0,
      verdicts: {},
    });
    await rate(hot[0]!.chatId, 'RIGHT').expect(200);
    const after = (await rate(hot[1]!.chatId, 'WRONG').expect(200)).body;
    expect(after).toMatchObject({ right: 1, wrong: 1 });
    expect(after.verdicts[hot[0]!.chatId]).toBe('RIGHT');
    await rate(hot[1]!.chatId, 'MUNGKIN').expect(400);
    await rate('5a6e4f2a-0f4b-4c55-9d6a-1d2f3a4b5c6d', 'RIGHT').expect(404);
    expect((await rate(hot[1]!.chatId, null).expect(200)).body).toMatchObject({
      right: 1,
      wrong: 0,
    });

    // Chat dengan pesan baru dianalisis ulang: penilaian lama tidak berlaku lagi.
    await prisma.whatsappMessage.create({
      data: {
        chatId: hot[0]!.chatId,
        direction: 'INBOUND',
        status: 'RECEIVED',
        body: 'Oke kak, saya daftar',
        sentAt: at('2026-11-08T10:00:00'),
        externalId: 'BARU1',
      },
    });
    await prisma.report.deleteMany();
    await clicked();
    expect((await root.agent.get('/api/reports/ai-accuracy').expect(200)).body).toMatchObject({
      right: 0,
      wrong: 0,
    });

    for (const role of ['ADMIN', 'MARKETING_OPERATOR', 'VIEWER'] as const) {
      const s = await loginAs(app, role);
      await s.agent.get('/api/reports/ai-accuracy').expect(403);
      await s.agent
        .put(`/api/reports/insights/${hot[0]!.chatId}/verdict`)
        .set('x-csrf-token', s.csrf)
        .send({ verdict: 'RIGHT' })
        .expect(403);
    }
  });

  it('tanya laporan: hanya dari fakta laporan, tanpa nama atau nomor, dengan sensor pada pertanyaan', async () => {
    await seed();
    await enableAi();
    const r = await clicked();
    fake.requests = [];
    const ask = (question: string, id = r.id) =>
      root.agent.post(`/api/reports/${id}/ask`).set('x-csrf-token', root.csrf).send({ question });

    const ok = await ask('Siapa yang perlu dihubungi lagi? Hubungi 0812 3456 7890').expect(201);
    expect(ok.body).toEqual({
      answer: 'Staf A punya satu pelanggan siap daftar.',
      enoughData: true,
    });
    expect(fake.requests).toHaveLength(1);
    const sent = fake.requests[0]!;
    expect(sent.schemaName).toBe('report_qa');
    for (const secret of ['Budi', 'Santoso', 'Sari', '3456', 'sari@contoh.id'])
      expect(sent.user).not.toContain(secret);
    expect(sent.user).toContain('[nomor]');
    expect(sent.user).toContain('Siapa yang perlu dihubungi lagi?');
    expect(await prisma.aiInteraction.count({ where: { type: 'REPORT_QA' } })).toBe(1);

    await ask('?').expect(400);
    await ask('x'.repeat(301)).expect(400);
    await ask('Berapa chat aktif?', '5a6e4f2a-0f4b-4c55-9d6a-1d2f3a4b5c6d').expect(404);
    fake.fail = true;
    await ask('Berapa chat aktif minggu ini?').expect(502);
    fake.fail = false;

    env().REPORTS_AI_ENABLED = false;
    try {
      await ask('Berapa chat aktif minggu ini?').expect(403);
    } finally {
      env().REPORTS_AI_ENABLED = true;
    }
    const s = await loginAs(app, 'ADMIN');
    await s.agent
      .post(`/api/reports/${r.id}/ask`)
      .set('x-csrf-token', s.csrf)
      .send({ question: 'Berapa chat aktif minggu ini?' })
      .expect(403);
  });

  describe('angka di teks AI diisi kode dari ID', () => {
    const written = (patch: object) => ({
      summary: 'Ada [[tim.chat_aktif]].',
      highlights: [],
      problems: [],
      actions: [],
      staffNotes: [],
      customerVoice: '',
      decisions: [],
      risks: [],
      dataLimits: [],
      ...patch,
    });
    const calls = (schema: string) => fake.requests.filter((q) => q.schemaName === schema);
    const report = async (...replies: object[]) => {
      await seed();
      await enableAi();
      fake.replies = replies;
      return clicked();
    };

    it('angka yang benar ada tetapi milik metrik lain tidak lolos: AI diminta memakai ID', async () => {
      // 3 adalah jumlah chat aktif; yang menunggu balasan hanya 1.
      const r = await report(
        written({ summary: 'Ada 3 chat menunggu balasan staf.' }),
        written({ summary: 'Ada [[tim.belum_dibalas]].' }),
      );
      expect(calls('sales_report')).toHaveLength(2);
      const [first, second] = calls('sales_report');
      expect(first!.user).toContain(
        '[[tim.belum_dibalas]] = 1 chat menunggu balasan staf lebih dari 24 jam (tim)',
      );
      expect(first!.user).toContain('[[tim.chat_aktif]] = 3 chat aktif (tim)');
      expect(second!.user).toContain('angka 3 ditulis langsung');
      expect(r.narrative).toMatchObject({
        summary: 'Ada 1 chat menunggu balasan staf lebih dari 24 jam (tim).',
        checked: { removed: 0 },
      });
    });

    it('ID diganti angka dan labelnya di semua bagian, termasuk judul dan saran', async () => {
      const r = await report(
        written({
          summary: '[[tim.dihubungi]] minggu ini.',
          highlights: [{ title: 'Aktif', detail: 'Tercatat [[ tim.chat_aktif ]].' }],
          actions: [
            {
              title: 'Balas dalam 15 menit',
              reason: 'Ada [[tim.belum_dibalas]].',
              who: 'Tim',
              refs: [],
              priority: 'SEGERA',
            },
          ],
          decisions: ['Tambah 2 staf?'],
        }),
      );
      expect(calls('sales_report')).toHaveLength(1);
      expect(r.narrative).toMatchObject({
        summary: '1 nomor dihubungi (tim) minggu ini.',
        highlights: [{ title: 'Aktif', detail: 'Tercatat 3 chat aktif (tim).' }],
        actions: [
          {
            title: 'Balas dalam 15 menit',
            reason: 'Ada 1 chat menunggu balasan staf lebih dari 24 jam (tim).',
          },
        ],
        decisions: ['Tambah 2 staf?'],
      });
    });

    it('tetap salah setelah ditulis ulang: kalimatnya dibuang dan jumlahnya dicatat', async () => {
      const bad = written({
        summary: 'Ada [[tim.chat_aktif]]. Tingkat balas melonjak 73%.',
        highlights: [
          { title: 'Jangkauan', detail: '[[tim.dihubungi]].' },
          { title: 'Naik 4.512 pesan', detail: 'Ramai.' },
        ],
        problems: [{ title: 'Lambat', detail: 'Ada [[tim.karangan]].', severity: 'TINGGI' }],
        actions: [
          {
            title: 'Cek antrean',
            reason: 'Ada [[tim.belum_dibalas]]. Sudah 654 orang menunggu.',
            who: 'Tim',
            refs: [],
            priority: 'SEGERA',
          },
        ],
        risks: ['Kerugian [[tim.rugi]].', 'Sampel kecil.'],
      });
      const r = await report(bad, bad);
      expect(calls('sales_report')).toHaveLength(2);
      expect(calls('sales_report')[1]!.user).toContain('[[tim.karangan]] tidak ada di daftar');
      expect(r.narrative).toMatchObject({
        summary: 'Ada 3 chat aktif (tim).',
        highlights: [{ title: 'Jangkauan', detail: '1 nomor dihubungi (tim).' }],
        problems: [],
        actions: [{ reason: 'Ada 1 chat menunggu balasan staf lebih dari 24 jam (tim).' }],
        risks: ['Sampel kecil.'],
        checked: { removed: 5 },
      });
    });

    it('seluruh ringkasan salah: diganti keterangan, bukan dibiarkan kosong', async () => {
      const bad = written({ summary: 'Minggu ini ada 987 chat.' });
      const r = await report(bad, bad);
      expect(r.narrative.summary).toBe(
        'Ringkasan AI tidak ditampilkan karena angkanya tidak bisa dipastikan dari data. Lihat angka di bawah.',
      );
    });

    it('penulisan ulang gagal: hasil pertama tetap dipakai tanpa kalimat yang salah', async () => {
      const r = await report(written({ summary: 'Ada [[tim.chat_aktif]]. Ada 987 nomor.' }), {
        bukan: 'format laporan',
      });
      expect(r.status).toBe('DONE');
      expect(r.narrative).toMatchObject({
        summary: 'Ada 3 chat aktif (tim).',
        checked: { removed: 1 },
      });
    });

    it('tanya laporan memakai aturan yang sama', async () => {
      const r = await report();
      const ask = () =>
        root.agent
          .post(`/api/reports/${r.id}/ask`)
          .set('x-csrf-token', root.csrf)
          .send({ question: 'Berapa chat yang menunggu?' })
          .expect(201);
      const say = (answer: string) => ({ answer, enoughData: true });

      fake.requests = [];
      fake.replies = [say('Ada 3 chat menunggu.'), say('Ada [[tim.belum_dibalas]].')];
      expect((await ask()).body).toEqual(
        say('Ada 1 chat menunggu balasan staf lebih dari 24 jam (tim).'),
      );
      expect(calls('report_qa')).toHaveLength(2);

      fake.replies = [
        say('Ada [[tim.chat_aktif]]. Naik 73%.'),
        say('Ada [[tim.chat_aktif]]. Naik 73%.'),
      ];
      expect((await ask()).body).toEqual(
        say(
          'Ada 3 chat aktif (tim). (Sebagian jawaban dibuang karena angkanya tidak bisa dipastikan dari data.)',
        ),
      );

      fake.replies = [say('Ada 987 chat aktif.'), say('Ada 987 chat aktif.')];
      expect((await ask()).body).toEqual(
        say(
          'Jawaban AI tidak ditampilkan karena angkanya tidak bisa dipastikan dari data laporan ini. Coba tanyakan dengan kalimat lain.',
        ),
      );
    });
  });

  it('biaya per laporan: harga kosong ditandai, lalu diperkirakan setelah harga diisi', async () => {
    await seed();
    await enableAi();
    const r = await clicked();
    const costs = async () => (await root.agent.get('/api/reports/costs').expect(200)).body;
    const row = async (id: string) =>
      (await costs()).reports.find((x: { id: string }) => x.id === id);

    const before = await costs();
    expect(before.priceConfigured).toBe(false);
    expect(before.reports.find((x: { id: string }) => x.id === r.id)).toMatchObject({
      id: r.id,
      calls: 3,
      chats: 2,
      promptTokens: 300,
      completionTokens: 60,
      costUsd: 0,
      unpriced: true,
      estimated: false,
    });

    await app
      .get(SettingsService)
      .set('ai.pricing', { [before.model]: { inputPer1M: 1000, outputPer1M: 2000 } }, operatorId);
    const priced = await row(r.id);
    expect(priced).toMatchObject({ unpriced: false, estimated: true });
    expect(priced.costUsd).toBeCloseTo(0.42);

    // Laporan ulang periode yang sama: hanya ringkasan yang dibayar, dan biayanya tercatat asli.
    const again = await root.agent
      .post('/api/reports')
      .set('x-csrf-token', root.csrf)
      .send({ from: '2026-11-02', to: '2026-11-08' })
      .expect(201);
    await reports.tick(MONDAY);
    const second = await row(again.body.id);
    expect(second).toMatchObject({ calls: 1, chats: 0, estimated: false });
    expect(second.costUsd).toBeCloseTo(0.14);
    const after = await costs();
    expect(after.allTime.costUsd).toBeCloseTo(0.56);
    expect(after.thisMonth.costUsd).toBeCloseTo(0.56);
  });

  it('corong memakai riwayat tahap, dan prospek dingin terdaftar setelah 7 hari diam', async () => {
    await seed();
    await enableAi();
    const first = await clicked();
    expect(first.metrics.funnel).toMatchObject({ rejected: 0, notProspect: 0 });
    expect(first.metrics.funnel.stages.map((s: { reached: number }) => s.reached)).toEqual([
      3, 2, 2, 2, 2,
    ]);
    expect(first.metrics.funnel.stages[4]).toMatchObject({ now: 2, medianDays: 5 });
    expect(first.metrics.cold).toEqual({ total: 0, items: [] });
    expect(await prisma.whatsappStageEvent.count()).toBe(2);

    const later = async () => {
      const made = await root.agent
        .post('/api/reports')
        .set('x-csrf-token', root.csrf)
        .send({ from: '2026-11-02', to: '2026-11-15' })
        .expect(201);
      await reports.tick(at('2026-11-20T07:00:00'));
      return (await root.agent.get(`/api/reports/${made.body.id}`).expect(200)).body.metrics;
    };
    expect((await later()).cold.items).toMatchObject([
      { contact: 'Sari', silent: 'STAF', stage: 'SIAP_DAFTAR' },
      { contact: 'Budi Santoso', silent: 'PELANGGAN', stage: 'SIAP_DAFTAR' },
    ]);

    // Budi menolak: keluar dari daftar dingin, tetapi tetap terhitung pernah sampai siap daftar.
    const budi = await prisma.whatsappChat.findFirstOrThrow({
      where: { contactPhone: '6281234567890', session: { deletedAt: null } },
    });
    await prisma.whatsappMessage.create({
      data: {
        chatId: budi.id,
        direction: 'INBOUND',
        status: 'RECEIVED',
        body: 'Tidak jadi',
        sentAt: at('2026-11-10T09:00:00'),
        externalId: 'B3',
      },
    });
    fake.stage = 'MENOLAK';
    const m = await later();
    expect(m.funnel.rejected).toBe(1);
    expect(m.funnel.stages[4]).toMatchObject({ reached: 2, now: 1 });
    expect(m.cold.items).toMatchObject([{ contact: 'Sari' }]);
    expect(await prisma.whatsappStageEvent.count()).toBe(3);
  });

  it('saklar server REPORTS_AI_ENABLED mati: AI tidak dipanggil walau saklar pengaturan menyala', async () => {
    await seed();
    await enableAi();
    env().REPORTS_AI_ENABLED = false;
    try {
      const r = await clicked();
      expect(r.status).toBe('DONE');
      expect(r.narrative).toBeNull();
      expect(r.metrics.ai).toMatchObject({ analyzed: 0, pending: 0 });
      expect(r.metrics.outreach.current.contacted).toBe(1);
      expect(fake.requests).toHaveLength(0);
    } finally {
      env().REPORTS_AI_ENABLED = true;
    }
  });

  it('AI gagal: laporan tetap jadi berisi angka, dengan keterangan', async () => {
    await seed();
    await enableAi();
    fake.fail = true;
    const r = await clicked();
    expect(r.status).toBe('DONE');
    expect(r.narrative).toBeNull();
    expect(r.metrics.current.activeChats).toBe(3);
    expect(r.metrics.ai).toMatchObject({ analyzed: 0, pending: 2 });
    expect(r.withAi).toBe(false); // AI gagal: tidak ada hasil AI di laporan
    expect(r.metrics.ai.note).toBeTruthy();
  });

  it('tab Kepatuhan: pesan ke nomor terlarang, klaim terlarang, dan daftar larangan', async () => {
    const day = 86_400_000;
    const ago = (days: number) => new Date(Date.now() - days * day);
    const live = await session('s1');
    const old = await session('s0~lama', { deletedAt: ago(20) });
    const msg = (
      externalId: string,
      daysAgo: number,
      body: string,
      direction: 'INBOUND' | 'OUTBOUND' = 'OUTBOUND',
      status: 'SENT' | 'FAILED' | 'RECEIVED' = 'SENT',
    ) => ({ externalId, body, direction, status, sentAt: ago(daysAgo) });
    const messages = [
      msg('C1', 10, 'Halo kak'),
      msg('C2', 6, 'stop', 'INBOUND', 'RECEIVED'),
      msg('C3', 2, 'Kak, dijamin profit 30%'),
      msg('C4', 1, 'gagal', 'OUTBOUND', 'FAILED'),
    ];
    // Salinan di slot lama: pesan yang sama tidak boleh terhitung dua kali.
    for (const sessionId of [old.id, live.id])
      await prisma.whatsappChat.create({
        data: {
          sessionId,
          ownerId: operatorId,
          chatId: '6281999@c.us',
          contactPhone: '6281999',
          contactName: 'Wati',
          messages: { create: messages },
        },
      });
    await prisma.doNotContactEntry.createMany({
      data: [
        {
          channel: 'PHONE',
          valueNormalized: '6281999',
          reason: 'Meminta berhenti lewat whatsapp',
          createdAt: ago(5),
        },
        { channel: 'TIKTOK_DM', valueNormalized: 'lama', createdAt: ago(60) },
      ],
    });
    const lead = await prisma.lead.create({ data: { source: 'MANUAL', phone: '628111' } });
    await prisma.leadConsent.create({
      data: { leadId: lead.id, channel: 'WHATSAPP', status: 'GRANTED', source: 'MANUAL_ENTRY' },
    });
    await prisma.lead.create({ data: { source: 'MANUAL', phone: '628112' } });
    await prisma.lead.create({ data: { source: 'MANUAL', deletedAt: new Date() } });

    const { body } = await root.agent.get('/api/reports/compliance?days=30').expect(200);
    expect(body).toMatchObject({
      dnc: { added: 1, addedByOptOut: 1 },
      blockedSends: 0,
      unverifiedDm: { count: 0, oldestAt: null },
      consent: { leads: 2, granted: 1 },
      afterDnc: { total: 1, items: [{ contact: 'Wati', openable: true, broadcast: false }] },
      claims: { total: 1, items: [{ contact: 'Wati', quote: 'Kak, dijamin profit 30%' }] },
    });
    expect(body.dnc.active).toHaveLength(2);
    expect(fake.requests).toHaveLength(0);

    await root.agent.get('/api/reports/compliance?days=0').expect(400);
    const admin = await loginAs(app, 'ADMIN');
    await admin.agent.get('/api/reports/compliance').expect(403);
  });

  it('angka laporan langsung yang diklik membuka daftar chat dengan jumlah yang sama, juga dengan filter staf', async () => {
    await seed();
    const otherId = (await prisma.user.findUniqueOrThrow({ where: { email: TEST_USERS.ADMIN } }))
      .id;
    const other = await prisma.wahaSession.create({
      data: { userId: otherId, sessionName: 's-lain', ownPhone: '628555' },
    });
    await prisma.whatsappChat.create({
      data: {
        sessionId: other.id,
        ownerId: otherId,
        chatId: '6281777@c.us',
        contactPhone: '6281777',
        contactName: 'Milik Admin',
        messages: {
          create: [
            {
              direction: 'OUTBOUND',
              status: 'SENT',
              body: 'Halo',
              sentAt: at('2026-11-03T08:00:00'),
            },
          ],
        },
      },
    });

    const week = 'from=2026-11-02&to=2026-11-08';
    const check = async (filters: string) => {
      const m: ReportMetrics = (
        await root.agent.get(`/api/reports/live?${week}${filters}`).expect(200)
      ).body.metrics;
      const o = m.outreach!.current;
      const expected = {
        activeChats: m.current.activeChats,
        newChats: m.current.newChats,
        unanswered: m.current.unanswered,
        contacted: o.contacted,
        replied: o.replied,
        waiting: o.waiting,
        notReplied: o.notReplied,
        noFollowUp: o.noFollowUp,
        followedOnce: o.followedOnce,
        followedMore: o.followedMore,
      };
      for (const [metric, count] of Object.entries(expected)) {
        const res = await root.agent
          .get(`/api/reports/live/detail?${week}${filters}&metric=${metric}`)
          .expect(200);
        expect([metric, res.body.total, res.body.items.length]).toEqual([metric, count, count]);
      }
      return m;
    };

    expect((await check('')).outreach!.current.contacted).toBe(2);
    const mine = await check(`&staffId=${operatorId}`);
    expect(mine.current.activeChats).toBe(3);
    expect(mine.staff).toHaveLength(1);
    const theirs = await check(`&staffId=${otherId}`);
    expect(theirs.current.activeChats).toBe(1);

    const admin = await loginAs(app, 'ADMIN');
    await admin.agent.get(`/api/reports/live/detail?${week}&metric=contacted`).expect(403);
  });

  it('angka tab Kepatuhan yang diklik membuka daftar dengan jumlah yang sama', async () => {
    const day = 86_400_000;
    const lead = await prisma.lead.create({
      data: { source: 'MANUAL', phone: '628211', ownerId: operatorId },
    });
    await prisma.lead.create({ data: { source: 'MANUAL', phone: '628212' } });
    await prisma.leadConsent.create({
      data: { leadId: lead.id, channel: 'WHATSAPP', status: 'GRANTED', source: 'MANUAL_ENTRY' },
    });
    await prisma.doNotContactEntry.createMany({
      data: [
        { channel: 'PHONE', valueNormalized: '628213' },
        { channel: 'PHONE', valueNormalized: '628214', createdAt: new Date(Date.now() - 60 * day) },
      ],
    });
    const account = await prisma.tikTokAccount.create({
      data: { username: 'akun', displayName: 'A', lane: 'OUTBOUND' },
    });
    const task = await prisma.outreachTask.create({
      data: { leadId: lead.id, tiktokAccountId: account.id, ownerId: operatorId },
    });
    await prisma.browserDmDelivery.create({
      data: {
        taskId: task.id,
        accountId: account.id,
        requestedById: operatorId,
        username: 'target',
        senderUsername: 'akun',
        message: 'halo',
        status: 'UNVERIFIED',
      },
    });

    const check = async (filters: string) => {
      const body = (await root.agent.get(`/api/reports/compliance?${filters}`).expect(200)).body;
      const expected = {
        dncActive: body.dnc.active.reduce((n: number, c: { count: number }) => n + c.count, 0),
        dncAdded: body.dnc.added,
        blocked: body.blockedSends,
        unverified: body.unverifiedDm.count,
        noConsent: body.consent.leads - body.consent.granted,
      };
      for (const [metric, count] of Object.entries(expected)) {
        const res = await root.agent
          .get(`/api/reports/compliance/detail?${filters}&metric=${metric}`)
          .expect(200);
        expect([metric, res.body.total, res.body.items.length]).toEqual([metric, count, count]);
      }
      return expected;
    };

    expect(await check('days=30')).toEqual({
      dncActive: 2,
      dncAdded: 1,
      blocked: 0,
      unverified: 1,
      noConsent: 1,
    });
    expect(await check(`days=30&staffId=${operatorId}`)).toMatchObject({
      unverified: 1,
      noConsent: 0,
    });
    await root.agent.get('/api/reports/compliance?from=2026-11-08&to=2026-11-02').expect(400);
  });

  it('sensor menyisakan harga, menutup nomor, email, dan kode rahasia', () => {
    expect(redactPersonalData('Modal Rp 1.500.000 ya')).toBe('Modal Rp 1.500.000 ya');
    expect(redactPersonalData('wa saya +62 812-3456-7890.')).toBe('wa saya [nomor].');
    expect(redactPersonalData('OTP saya 482913')).toBe('OTP saya [rahasia]');
    expect(redactPersonalData('a.b+c@d.co.id')).toBe('[email]');
  });
});
