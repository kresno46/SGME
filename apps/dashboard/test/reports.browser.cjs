// Run against the local dashboard. Every API request is mocked.
// node apps/dashboard/test/reports.browser.cjs   (BROWSER_EXECUTABLE=<chrome> on macOS/Linux)
const { chromium } = require('playwright-core');
const { PERMISSIONS } = require('@smge/shared');
const assert = require('node:assert/strict');

const baseURL = process.env.DASHBOARD_TEST_URL || 'http://localhost:3000';
const executablePath =
  process.env.BROWSER_EXECUTABLE ||
  (process.platform === 'win32'
    ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
    : undefined);

const totals = {
  activeChats: 42,
  newChats: 11,
  inbound: 180,
  outbound: 165,
  unanswered: 3,
  medianReplyMinutes: 95,
};
const chat = (chatId, contact, openable = true) => ({
  chatId,
  contact,
  staffName: 'Rina Kartika',
  openable,
});
const REPORT = {
  id: 'r-1',
  periodStart: '2026-12-06T17:00:00.000Z',
  periodEnd: '2026-12-13T17:00:00.000Z',
  status: 'DONE',
  weekly: true,
  errorMessage: null,
  createdAt: '2026-12-13T23:00:00.000Z',
  finishedAt: '2026-12-13T23:05:00.000Z',
  metrics: {
    current: totals,
    previous: { ...totals, activeChats: 30, medianReplyMinutes: null },
    optOuts: { current: 2, previous: 1 },
    broadcast: { sent: 40, failed: 1 },
    staff: [{ userId: 'u1', name: 'Rina Kartika', ...totals }],
    unanswered: [{ ...chat('c-2', 'Sari Wulandari'), waitingSince: '2026-12-12T03:00:00.000Z' }],
    hot: [
      {
        ...chat('c-1', 'Budi Santoso'),
        stage: 'SIAP_DAFTAR',
        interest: 'HIGH',
        summary: 'Menanyakan cara daftar.',
        nextAction: 'Kirim tautan daftar.',
      },
    ],
    stages: [
      { stage: 'BARU', count: 8 },
      { stage: 'SIAP_DAFTAR', count: 4 },
    ],
    objections: [{ objection: 'HARGA', count: 6 }],
    outreach: {
      current: {
        contacted: 120,
        replied: 30,
        waiting: 10,
        notReplied: 80,
        lateReplies: 5,
        medianReplyMinutes: 95,
        interested: 6,
        analyzedReplies: 30,
        noFollowUp: 50,
        followedOnce: 20,
        followedMore: 10,
        checked: 150,
        notOnWhatsapp: 22,
        skipped: 3,
        failed: 2,
      },
      previous: {
        contacted: 100,
        replied: 20,
        waiting: 0,
        notReplied: 80,
        lateReplies: 0,
        medianReplyMinutes: null,
        interested: 0,
        analyzedReplies: 0,
        noFollowUp: 0,
        followedOnce: 0,
        followedMore: 0,
        checked: 100,
        notOnWhatsapp: 10,
        skipped: 0,
        failed: 0,
      },
      toFollow: {
        total: 31,
        items: [
          {
            chatId: 'c-9',
            contact: 'Nina Kurnia',
            staffName: 'Staf A',
            openable: true,
            contactedAt: '2026-11-05T03:00:00Z',
          },
        ],
      },
      staff: [
        {
          userId: 'u-1',
          name: 'Staf A',
          contacted: 120,
          replied: 30,
          waiting: 10,
          notReplied: 80,
          lateReplies: 5,
          medianReplyMinutes: 95,
          interested: 6,
          analyzedReplies: 30,
          noFollowUp: 50,
          followedOnce: 20,
          followedMore: 10,
          checked: 150,
          notOnWhatsapp: 22,
          skipped: 3,
          failed: 2,
        },
      ],
    },
    replySpeed: {
      total: { within5: 10, within60: 20, within1440: 10, over1440: 10 },
      staff: [
        { userId: 'u-1', name: 'Staf A', within5: 10, within60: 20, within1440: 10, over1440: 10 },
      ],
    },
    campaigns: [
      {
        broadcastId: 'b-1',
        name: 'Promo Desember',
        message: 'Halo {{nama}}, ada promo',
        staffName: 'Staf A',
        sent: 50,
        replied: 10,
        waiting: 5,
        notReplied: 35,
      },
    ],
    funnel: {
      stages: ['BARU', 'BERTANYA', 'TERTARIK', 'MEMPERTIMBANGKAN', 'SIAP_DAFTAR'].map(
        (stage, i) => ({ stage, reached: [40, 30, 18, 9, 4][i], now: 4, medianDays: 3 }),
      ),
      rejected: 3,
      notProspect: 2,
    },
    cold: {
      total: 45,
      items: [
        {
          ...chat('c-5', 'Dewi Anggraini'),
          stage: 'TERTARIK',
          lastAt: '2026-12-01T03:00:00.000Z',
          silent: 'PELANGGAN',
        },
      ],
    },
    claims: [
      {
        ...chat('c-9', 'Kontak Lama', false),
        sentAt: '2026-12-09T03:00:00.000Z',
        label: 'Janji profit',
        quote:
          'dijamin_profit_tanpa_spasi_yang_panjang_sekali_untuk_menguji_lebar_layar_ponsel_30%',
      },
    ],
    ai: { analyzed: 20, pending: 0, note: null },
  },
  narrative: {
    summary: 'Chat aktif naik. Ada pelanggan siap daftar yang belum ditindaklanjuti.',
    actions: [
      {
        title: 'Hubungi Budi Santoso hari ini',
        reason: 'Sudah menanyakan cara daftar.',
        who: 'Rina Kartika',
        chats: [chat('c-1', 'Budi Santoso')],
      },
    ],
    risks: ['Ada pesan yang menjanjikan profit.'],
    staffNotes: [{ staff: 'Rina Kartika', note: 'Waktu balas perlu dipercepat.' }],
  },
};

