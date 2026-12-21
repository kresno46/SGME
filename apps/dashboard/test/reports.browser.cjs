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
  withAi: true,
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
        evidence: 'Cara daftar gimana kak?',
      },
    ],
    stages: [
      { stage: 'BARU', count: 8 },
      { stage: 'SIAP_DAFTAR', count: 4 },
    ],
    objections: [{ objection: 'HARGA', count: 6 }],
    sentiment: [
      { sentiment: 'POSITIF', count: 6 },
      { sentiment: 'NETRAL', count: 3 },
      { sentiment: 'NEGATIF', count: 1 },
    ],
    openQuestions: [{ ...chat('c-1', 'Budi Santoso'), question: 'Biaya daftarnya berapa?' }],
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
    activity: {
      days: ['07', '08', '09', '10', '11', '12', '13'].map((d, i) => ({
        day: `2026-12-${d}`,
        contacted: [20, 25, 30, 15, 20, 10, 0][i],
        inbound: [5, 6, 7, 8, 9, 10, 5][i],
        outbound: [30, 35, 40, 30, 20, 10, 0][i],
      })),
      hours: {
        inbound: Array.from(
          { length: 24 },
          (_, h) => ({ 9: 10, 10: 5, 19: 20, 20: 30, 21: 10 })[h] ?? 0,
        ),
        outbound: Array.from({ length: 24 }, (_, h) => ({ 9: 60, 10: 70, 11: 50 })[h] ?? 0),
      },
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
    checked: { removed: 2 },
    summary: 'Chat aktif naik. Ada pelanggan siap daftar yang belum ditindaklanjuti.',
    actions: [
      {
        title: 'Hubungi Budi Santoso hari ini',
        reason: 'Sudah menanyakan cara daftar.',
        who: 'Rina Kartika',
        priority: 'SEGERA',
        chats: [chat('c-1', 'Budi Santoso')],
      },
    ],
    highlights: [{ title: 'Jangkauan naik', detail: '120 nomor dihubungi, naik dari 100.' }],
    problems: [
      {
        title: 'Balasan staf lambat',
        detail: '3 chat menunggu lebih dari 24 jam.',
        severity: 'TINGGI',
      },
    ],
    staffNotes: [
      {
        staff: 'Rina Kartika',
        strength: 'Jangkauan paling luas.',
        improvement: 'Waktu balas perlu dipercepat.',
      },
    ],
    customerVoice: 'Pelanggan banyak menanyakan biaya dan cara daftar.',
    decisions: ['Putuskan apakah promo Desember dilanjutkan.'],
    risks: ['Ada pesan yang menjanjikan profit.'],
    dataLimits: ['Hanya 10 chat yang sudah dibaca ulang untuk nada pelanggan.'],
  },
};

