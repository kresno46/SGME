# Laporan untuk atasan

Halaman **Laporan** (`/reports`, khusus Super Admin) merangkum WhatsApp semua staf. Sumber datanya hanya chat yang
tersimpan, jadi tidak ada yang perlu diisi staf.

## Kapan dibuat

- Otomatis: Senin 06.00 WIB ke atas, untuk Senin–Minggu minggu lalu. Bila server mati saat itu, dibuat begitu hidup lagi.
- Manual: pilih rentang tanggal (maks. 92 hari) lalu **Buat laporan**.

Penjadwalnya timer di **proses API** (tiap menit), seperti kirim terjadwal. Worker tidak diperlukan.

## Isi

Angka dihitung kode (`apps/api/src/reports/report-metrics.ts`); AI tidak pernah menghasilkan angka yang ditampilkan.

| Bagian                                                                           | Sumber                           |
| -------------------------------------------------------------------------------- | -------------------------------- |
| Chat aktif/baru, pesan masuk/keluar, belum dibalas, median waktu balas, per staf | Kode                             |
| Minta berhenti, kirim terjadwal terkirim/gagal                                   | Kode                             |
| Pesan staf berisi klaim terlarang (mis. janji profit)                            | Kode (`detectProhibitedClaims`)  |
| Tahap pelanggan, keberatan, pelanggan prioritas                                  | AI per chat                      |
| Ringkasan dan langkah berikutnya                                                 | AI dari angka dan hasil per chat |

Definisi:

- **Belum dibalas:** pesan terakhir dari pelanggan, lebih dari 24 jam, dalam 30 hari terakhir. Tidak termasuk yang minta
  berhenti, menolak, atau bukan prospek.
- **Median waktu balas:** dari pesan pelanggan pertama yang menunggu sampai balasan berikutnya, jam dinding (malam dan
  hari libur ikut dihitung).
- Satu pelanggan pada satu staf dihitung satu chat walau nomornya ditautkan ulang atau staf memakai beberapa nomor. Chat dari nomor yang sudah
  dihapus dari tampilan tetap dihitung dan ditandai "(arsip)".
- Laporan untuk periode lama memakai tahap pelanggan **terkini**, bukan tahap pada periode itu.

## Analisis isi chat (mati secara default)

Super Admin menyalakannya di halaman Laporan. **Isi percakapan pelanggan lalu dikirim ke penyedia AI**: pastikan ada
persetujuan atasan/legal (UU PDP).

- Yang disensor: nama kontak dan nama staf, email, nomor 8 digit atau lebih, kode OTP/PIN. **Sensor tidak sempurna:**
  nama lain yang ditulis di dalam pesan tetap terkirim.
- Hanya teks. Isi gambar, suara, dan dokumen tidak dibaca.
- Hanya chat yang pernah dibalas pelanggan dan punya pesan baru sejak analisis terakhir; maks. 500 chat per laporan,
  40 pesan terakhir per chat.
- Biaya dan batas bulanan mengikuti pengaturan AI (`CHAT_INSIGHT`, `SALES_REPORT` di riwayat pemakaian). Bila AI gagal
  atau batas tercapai, laporan tetap jadi berisi angka dengan keterangan.

Perlu `OPENAI_API_KEY`. Setelah deploy: `pnpm db:deploy` (migrasi `20261214090000_reports`) lalu restart API.

## Corong dan prospek dingin

- **Corong**: pelanggan aktif pada periode, dihitung sampai tahap terjauh yang pernah dicapai (Baru → Bertanya →
  Tertarik → Mempertimbangkan → Siap daftar). Menolak tetap terhitung sampai tahap yang pernah dicapai; bukan prospek
  tidak dihitung. Tahap selain Baru berasal dari analisis AI.
- **Lama di tahap**: riwayat baru dicatat sejak fitur ini ada, dan tahap dibaca saat laporan disusun. Jadi ketelitiannya
  sebatas jarak antar laporan, dan angka awalnya lebih pendek dari kenyataan.
- **Prospek dingin**: pernah membalas, belum menolak atau minta berhenti, dan tidak ada pesan 7 sampai 90 hari.
  Batasnya `COLD_MS` di `apps/api/src/reports/report-metrics.ts`. Bisa beririsan dengan daftar belum dibalas.

## Biaya

Halaman **Biaya laporan** (`/reports/costs`, tombol di kanan atas halaman Laporan) menunjukkan token dan biaya AI per
laporan, bulan berjalan, dan sejak awal. Angka diambil dari riwayat pemakaian AI (jenis `CHAT_INSIGHT` dan
`SALES_REPORT`); percobaan yang dibuat ulang ikut dijumlah.

- Harga per 1 juta token diisi di **AI Sales Agent → Pengaturan AI**. Selama kosong, biaya tercatat $0, halaman
  menulis "Belum bisa dihitung", dan batas biaya bulanan tidak berlaku.
- Pemakaian yang terjadi sebelum harga diisi dihitung dengan harga sekarang dan diberi tanda "perkiraan".
- Satuannya dolar AS. Tagihan resmi tetap yang ada di akun penyedia AI.
- Daftar per laporan memuat 50 laporan terbaru; angka total mencakup semuanya.