const cost = {
  calls: 21,
  chats: 20,
  promptTokens: 41000,
  completionTokens: 5200,
  costUsd: 0.0093,
  estimated: false,
  unpriced: false,
  simulated: false,
};
const TREND = [
  ['2026-10-26', 40, 10, 5, 25, 120],
  ['2026-11-02', 60, 18, 2, 40, 90],
  ['2026-11-09', 120, 30, 10, 80, 95],
].map(([d, c, r, w, n, m]) => ({
  reportId: `r-${d}`,
  periodStart: `${d}T00:00:00+07:00`,
  activeChats: 10,
  unanswered: 1,
  medianReplyMinutes: m,
  outreach: { contacted: c, replied: r, waiting: w, notReplied: n },
  staff: [{ userId: 'u-1', name: 'Staf A', contacted: c, replied: r, notReplied: n }],
}));

const COSTS = {
  model: 'gpt-4o-mini',
  priceConfigured: false,
  thisMonth: cost,
  allTime: { ...cost, costUsd: 0.42, estimated: true },
  reports: [
    { ...cost, ...REPORT, metrics: undefined, narrative: undefined },
    { ...cost, ...REPORT, id: 'r-2', weekly: false, costUsd: 0, unpriced: true },
  ],
};

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addCookies([
      { name: 'smge_rt', value: 'mock', url: baseURL },
      { name: 'smge_csrf', value: 'mock', url: baseURL },
    ]);
    const calls = { create: [], settings: [] };
    let role = 'SUPER_ADMIN';
    let ai = false;
    await context.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace(/^\/api/, '');
      const method = request.method();
      if (path === '/auth/me')
        return route.fulfill({
          json: {
            id: 'u0',
            name: 'Bos',
            email: 'bos@example.invalid',
            role,
            permissions: Object.values(PERMISSIONS),
          },
        });
      if (path === '/reports/settings') {
        if (method === 'PUT') {
          calls.settings.push(request.postDataJSON());
          ai = request.postDataJSON().aiChatAnalysis;
        }
        return route.fulfill({ json: { aiChatAnalysis: ai, aiReady: true } });
      }
      if (path === '/reports' && method === 'POST') {
        calls.create.push(request.postDataJSON());
        return route.fulfill({ json: REPORT });
      }
      if (path === '/reports') return route.fulfill({ json: [REPORT] });
      if (path === '/reports/costs') return route.fulfill({ json: COSTS });
      if (path === '/reports/trend') return route.fulfill({ json: TREND });
      if (path === '/reports/r-1') return route.fulfill({ json: REPORT });
      return route.fulfill({ json: {} });
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${baseURL}/reports`);
    await page.getByRole('heading', { name: 'Laporan', level: 1 }).waitFor();
    await page.getByText('Hubungi Budi Santoso hari ini').waitFor();
    for (const text of [
      '1 jam 35 menit',
      'Tidak ada balasan',
      'Siap daftar',
      'Harga atau modal',
      '30 orang (75% naik)',
      'Jangkauan nomor',
      'Tren 3 minggu terakhir',
      'Perlu dikejar (31)',
      'Nina Kurnia',
      'Unduh CSV',
      'Cetak atau simpan PDF',
      'Kecepatan membalas pelanggan',
      'Sampai 5 menit',
      'Tindak lanjut nomor yang tidak membalas',
      '50 (63%)',
      'Promo Desember',
      '22%',
      'Tingkat balas 27% (sebelumnya 20%)',
      '5 membalas setelah 3 hari',
      'Dari 150 nomor yang dicek',
      '6 dari 30',
      'Prospek dingin (45)',
      'Pelanggan diam sejak',
    ])
      assert.ok(await page.getByText(text).first().isVisible(), text);
    assert.equal(
      await page.getByRole('link', { name: 'Budi Santoso' }).first().getAttribute('href'),
      '/whatsapp?tab=chat&chat=c-1',
    );
    // Chat dari nomor yang sudah dihapus tidak diberi tautan.
    assert.equal(await page.getByRole('link', { name: 'Kontak Lama' }).count(), 0);
    assert.ok(await page.getByText('(arsip)').isVisible());

    // Kotak dikendalikan data server: klik, lalu tunggu jadi tercentang.
    await page.getByRole('checkbox').click();
    await page.locator('input[type="checkbox"]:checked').waitFor();
    await page.getByRole('button', { name: 'Buat laporan' }).click();
    await page.getByText('Laporan sedang disusun.').waitFor();
    assert.deepEqual(calls.settings, [{ aiChatAnalysis: true }]);
    assert.equal(calls.create.length, 1);
    const { from, to } = calls.create[0];
    assert.equal(new Date(from).getUTCDay(), 1, 'awal periode bawaan = Senin');
    assert.equal((Date.parse(to) - Date.parse(from)) / 86_400_000, 6);

    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.equal(overflow, 0, `halaman melebar ${overflow}px di ponsel`);
    if (process.env.SHOT_MOBILE)
      await page.screenshot({ path: process.env.SHOT_MOBILE, fullPage: true });

    await page.getByRole('link', { name: 'Biaya laporan' }).click();
    await page.getByRole('heading', { name: 'Biaya laporan', level: 1 }).waitFor();
    await page.getByText('Harga model gpt-4o-mini belum diisi').waitFor();
    for (const text of ['US$0,0093', 'Belum bisa dihitung', 'perkiraan dari harga sekarang'])
      assert.ok(await page.getByText(text).first().isVisible(), text);
    const wide = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    assert.equal(await wide(), 0, 'halaman biaya melebar di ponsel');
    if (process.env.SHOT_COSTS_MOBILE)
      await page.screenshot({ path: process.env.SHOT_COSTS_MOBILE, fullPage: true });
    await page.setViewportSize({ width: 1280, height: 800 });
    if (process.env.SHOT_COSTS)
      await page.screenshot({ path: process.env.SHOT_COSTS, fullPage: true });
    await page.getByRole('link', { name: 'Kembali ke Laporan' }).click();

    role = 'ADMIN';
    await page.reload();
    await page.getByText('Hubungi Budi Santoso hari ini').waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('button', { name: 'Buat laporan' }).count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS reports');
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
