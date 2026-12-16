import {
  activity,
  campaigns,
  outreach,
  replySpeed,
  type Conversation,
  type Period,
} from './report-metrics';

const H = 3_600_000;
const D = 24 * H;
const from = new Date('2026-12-07T00:00:00Z');
const period: Period = {
  from,
  to: new Date(from.getTime() + 7 * D),
  asOf: new Date(from.getTime() + 7 * D),
};
const at = (ms: number) => new Date(from.getTime() + ms);

type Msg = ['OUT' | 'IN', number, string?];
let n = 0;
function conv(ownerId: string, msgs: Msg[], stage?: string): Conversation {
  const messages = msgs.map(([d, ms, status]) => ({
    direction: d === 'OUT' ? ('OUTBOUND' as const) : ('INBOUND' as const),
    status: status ?? 'SENT',
    body: 'x',
    sentAt: at(ms),
  }));
  n++;
  return {
    ref: { chatId: `c${n}`, contact: `K${n}`, staffName: ownerId, openable: true },
    ownerId,
    phone: `628${n}`,
    firstAt: messages[0]!.sentAt,
    messages,
    insight: stage
      ? {
          analyzedThrough: at(0),
          stage,
          interest: 'LOW',
          objections: [],
          summary: '',
          nextAction: '',
        }
      : null,
    history: [],
  };
}

const run = (conversations: Conversation[], asOf = period.asOf) =>
  outreach({
    conversations,
    period,
    asOf,
    checks: [],
    blocked: [],
    names: new Map([['a', 'Ani']]),
  });

describe('outreach', () => {
  it('membedakan membalas, menunggu, tidak membalas, dan balasan terlambat', () => {
    const asOf = at(4 * D);
    const { total, staff } = run(
      [
        conv(
          'a',
          [
            ['OUT', 1 * H],
            ['IN', 3 * H],
          ],
          'TERTARIK',
        ),
        conv('a', [
          ['OUT', 1 * H],
          ['IN', 1 * H + 2 * D],
        ]),
        conv('a', [
          ['OUT', 1 * H],
          ['IN', 1 * H + 3.5 * D],
        ]),
        conv('a', [['OUT', 1 * H]]),
        conv('a', [['OUT', 2 * D]]),
        conv('a', [
          ['IN', 1 * H],
          ['OUT', 2 * H],
        ]),
      ],
      asOf,
    );
    expect(total).toMatchObject({
      contacted: 5,
      replied: 2,
      waiting: 1,
      notReplied: 2,
      lateReplies: 1,
      interested: 1,
      analyzedReplies: 1,
    });
    expect(total.medianReplyMinutes).toBe(Math.round((120 + 2 * 1440) / 2));
    expect(staff).toHaveLength(1);
    expect(staff[0]).toMatchObject({ userId: 'a', name: 'Ani', contacted: 5 });
  });

  it('pesan pertama yang gagal terkirim tidak dihitung sebagai menghubungi', () => {
    const { total } = run([
      conv('a', [
        ['OUT', 1 * H, 'FAILED'],
        ['IN', 2 * H],
      ]),
    ]);
    expect(total.contacted).toBe(0);
  });

  it('chat yang dimulai sebelum periode tidak masuk', () => {
    const { total } = run([
      conv('a', [
        ['OUT', -2 * D],
        ['IN', 1 * H],
      ]),
    ]);
    expect(total.contacted).toBe(0);
  });

  it('menghitung cek nomor dan penerima yang dilewati per staf', () => {
    const { total, staff } = outreach({
      conversations: [],
      period,
      asOf: period.asOf,
      checks: [
        { ownerId: 'a', registered: true },
        { ownerId: 'a', registered: false },
        { ownerId: 'b', registered: false },
      ],
      blocked: [
        { ownerId: 'a', kind: 'skipped' },
        { ownerId: 'a', kind: 'failed' },
      ],
      names: new Map([['a', 'Ani']]),
    });
    expect(total).toMatchObject({ checked: 3, notOnWhatsapp: 2, skipped: 1, failed: 1 });
    expect(staff.map((s) => [s.name, s.checked, s.notOnWhatsapp])).toEqual([
      ['Ani', 2, 1],
      ['Staf', 1, 1],
    ]);
  });
});

