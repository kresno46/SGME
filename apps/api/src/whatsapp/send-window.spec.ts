import { nextSendWindow } from './send-window';

/** Waktu WIB. 2026-12-01 adalah hari Selasa. */
const wib = (s: string) => new Date(`${s}+07:00`);

describe('nextSendWindow', () => {
  it('membuka Senin sampai Sabtu pukul 08.00 sampai sebelum 18.00 WIB', () => {
    expect(nextSendWindow(wib('2026-12-01T08:00:00'))).toBeNull();
    expect(nextSendWindow(wib('2026-12-05T17:59:59'))).toBeNull(); // Sabtu
    expect(nextSendWindow(wib('2026-12-01T00:30:00'))).toEqual(wib('2026-12-01T08:00:00'));
    expect(nextSendWindow(wib('2026-12-01T18:00:00'))).toEqual(wib('2026-12-02T08:00:00'));
  });

  it('melewati Minggu, libur bertanggal tetap, dan libur dari konfigurasi', () => {
    expect(nextSendWindow(wib('2026-12-05T20:00:00'))).toEqual(wib('2026-12-07T08:00:00'));
    expect(nextSendWindow(wib('2026-12-06T10:00:00'))).toEqual(wib('2026-12-07T08:00:00'));
    expect(nextSendWindow(wib('2026-12-25T10:00:00'))).toEqual(wib('2026-12-26T08:00:00'));
    expect(nextSendWindow(wib('2026-12-31T19:00:00'))).toEqual(wib('2027-01-02T08:00:00'));
    expect(nextSendWindow(wib('2026-12-02T10:00:00'), ['2026-12-02', '2026-12-03'])).toEqual(
      wib('2026-12-04T08:00:00'),
    );
  });
});
