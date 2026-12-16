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
| Jangkauan nomor: dihubungi, membalas dalam 3 hari, tanpa WhatsApp, dilewati      | Kode                             |
| Kecepatan membalas, tindak lanjut, tingkat balas per kirim terjadwal             | Kode                             |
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

## Jangkauan nomor

Bagian "Jangkauan nomor" menjawab: dari nomor yang dihubungi staf, berapa yang membalas. Seluruhnya hitungan kode;
hanya kolom "Berminat (AI)" memakai hasil analisis chat dan kosong bila analisis belum dinyalakan.

- **Dihubungi:** satu nomor per staf yang pesan pertamanya (yang terkirim) dikirim staf pada periode, lewat chat baru,
  kirim terjadwal, atau dari ponsel. Pelanggan yang menghubungi duluan tidak dihitung.
- **Membalas:** balasan apa pun, termasuk "STOP" atau balasan otomatis, bila datang dalam 3 hari sejak pesan pertama
  (`REPLY_WINDOW_MS`). Yang datang setelahnya masuk "Tidak membalas" dan ditandai "membalas setelah 3 hari".
- **Balasan dibaca sampai 3 hari setelah periode berakhir** (atau sampai laporan dibuat, mana yang lebih dulu). Jadi laporan
  periode lama tetap melihat balasan yang datang sesudahnya, tetapi "membalas setelah 3 hari" hanya terlihat sampai batas
  itu dan bisa lebih rendah dari kenyataan.
- **Masih menunggu:** belum membalas dan batas 3 harinya belum lewat. Tidak dihitung gagal. **Tingkat balas** hanya
  membagi yang membalas dengan yang membalas ditambah yang tidak membalas.
- **Periode sebelumnya** dihitung ulang saat laporan dibuat, jadi balasan yang datang belakangan ikut masuk. Angka
  minggu lalu di laporan lama tidak berubah.
- **Tanpa WhatsApp:** nomor yang dicek (Cek nomor, chat baru, atau kirim terjadwal) pada periode dan tidak terdaftar.
  Disimpan satu baris per (staf, nomor); mengecek ulang menimpa hasil lama, jadi angka periode lama bisa berubah bila
  nomornya dicek lagi. Nomor yang tidak pernah dicek tidak terhitung.
- **Dilewati/gagal:** penerima kirim terjadwal yang dilewati karena daftar larangan atau permintaan berhenti, dan yang
  gagal terkirim selain tanpa WhatsApp. Pembatalan manual tidak dihitung.
- **Berminat (AI):** dari yang membalas dan sudah dibaca AI, berapa yang tahapnya Tertarik, Mempertimbangkan, atau Siap
  daftar. Tahapnya terkini, bukan saat membalas.
- Nomor yang sama pada dua staf dihitung di masing-masing staf; total adalah jumlahnya.

### Kecepatan membalas, tindak lanjut, dan kirim terjadwal

Ketiganya hitungan kode, tanpa AI.

- **Kecepatan membalas pelanggan:** tiap pesan pelanggan yang menunggu dan dibalas staf pada periode dihitung sekali, ke
  salah satu kelompok: sampai 5 menit, 5 menit sampai 1 jam, 1 sampai 24 jam, atau lebih dari 24 jam. Jam dinding, jadi
  malam dan hari libur ikut. Yang belum dibalas tidak masuk di sini; lihat daftar Belum dibalas.
- **Tindak lanjut:** dari nomor yang tidak membalas dalam 3 hari, berapa kali staf menghubungi lagi dalam 3 hari itu:
  tanpa tindak lanjut, 1 kali, atau 2 kali atau lebih. Pesan staf yang berjarak kurang dari 6 jam dari pesan sebelumnya
  (`FOLLOW_UP_GAP_MS`, mis. suara lalu teks pada kirim terjadwal) dianggap satu kontak. Yang masih menunggu tidak dinilai.
- **Tingkat balas per kirim terjadwal:** untuk tiap kiriman yang terkirim pada periode (20 terbanyak), berapa penerima
  yang membalas dalam 3 hari sejak pesan terkirim. Balasan dicari di percakapan staf yang sama dengan nomor telepon yang
  sama; kontak yang tersimpan tanpa nomor telepon tidak bisa dicocokkan dan dihitung tidak membalas, jadi angkanya bisa
  lebih rendah dari kenyataan. Kiriman yang sama dengan pesan berbeda dihitung terpisah.

Hasil cek nomor disimpan di tabel `whatsapp_number_checks` (nomor, terdaftar atau tidak, waktu cek) sampai pemiliknya
dihapus. Setelah deploy: `pnpm db:deploy` (migrasi `20261216090000_whatsapp_number_checks`; nomor yang dulu gagal
karena tidak terdaftar ikut diisikan) lalu restart API.

### Perlu dikejar, tren, dan ekspor

- **Perlu dikejar:** nomor yang tidak membalas dalam 3 hari dan tidak pernah ditindaklanjuti staf (lihat Tindak lanjut), maksimal
  30 yang terbaru dihubungi, dengan tautan ke chatnya. Nomor di daftar larangan tidak ikut. Tidak dikirim ke AI.
- **Tren** (`GET /reports/trend`): 12 laporan mingguan terakhir yang sudah memuat jangkauan nomor: jumlah dihubungi, tingkat
  balas total dan per staf (lima staf terbanyak), dan median waktu membalas pelanggan. Tiap titik adalah angka **saat
  laporannya dibuat**, tidak dihitung ulang, jadi minggu yang baru berlalu bisa terlalu rendah sampai balasan terakhir
  datang. Laporan manual tidak ikut agar tidak ada minggu yang tumpang tindih.
- **Unduh CSV** (`GET /reports/:id/export`): jangkauan per staf, kecepatan membalas, kirim terjadwal, dan daftar perlu
  dikejar, dalam satu file untuk Excel. Sel yang diawali rumus diberi tanda kutip. Daftar perlu dikejar memuat nama kontak,
  jadi perlakukan file ini sebagai data pelanggan. Setiap unduhan dicatat di audit (`report.exported`).
- **Cetak atau simpan PDF:** memakai dialog cetak browser; menu samping dan tombol disembunyikan saat dicetak. Grafik tren
  tidak ikut dicetak.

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
