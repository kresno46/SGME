// Run against the local dashboard. Every API request is mocked; no WhatsApp message is ever sent.
// node apps/dashboard/test/whatsapp-inbox-files.browser.cjs   (BROWSER_EXECUTABLE=<chrome> on macOS/Linux)
const { chromium } = require('playwright-core');
const { PERMISSIONS } = require('@smge/shared');
const assert = require('node:assert/strict');

const baseURL = process.env.DASHBOARD_TEST_URL || 'http://localhost:3000';
const executablePath =
  process.env.BROWSER_EXECUTABLE ||
  (process.platform === 'win32'
    ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
    : undefined);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const SESSION = {
  id: 'sess-1',
  label: 'Telkomsel',
  chatCount: 1,
  historySyncedAt: null,
  historySyncing: false,
  historyChats: 0,
  historyError: null,
  status: 'WORKING',
  connectedNumber: '+62•••••••7890',
  connectedName: 'Nomor Uji',
  problem: null,
  eventsOutdated: false,
  connectionLost: false,
  duplicateBlocked: false,
  lockedNumber: null,
  usage: { newChats: 0, scheduled: 0 },
};
const CHAT = {
  id: 'c-1',
  contactName: 'Arya',
  contactPhone: '6281234567890',
  unreadCount: 0,
  lastMessageAt: '2026-12-11T08:23:00Z',
  lastMessagePreview: '[Lampiran: audio/ogg; codecs=opus]',
  session: { id: 'sess-1', label: 'Telkomsel' },
  owner: null,
  mine: true,
};
const msg = (id, body, media) => ({
  id,
  direction: 'INBOUND',
  status: 'RECEIVED',
  body,
  failureReason: null,
  sentAt: '2026-12-11T08:22:00Z',
  media,
});
const MESSAGES = [
  msg('m-img', '[Lampiran: image/jpeg]', { mimetype: 'image/jpeg', filename: null, size: 204 }),
  // WhatsApp mengisi isi pesan dokumen dengan nama berkasnya.
  msg('m-pptx', 'Perbandingan_Sertifikasi_AI_BNSP.pptx', {
    mimetype: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    filename: 'Perbandingan_Sertifikasi_AI_BNSP.pptx',
    size: 2516582,
  }),
  msg('m-pdf', 'Laporan Q3.pdf', {
    mimetype: 'application/pdf',
    filename: 'Laporan Q3.pdf',
    size: 90000,
  }),
  msg('m-ogg', '[Lampiran: audio/ogg; codecs=opus]', {
    mimetype: 'audio/ogg',
    filename: null,
    size: 12000,
  }),
  msg('m-big', '[Lampiran: video/mp4]', null),
];

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
    await context.addCookies([{ name: 'smge_rt', value: 'mock', url: baseURL }]);
    await context.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
      if (path === '/auth/me')
        return route.fulfill({
          json: {
            id: 'wa-ui',
            name: 'Tester',
            email: 'test@example.invalid',
            role: 'MARKETING_OPERATOR',
            permissions: Object.values(PERMISSIONS),
          },
        });
      if (path === '/whatsapp/config')
        return route.fulfill({
          json: {
            enabled: true,
            maxSessionsPerUser: 3,
            singleSession: false,
            contactsSync: false,
            newChatsPerDay: 20,
            historySync: false,
            historyDays: 30,
            broadcast: { enabled: false },
          },
        });
      if (path === '/whatsapp/sessions') return route.fulfill({ json: [SESSION] });
      if (path === '/whatsapp/sessions/health')
        return route.fulfill({ json: { linked: 1, connectionLost: false, lostLabels: [] } });
      if (path === '/whatsapp/chats')
        return route.fulfill({
          json: { items: [CHAT], total: 1, page: 1, pageSize: 30, totalPages: 1, unreadTotal: 0 },
        });
      if (path === '/whatsapp/chats/c-1')
        return route.fulfill({
          json: { chat: CHAT, messages: MESSAGES, canReply: true, replyBlockedReason: null },
        });
      if (path === '/whatsapp/chats/c-1/read') return route.fulfill({ json: { ok: true } });
      if (path.startsWith('/whatsapp/messages/'))
        return route.fulfill({ body: PNG, contentType: 'image/png' });
      return route.fulfill({ status: 404, json: { message: `mock: ${path}` } });
    });

    const page = await context.newPage();
    await page.goto(`${baseURL}/whatsapp`);
    // Pratinjau daftar chat untuk pesan suara.
    await page.getByRole('button', { name: /Arya/ }).first().waitFor();
    assert.ok(await page.getByText('Suara', { exact: true }).first().isVisible());
    await page.getByRole('button', { name: /Arya/ }).first().click();

    const pptx = page.getByText('Perbandingan_Sertifikasi_AI_BNSP.pptx', { exact: true });
    await pptx.waitFor();
    // Nama berkas tampil sekali (di kartu), tidak lagi sebagai teks isi pesan; ukurannya ikut.
    assert.equal(await pptx.count(), 1);
    assert.ok(await page.getByText('2,4 MB', { exact: true }).isVisible());

    const links = async (id) => page.locator(`a[href^="/api/whatsapp/messages/${id}/media"]`);
    // Dokumen Office: tidak ada pratinjau, hanya Unduh.
    assert.equal(await (await links('m-pptx')).count(), 1);
    assert.equal(
      await (await links('m-pptx')).first().getAttribute('href'),
      '/api/whatsapp/messages/m-pptx/media?download=1',
    );
    // PDF: Pratinjau di tab baru + Unduh.
    const pdf = page.getByRole('link', { name: 'Pratinjau' });
    assert.equal(await pdf.count(), 1);
    assert.equal(await pdf.getAttribute('href'), '/api/whatsapp/messages/m-pdf/media');
    assert.equal(await pdf.getAttribute('target'), '_blank');
    assert.equal(await (await links('m-pdf')).count(), 2);
    // Suara: pemutar bawaan + Unduh.
    assert.equal(await page.locator('audio[src="/api/whatsapp/messages/m-ogg/media"]').count(), 1);
    assert.equal(await (await links('m-ogg')).count(), 1);
    // Gambar tetap tampil dan sekarang punya Unduh.
    assert.equal(await page.locator('img[src="/api/whatsapp/messages/m-img/media"]').count(), 1);
    assert.equal(
      await page.locator('a[href="/api/whatsapp/messages/m-img/media?download=1"]').count(),
      1,
    );
    // Lampiran yang tidak tersimpan (terlalu besar, unduhan gagal) tetap berupa penanda teks.
    assert.ok(await page.getByText('[Lampiran: video/mp4]').isVisible());

    await page.screenshot({ path: process.env.SHOT || undefined });
    console.log('PASS whatsapp-inbox-files');
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