describe('tindak lanjut staf', () => {
  it('menghitung hanya pesan yang berjarak 6 jam atau lebih, dan hanya di dalam batas 3 hari', () => {
    const asOf = at(6 * D);
    const { total } = run(
      [
        // suara lalu teks berdekatan: satu kontak, tanpa tindak lanjut
        conv('a', [
          ['OUT', 1 * H],
          ['OUT', 1 * H + 60_000],
        ]),
        conv('a', [
          ['OUT', 1 * H],
          ['OUT', 1 * H + 60_000],
          ['OUT', 9 * H],
        ]),
        conv('a', [
          ['OUT', 1 * H],
          ['OUT', 9 * H],
          ['OUT', 1 * D + 2 * H],
          ['OUT', 3.5 * D],
        ]),
      ],
      asOf,
    );
    expect(total).toMatchObject({ notReplied: 3, noFollowUp: 1, followedOnce: 1, followedMore: 1 });
  });

  it('yang masih menunggu tidak dinilai tindak lanjutnya', () => {
    const { total } = run([conv('a', [['OUT', 1 * H]])], at(1 * D));
    expect(total).toMatchObject({ waiting: 1, noFollowUp: 0 });
  });
});

describe('replySpeed', () => {
  it('membagi balasan ke kelompok waktu tanpa tumpang tindih', () => {
    const mins = (m: number) => m * 60_000;
    const r = replySpeed(
      [
        conv('a', [
          ['IN', 0],
          ['OUT', mins(5)],
          ['IN', 1 * D],
          ['OUT', 1 * D + mins(30)],
        ]),
        conv('a', [
          ['IN', 0],
          ['OUT', mins(90)],
        ]),
        conv('b', [
          ['IN', 0],
          ['OUT', 30 * H],
        ]),
      ],
      period,
      new Map([['a', 'Ani']]),
    );
    expect(r.total).toEqual({ within5: 1, within60: 1, within1440: 1, over1440: 1 });
    expect(r.staff[0]).toMatchObject({
      userId: 'a',
      name: 'Ani',
      within5: 1,
      within60: 1,
      within1440: 1,
    });
  });
});

describe('campaigns', () => {
  it('menghitung balasan dalam 3 hari dari nomor yang sama pada staf yang sama', () => {
    const c1 = conv('a', [
      ['OUT', 1 * H],
      ['IN', 2 * H],
    ]);
    c1.phone = '6281';
    const c2 = conv('a', [
      ['OUT', 1 * H],
      ['IN', 1 * H + 4 * D],
    ]);
    c2.phone = '6282';
    const c3 = conv('b', [
      ['OUT', 1 * H],
      ['IN', 2 * H],
    ]);
    c3.phone = '6281';
    const r = (phone: string, ownerId = 'a') => ({
      broadcastId: 'b1',
      name: 'Promo',
      message: 'Halo',
      ownerId,
      phone,
      sentAt: at(1 * H),
    });
    const [row] = campaigns(
      [r('6281'), r('6282'), r('6283')],
      [c1, c2, c3],
      at(5 * D),
      new Map([['a', 'Ani']]),
    );
    expect(row).toMatchObject({ staffName: 'Ani', sent: 3, replied: 1, waiting: 0, notReplied: 2 });
    const [fresh] = campaigns([r('6283')], [], at(2 * D), new Map());
    expect(fresh).toMatchObject({ waiting: 1, notReplied: 0 });
  });
});

describe('activity', () => {
  it('menghitung per hari dan per jam menurut WIB, hanya pesan terkirim di dalam periode', () => {
    // from = 07.00 WIB, jadi tiap hari berganti pukul 17.00 UTC.
    const out = activity(
      [
        conv('a', [
          ['OUT', 1 * H], // 08.00 WIB hari 1: nomor dihubungi
          ['IN', 2 * H], // 09.00 WIB
          ['OUT', 20 * H], // 03.00 WIB hari 2
          ['OUT', 3 * H, 'FAILED'], // gagal: tidak dihitung
          ['IN', 8 * D], // di luar periode
        ]),
        conv('b', [
          ['IN', 1 * H],
          ['OUT', 2 * H],
        ]), // pelanggan yang menghubungi duluan: bukan nomor dihubungi
      ],
      period,
    );
    expect(out.days).toHaveLength(7);
    expect(out.days.map((d) => d.day)[0]).toBe('2026-12-07');
    expect(out.days[0]).toEqual({ day: '2026-12-07', contacted: 1, inbound: 2, outbound: 2 });
    expect(out.days[1]).toMatchObject({ day: '2026-12-08', outbound: 1 });
    expect(out.hours.inbound[8]).toBe(1);
    expect(out.hours.inbound[9]).toBe(1);
    expect(out.hours.outbound[8]).toBe(1);
    expect(out.hours.outbound[3]).toBe(1);
    expect(out.hours.inbound.reduce((a, b) => a + b)).toBe(2);
  });
  it('periode yang tidak berawal tengah malam WIB tidak membuat error', () => {
    const odd = { ...period, from: new Date(period.from.getTime() + 2 * H) };
    expect(() => activity([conv('a', [['OUT', 3 * H]])], odd)).not.toThrow();
  });
});
