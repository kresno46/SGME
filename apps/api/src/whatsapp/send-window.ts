import { startOfToday } from '../common/utils/refs';

// shortcut: jam dihitung dalam WIB untuk semua penerima; di WITA/WIT jendelanya bergeser 1–2 jam lebih malam.
// Simpan zona waktu per penerima bila daftar mulai berisi nomor dari wilayah itu.
const OPEN_HOUR = 8;
const CLOSE_HOUR = 18;
/** Libur nasional bertanggal tetap (bulan-hari). Yang berpindah tiap tahun diisi lewat WAHA_BROADCAST_HOLIDAYS. */
const FIXED_HOLIDAYS = ['01-01', '05-01', '06-01', '08-17', '12-25'];

/**
 * Jendela kirim terjadwal: Senin sampai Sabtu 08.00–18.00 WIB di luar libur nasional (POJK 22/2023 Pasal 39).
 * Mengembalikan null bila `now` di dalam jendela, selain itu waktu jendela berikutnya dibuka.
 */
export function nextSendWindow(now: Date, holidays: readonly string[] = []): Date | null {
  const today = startOfToday(now).getTime();
  // WIB tanpa daylight saving, jadi tiap hari tepat 24 jam.
  for (let i = 0; ; i++) {
    const start = today + i * 86_400_000;
    // Tanggal WIB hari itu, dibaca dari tengah harinya.
    const noon = new Date(start + 12 * 3600_000);
    const date = noon.toISOString().slice(0, 10);
    if (noon.getUTCDay() === 0 || FIXED_HOLIDAYS.includes(date.slice(5)) || holidays.includes(date))
      continue;
    const open = start + OPEN_HOUR * 3600_000;
    if (now.getTime() < open) return new Date(open);
    if (now.getTime() < start + CLOSE_HOUR * 3600_000) return null;
  }
}