// Laporan lama: narasi tanpa bagian baru dan tanpa nada atau pertanyaan terbuka.
const REPORT_OLD = {
  ...REPORT,
  id: 'r-4',
  weekly: false,
  metrics: { ...REPORT.metrics, sentiment: undefined, openQuestions: undefined },
  narrative: {
    summary: 'Ringkasan laporan lama.',
    actions: [],
    risks: ['Risiko laporan lama.'],
    staffNotes: [{ staff: 'Rina Kartika', note: 'Catatan lama untuk staf.' }],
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
    const ANALYTICS = {
      range: {
        days: 30,
        from: '2026-11-18T00:00:00Z',
        to: '2026-12-17T00:00:00Z',
        model: 'LAST_TOUCH',
      },
      kpis: {
        leads: 42,
        contacted: 30,
        replies: 9,
        visitors: 0,
        storeClicks: 0,
        installsVerified: 0,
        registrationsVerified: 0,
        registrationsOperator: 3,
        activationsVerified: 0,
        conversionRate: null,
        spend: 0,
        spendSources: [],
        costPerLead: null,
        costPerRegistration: null,
        costPerActivatedUser: null,
        aiCostUsd: 0,
      },
      funnel: [],
      lanes: [],
      leadsGrowth: [],
      leadStatus: [{ status: 'NEW', count: 42 }],
      leadSources: [
        { source: 'IMPORT', count: 30 },
        { source: 'MANUAL', count: 12 },
      ],
      tiktok: {
        accountsTotal: 4,
        accountsActive: 3,
        tasksCreated: 120,
        sent: 88,
        replied: 9,
        outcomes: { browser: 70, manual: 18, pending: 15, unverified: 6, failed: 8, cancelled: 3 },
      },
      campaigns: [
        {
          id: 'k-1',
          name: 'Outreach Desember',
          lane: 'OUTBOUND',
          status: 'ACTIVE',
          spend: 0,
          spendSource: 'MANUAL',
          leads: 12,
          visitors: 0,
          registrations: 0,
          activations: 0,
          costPerLead: null,
          costPerRegistration: null,
          costPerActivatedUser: null,
          conversionRate: null,
        },
      ],
      accounts: [],
      operators: [],
    };
    const chatRef = { chatId: 'c-9', staffName: 'Rina Kartika', openable: true };
    const COMPLIANCE = {
      range: { days: 30, from: '2026-11-18T00:00:00Z', to: '2026-12-17T03:00:00Z' },
      dnc: {
        active: [
          { channel: 'PHONE', count: 14 },
          { channel: 'TIKTOK_DM', count: 3 },
        ],
        added: 5,
        addedByOptOut: 4,
      },
      blockedSends: 9,
      unverifiedDm: { count: 6, oldestAt: '2026-12-09T03:00:00Z' },
      consent: { leads: 42, granted: 17 },
      afterDnc: {
        total: 1,
        items: [
          {
            ...chatRef,
            contact: 'Wati Lestari',
            sentAt: '2026-12-14T03:00:00Z',
            listedAt: '2026-12-11T03:00:00Z',
            broadcast: false,
          },
        ],
      },
      claims: {
        total: 63,
        items: [
          {
            ...chatRef,
            chatId: 'c-10',
            contact: 'Joko Susilo',
            sentAt: '2026-12-15T03:00:00Z',
            label: 'Janji profit',
            quote:
              'dijamin_profit_tanpa_spasi_yang_panjang_sekali_untuk_menguji_lebar_layar_ponsel_30%',
          },
        ],
      },
    };
    const calls = {
      create: [],
      settings: [],
      live: [],
      rate: [],
      ask: [],
      compliance: [],
      drill: [],
    };
    const STAFF_ID = '11111111-1111-4111-8111-111111111111';
    const verdicts = {};
    const accuracy = () => ({
      right: Object.values(verdicts).filter((v) => v === 'RIGHT').length,
      wrong: Object.values(verdicts).filter((v) => v === 'WRONG').length,
      verdicts,
    });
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
      if (path === '/reports')
        return route.fulfill({
          json: [REPORT, { ...REPORT, id: 'r-3', weekly: false, withAi: false }, REPORT_OLD],
        });
      if (path === '/reports/costs') return route.fulfill({ json: COSTS });
      if (path === '/reports/ai-accuracy') return route.fulfill({ json: accuracy() });
      if (path.startsWith('/reports/insights/') && method === 'PUT') {
        const { verdict } = request.postDataJSON();
        const chatId = path.split('/')[3];
        calls.rate.push({ chatId, verdict });
        if (verdict) verdicts[chatId] = verdict;
        else delete verdicts[chatId];
        return route.fulfill({ json: accuracy() });
      }
      if (/^\/reports\/[^/]+\/ask$/.test(path)) {
        const { question } = request.postDataJSON();
        calls.ask.push({ id: path.split('/')[2], question });
        return route.fulfill({
          json: question.includes('bonus')
            ? { answer: 'Laporan tidak memuat data bonus.', enoughData: false }
            : { answer: 'Kejar Budi Santoso dulu, dia siap daftar.', enoughData: true },
        });
      }
      if (path === '/reports/live') {
        calls.live.push(Object.fromEntries(new URL(request.url()).searchParams));
        return route.fulfill({ json: { ...REPORT, id: 'live', withAi: false } });
      }
      if (path === '/reports/trend') return route.fulfill({ json: TREND });
      if (path === '/analytics/report') {
        assert.equal(new URL(route.request().url()).searchParams.get('includeUnassigned'), 'true');
        return route.fulfill({ json: ANALYTICS });
      }
      if (path === '/reports/compliance') {
        calls.compliance.push(Object.fromEntries(new URL(request.url()).searchParams));
        return route.fulfill({ json: COMPLIANCE });
      }
      if (path.endsWith('/detail')) {
        calls.drill.push({ path, ...Object.fromEntries(new URL(request.url()).searchParams) });
        return route.fulfill({
          json: {
            total: 201,
            items: [
              {
                id: 'd-1',
                title: 'Nina Kurnia',
                detail: 'Staf A',
                at: '2026-12-15T03:00:00Z',
                atLabel: 'Dihubungi',
                href: '/whatsapp?tab=chat&chat=c-9',
              },
              {
                id: 'd-2',
                title: 'kontak_lama_tanpa_spasi_yang_panjang_sekali_untuk_menguji_dialog_di_ponsel',
                detail: 'Staf A, chat diarsipkan',
                at: null,
                atLabel: '',
                href: null,
              },
            ],
          },
        });
      }
      if (path === '/users/assignable')
        return route.fulfill({ json: [{ id: STAFF_ID, name: 'Rina Kartika' }] });
      if (path === '/tiktok-accounts') return route.fulfill({ json: { items: [] } });
      if (path === '/campaigns') return route.fulfill({ json: { items: [] } });
      if (path === '/reports/r-1') return route.fulfill({ json: REPORT });
      if (path === '/reports/r-4') return route.fulfill({ json: REPORT_OLD });
      if (path === '/reports/r-3')
        return route.fulfill({ json: { ...REPORT, id: 'r-3', weekly: false, withAi: false } });
      return route.fulfill({ json: {} });
    });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${baseURL}/reports`);
    await page.getByRole('heading', { name: 'Reporting', level: 1 }).waitFor();
    await page.getByText('Hasil menghubungi nomor').first().waitFor();
    // Grafik jam sibuk dilipat: intinya terlihat di judulnya, grafiknya muncul setelah dibuka.
    await page.getByText('Ritme harian dan jam sibuk').first().click();
    for (const text of [
      '1 jam 35 menit',
      'Hasil menghubungi nomor',
      'Tren 3 minggu terakhir',
      'Perlu dihubungi lagi (31)',
      'Nina Kurnia',
      'Unduh CSV',
      'Cetak atau simpan PDF',
      'Kecepatan membalas pelanggan',
      'Sampai 5 menit',
      'Promo Desember',
      '22%',
      'Kesimpulan',
      'Tingkat balas 27%, sebanding dengan rata-rata 3 minggu (29%).',
      '50 dari 80 nomor yang tidak membalas belum pernah dihubungi lagi (63%)',
      '3 chat menunggu balasan staf lebih dari 24 jam',
      '10 nomor masih menunggu balasan',
      'dari rata-rata 3 minggu (29%)',
      '5 dari yang tidak membalas akhirnya membalas setelah lewat 3 hari',
      'dari 150 nomor yang dicek (15%)',
      'Perlu tindakan',
      'Klaim terlarang (1)',
      'Per staf',
      'Rata-rata 3 minggu',
      '60% pesan pelanggan dibalas dalam 1 jam',
      'Cara menghitung angka di halaman ini',
      'Ritme harian dan jam sibuk',
      'Nomor dihubungi per hari',
      'Tersibuk jam 19.00–22.00 WIB',
      'Tersibuk jam 09.00–12.00 WIB',
      'Pelanggan paling sering mengirim pesan jam 19.00–22.00 WIB (80% dari pesan masuk). Staf paling banyak mengirim jam 09.00–12.00.',
      'Calon pelanggan yang lama diam (45)',
      'Pelanggan diam sejak',
    ])
      assert.ok(await page.getByText(text).first().isVisible(), text);
    assert.equal(
      await page.getByRole('link', { name: 'Nina Kurnia' }).first().getAttribute('href'),
      '/whatsapp?tab=chat&chat=c-9',
    );
    // Chat dari nomor yang sudah dihapus tidak diberi tautan.
    assert.equal(await page.getByRole('link', { name: 'Kontak Lama' }).count(), 0);
    assert.ok(await page.getByText('(arsip)').isVisible());

    // Tab Langsung tidak pernah memuat bagian AI, walau AI nyala di server.
    for (const text of [
      'Ringkasan dan langkah berikutnya',
      'Perjalanan pelanggan',
      'Pelanggan prioritas',
      'Berminat (AI)',
      'Dibaca AI',
      'Ditulis AI',
      'Analisis AI dari isi chat',
      'Tanya AI tentang laporan ini',
      'Dasar dari pesan pelanggan',
    ])
      assert.equal(
        await page.getByText(text).count(),
        0,
        `${text} tidak boleh ada di tab Angka terbaru`,
      );
    // Laporan langsung: muncul tanpa menekan tombol apa pun, bawaannya 7 hari terakhir.
    assert.ok(calls.live.length >= 1);
    const { from, to } = calls.live[0];
    assert.equal((Date.parse(to) - Date.parse(from)) / 86_400_000, 6);
    assert.equal(
      await page.getByRole('link', { name: 'Unduh CSV' }).getAttribute('href'),
      `/api/reports/live/export?from=${from}&to=${to}`,
    );
    // Angka yang diklik membuka daftarnya, dengan filter yang sama dengan angkanya.
    const opens = async (label, expected) => {
      await page.getByRole('button', { name: new RegExp(`lihat daftar: ${label}$`) }).click();
      const dialog = page.getByRole('dialog', { name: label });
      await dialog.getByText('Ditampilkan 2 dari 201.').waitFor();
      const call = calls.drill.at(-1);
      for (const [key, value] of Object.entries(expected))
        assert.equal(call[key], value, `${label}: ${key}`);
      return dialog;
    };
    const closes = async (dialog) => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    };
    for (const [label, metric] of [
      ['Nomor dihubungi', 'contacted'],
      ['Menunggu balasan lebih dari 24 jam', 'unanswered'],
      ['Chat aktif', 'activeChats'],
      ['Chat baru', 'newChats'],
      ['Membalas', 'replied'],
      ['Tidak membalas', 'notReplied'],
      ['Belum dihubungi lagi', 'noFollowUp'],
      ['1 kali', 'followedOnce'],
      ['2 kali atau lebih', 'followedMore'],
    ]) {
      const dialog = await opens(label, { path: '/reports/live/detail', metric, from, to });
      assert.equal(
        await dialog.getByRole('link', { name: /Nina Kurnia/ }).getAttribute('href'),
        '/whatsapp?tab=chat&chat=c-9',
      );
      assert.equal(await dialog.getByRole('link', { name: /kontak_lama/ }).count(), 0);
      await closes(dialog);
    }

    // Filter staf ikut ke angka, ke daftar, dan ke CSV.
    await page.locator('#filter-staff').click();
    await page.getByRole('option', { name: 'Rina Kartika' }).click();
    await page.waitForTimeout(500);
    assert.equal(calls.live.at(-1).staffId, STAFF_ID);
    assert.match(
      await page.getByRole('link', { name: 'Unduh CSV' }).getAttribute('href'),
      new RegExp(`staffId=${STAFF_ID}`),
    );
    // Patokan mingguan adalah angka semua staf.
    assert.equal(await page.getByText('Rata-rata 3 minggu').count(), 0);
    await closes(await opens('Chat aktif', { metric: 'activeChats', staffId: STAFF_ID }));
    await page.locator('#filter-staff').click();
    await page.getByRole('option', { name: 'Semua staf' }).click();

    // Mengubah tanggal langsung meminta angka baru.
    const before = calls.live.length;
    await page.getByRole('button', { name: 'Atur tanggal' }).click();
    await page.locator('#filter-from').fill(from.slice(0, 8) + '01');
    await page.waitForTimeout(500);
    assert.ok(calls.live.length > before, 'ganti tanggal memuat ulang');
    assert.equal(calls.live.at(-1).from, from.slice(0, 8) + '01');

    // Tab Tersimpan: laporan terbaru (dengan AI) terbuka, ditandai jelas.
    await page.getByRole('tab', { name: 'Laporan tersimpan' }).click();
    await page.getByText('Dengan AI', { exact: true }).first().waitFor();
    // Laporan tersimpan adalah snapshot, jadi angkanya tidak bisa diklik.
    assert.equal(await page.getByRole('button', { name: /lihat daftar/ }).count(), 0);
    for (const text of [
      'Ringkasan dan langkah berikutnya',
      'Ditulis AI',
      '2 kalimat dari AI tidak ditampilkan karena angkanya tidak bisa dipastikan dari data.',
      'Angka dari data chat',
      'Analisis AI dari isi chat',
      'Dibaca AI',
      'Hubungi Budi Santoso hari ini',
      'Perjalanan pelanggan',
      'Pelanggan prioritas',
      'Siap daftar',
      'Berminat (AI)',
      '6 dari 30',
      'Berminat menurut AI: 6 dari 30 balasan yang sudah dibaca.',
    ])
      assert.ok(await page.getByText(text).first().isVisible(), text);
    assert.equal(
      await page.getByRole('link', { name: 'Unduh CSV' }).getAttribute('href'),
      '/api/reports/r-1/export',
    );
    // Laporan lama (narasi tanpa bagian baru) tetap terbaca.
    await page.getByLabel('Laporan yang ditampilkan').selectOption('r-4');
    await page.getByText('Ringkasan laporan lama.').waitFor();
    await page.getByText('Catatan lama untuk staf.').waitFor();
    await page.getByText('Risiko laporan lama.').waitFor();
    for (const text of ['Sorotan dan masalah', 'Suara pelanggan', 'Perlu diputuskan'])
      assert.equal(await page.getByText(text).count(), 0, `${text} tidak ada di laporan lama`);

    // Laporan tersimpan tanpa AI: ditandai "Tanpa AI" dan semua bagian AI hilang.
    await page.getByLabel('Laporan yang ditampilkan').selectOption('r-3');
    await page.getByText('Tanpa AI', { exact: true }).first().waitFor();
    await page.getByText('Hasil menghubungi nomor').first().waitFor();
    for (const text of [
      'Ringkasan dan langkah berikutnya',
      'Perjalanan pelanggan',
      'Pelanggan prioritas',
      'Berminat (AI)',
      'Dibaca AI',
      'Analisis AI dari isi chat',
      'Tanya AI tentang laporan ini',
      'Dasar dari pesan pelanggan',
    ])
      assert.equal(
        await page.getByText(text).count(),
        0,
        `${text} tidak boleh ada di laporan tanpa AI`,
      );
    assert.equal(
      await page.getByRole('link', { name: 'Unduh CSV' }).getAttribute('href'),
      '/api/reports/r-3/export',
    );
    await page.getByLabel('Laporan yang ditampilkan').selectOption('r-1');
    await page.getByText('Dengan AI', { exact: true }).first().waitFor();

    // Bukti, penilaian staf, dan tanya AI hanya ada di laporan tersimpan dengan AI.
    await page.getByText('Dasar dari pesan pelanggan: “Cara daftar gimana kak?”').waitFor();
    const unrated = page.getByText('Belum ada analisis yang dinilai. Tandai Benar atau Salah');
    await unrated.waitFor();
    await page.getByRole('button', { name: 'Benar', exact: true }).click();
    await page.getByText('Menurut penilaian staf, 1 dari 1 analisis AI benar (100%).').waitFor();
    await page.getByRole('button', { name: 'Salah', exact: true }).click();
    await page.getByText('Menurut penilaian staf, 0 dari 1 analisis AI benar (0%).').waitFor();
    await page.getByRole('button', { name: 'Salah', exact: true }).click(); // klik lagi: hapus penilaian
    await unrated.waitFor();
    assert.deepEqual(
      calls.rate.map((r) => `${r.chatId}:${r.verdict}`),
      ['c-1:RIGHT', 'c-1:WRONG', 'c-1:null'],
    );

    for (const text of [
      'Segera',
      'Sorotan dan masalah',
      'Jangkauan naik',
      'Dampak tinggi',
      'Analisis per staf',
      'Jangkauan paling luas.',
      'Suara pelanggan',
      'Pelanggan banyak menanyakan biaya dan cara daftar.',
      'Nada pelanggan (10 chat dibaca)',
      'Positif',
      'Pertanyaan yang belum dijawab (1)',
      '“Biaya daftarnya berapa?”',
      'Untuk atasan',
      'Putuskan apakah promo Desember dilanjutkan.',
      'Keterbatasan data',
    ])
      assert.ok(await page.getByText(text).first().isVisible(), text);

    assert.ok(await page.getByText('Tanya AI tentang laporan ini').isVisible());
    assert.ok(await page.getByText('Dijawab AI').isVisible());
    assert.equal(await page.getByRole('button', { name: 'Tanya', exact: true }).isDisabled(), true);
    await page
      .getByRole('button', { name: 'Siapa yang paling perlu dihubungi lagi sekarang?' })
      .click();
    await page.getByText('Kejar Budi Santoso dulu, dia siap daftar.').waitFor();
    await page.getByLabel('Pertanyaan').fill('Berapa bonus staf bulan ini?');
    await page.getByRole('button', { name: 'Tanya', exact: true }).click();
    await page.getByText('Laporan tidak memuat data bonus.').waitFor();
    await page.getByText('Data laporan tidak cukup').waitFor();
    assert.deepEqual(
      calls.ask.map((a) => a.id),
      ['r-1', 'r-1'],
    );
    assert.equal(calls.ask[0].question, 'Siapa yang paling perlu dihubungi lagi sekarang?');

    // Kotak AI dikendalikan data server: klik, lalu tunggu jadi tercentang; Buat laporan menyimpannya.
    await page.getByRole('checkbox').click();
    await page.locator('input[type="checkbox"]:checked').waitFor();
    assert.deepEqual(calls.settings, [{ aiChatAnalysis: true }]);
    await page.getByRole('button', { name: 'Buat laporan dengan AI', exact: true }).click();
    await page.getByText('Laporan sedang disusun.').first().waitFor();
    assert.equal(calls.create.length, 1);
    const made = calls.create[0];
    assert.equal(new Date(made.from).getUTCDay(), 1, 'awal periode bawaan = Senin');

    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.equal(overflow, 0, `halaman melebar ${overflow}px di ponsel`);
    if (process.env.SHOT_MOBILE)
      await page.screenshot({ path: process.env.SHOT_MOBILE, fullPage: true });

    await page.getByRole('tab', { name: 'Laporan tersimpan' }).click();
    await page.getByRole('link', { name: 'Lihat biaya laporan' }).click();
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
    await page.getByRole('link', { name: 'Kembali ke Reporting' }).click();

    // Satu menu di sidebar, empat bagian di dalamnya, masing-masing dengan isinya sendiri.
    const menu = page.getByRole('navigation', { name: 'Navigasi utama' });
    await menu.getByRole('link', { name: 'Reporting' }).waitFor();
    for (const name of ['Laporan', 'Analitik'])
      assert.equal(await menu.getByRole('link', { name, exact: true }).count(), 0, name);
    const sections = page.getByRole('navigation', { name: 'Bagian reporting' });
    const parts = [
      {
        label: 'Prospek',
        path: 'leads',
        drills: [
          ['Prospek baru', { path: '/analytics/report/detail', metric: 'leads' }],
          ['Prospek baru dari .+', { metric: 'source', value: 'IMPORT' }, true],
          ['Prospek berstatus .+', { metric: 'status', value: 'NEW' }],
        ],
        has: ['Outreach Desember', 'Sumber prospek', 'Status prospek', 'Biaya per prospek'],
        not: ['Hasil tugas DM', 'Performa akun TikTok'],
      },
      {
        label: 'TikTok',
        path: 'tiktok',
        drills: [
          ['Tugas DM dibuat', { path: '/analytics/report/detail', metric: 'tasks' }],
          ['DM terkirim', { metric: 'sent', includeUnassigned: 'true' }],
          ['Balasan dicatat', { metric: 'replied' }],
          ['Terkirim lewat browser', { metric: 'outcome', value: 'browser' }],
          ['Gagal', { metric: 'outcome', value: 'failed' }],
        ],
        has: [
          'Hasil tugas DM',
          'Terkirim lewat browser',
          'Terkirim menurut operator',
          'dari 4 akun',
        ],
        not: ['Outreach Desember', 'Biaya per prospek'],
      },
      {
        label: 'Aturan & izin',
        path: 'compliance',
        drills: [
          ['Masuk daftar periode ini', { path: '/reports/compliance/detail', metric: 'dncAdded' }],
        ],
        has: [
          'Wati Lestari',
          'Joko Susilo',
          'Janji profit',
          'Ditampilkan 1 yang terbaru dari 63.',
          '4 karena pelanggan minta berhenti',
          'Izin kontak prospek',
        ],
        not: ['Hasil tugas DM'],
      },
    ];
    for (const part of parts) {
      await sections.getByRole('link', { name: part.label, exact: true }).click();
      await page.waitForURL(new RegExp(`/reports/${part.path}$`));
      await page.getByText(part.has[0]).first().waitFor();
      for (const text of part.has)
        assert.ok(await page.getByText(text).first().isVisible(), `${part.label}: ${text}`);
      for (const text of part.not)
        assert.equal(await page.getByText(text).count(), 0, `${part.label} tidak memuat ${text}`);
      assert.equal(
        await sections
          .getByRole('link', { name: part.label, exact: true })
          .getAttribute('aria-current'),
        'page',
      );
      assert.equal(
        await menu.getByRole('link', { name: 'Reporting' }).getAttribute('aria-current'),
        'page',
      );
      // Halaman campaign disembunyikan, jadi namanya tidak boleh jadi tautan mati.
      assert.equal(await page.getByRole('link', { name: 'Outreach Desember' }).count(), 0);
      for (const [label, expected, first] of part.drills) {
        const button = page
          .getByRole('button', { name: new RegExp(`lihat daftar: ${label}$`) })
          .first();
        await button.click();
        const dialog = page.getByRole('dialog');
        await dialog.getByText('Ditampilkan 2 dari 201.').waitFor();
        const call = calls.drill.at(-1);
        for (const [key, value] of Object.entries(expected))
          assert.equal(call[key], value, `${part.label} ${label}: ${key}`);
        assert.match(call.from, /^\d{4}-\d{2}-\d{2}$/, `${part.label} ${label}: from`);
        await closes(dialog);
      }
      const shot = process.env.SHOT_TABS;
      if (shot) await page.screenshot({ path: `${shot}/${part.path}.png`, fullPage: true });
      await page.setViewportSize({ width: 375, height: 800 });
      await page.waitForTimeout(300);
      assert.equal(await wide(), 0, `bagian ${part.label} melebar di ponsel`);
      if (shot) await page.screenshot({ path: `${shot}/${part.path}-mobile.png`, fullPage: true });
      const small = page.getByRole('button', { name: /lihat daftar/ }).first();
      const box = await small.boundingBox();
      assert.ok(
        box.width >= 44 && box.height >= 44,
        `${part.label}: target sentuh ${box.width}x${box.height}`,
      );
      await small.click();
      const sheet = page.getByRole('dialog');
      await sheet.getByText('Ditampilkan 2 dari 201.').waitFor();
      await page.waitForTimeout(300);
      assert.equal(
        await sheet.evaluate((el) => el.scrollWidth - el.clientWidth),
        0,
        `dialog ${part.label} melebar di ponsel`,
      );
      if (shot) await page.screenshot({ path: `${shot}/${part.path}-dialog-mobile.png` });
      await closes(sheet);
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    await page.getByRole('button', { name: '7 hari' }).click();
    await page.waitForTimeout(300);
    const week = calls.compliance.at(-1);
    assert.equal((Date.parse(week.to) - Date.parse(week.from)) / 86_400_000, 6);

    role = 'ADMIN';
    await page.reload();
    await page.getByText('Wati Lestari').waitFor({ state: 'detached' });
    await page.goto(`${baseURL}/reports`);
    await page.getByText('Hasil menghubungi nomor').first().waitFor({ state: 'detached' });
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
