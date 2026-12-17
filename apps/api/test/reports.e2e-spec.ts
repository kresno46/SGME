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

  async complete(req: LlmRequest): Promise<LlmResponse> {
    this.requests.push(req);
    if (this.fail) throw new Error('mati');
    const out =
      req.schemaName === 'report_qa'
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

  it('daftar perlu dikejar, tren mingguan, dan ekspor CSV', async () => {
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
    // Hanya yang tidak membalas dan tidak pernah ditindaklanjuti; Intan sudah dikejar sekali.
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
    expect(res.text).toContain('PERLU DIKEJAR');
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

  it('dengan AI: nama, nomor, dan email tidak ikut terkirim; kode dipetakan balik; chat lama tidak dianalisis ulang', async () => {
    await seed();
    await enableAi();
    const r = await weekly();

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
      'CHAT DIBACA AI: 2',
    ])
      expect(facts).toContain(part);
    expect(facts).not.toContain('Pengguna Marketing');
    const listed = (await root.agent.get('/api/reports').expect(200)).body;
    expect(listed[0].withAi).toBe(true);
    expect(await prisma.aiInteraction.count({ where: { type: 'CHAT_INSIGHT' } })).toBe(2);

    fake.requests = [];
    await prisma.report.deleteMany();
    await weekly();
    expect(fake.requests.map((q) => q.schemaName)).toEqual(['sales_report']);
  });

  it('penilaian staf atas analisis AI: bukti tersimpan tanpa nomor, penilaian dihitung, dan dikosongkan saat dianalisis ulang', async () => {
    await seed();
    await enableAi();
    const r = await weekly();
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
    await weekly();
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
    const r = await weekly();
    fake.requests = [];
    const ask = (question: string, id = r.id) =>
      root.agent.post(`/api/reports/${id}/ask`).set('x-csrf-token', root.csrf).send({ question });

    const ok = await ask('Siapa yang perlu dikejar? Hubungi 0812 3456 7890').expect(201);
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
    expect(sent.user).toContain('Siapa yang perlu dikejar?');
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

  it('biaya per laporan: harga kosong ditandai, lalu diperkirakan setelah harga diisi', async () => {
    await seed();
    await enableAi();
    const r = await weekly();
    const costs = async () => (await root.agent.get('/api/reports/costs').expect(200)).body;
    const row = async (id: string) =>
      (await costs()).reports.find((x: { id: string }) => x.id === id);

    const before = await costs();
    expect(before.priceConfigured).toBe(false);
    expect(before.reports[0]).toMatchObject({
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
    const first = await weekly();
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
      const r = await weekly();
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
    const r = await weekly();
    expect(r.status).toBe('DONE');
    expect(r.narrative).toBeNull();
    expect(r.metrics.current.activeChats).toBe(3);
    expect(r.metrics.ai).toMatchObject({ analyzed: 0, pending: 2 });
    expect(r.withAi).toBe(false); // AI gagal: tidak ada hasil AI di laporan
    expect(r.metrics.ai.note).toBeTruthy();
  });

  it('sensor menyisakan harga, menutup nomor, email, dan kode rahasia', () => {
    expect(redactPersonalData('Modal Rp 1.500.000 ya')).toBe('Modal Rp 1.500.000 ya');
    expect(redactPersonalData('wa saya +62 812-3456-7890.')).toBe('wa saya [nomor].');
    expect(redactPersonalData('OTP saya 482913')).toBe('OTP saya [rahasia]');
    expect(redactPersonalData('a.b+c@d.co.id')).toBe('[email]');
  });
});
