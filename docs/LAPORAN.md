# Laporan untuk atasan

Menu **Reporting** (khusus Super Admin) punya empat bagian:

- **WhatsApp** (`/reports`): laporan chat semua staf.
- **Prospek** (`/reports/leads`): prospek, sumbernya, funnel konversi, biaya, dan campaign. Prospek yang diinput manual tanpa akun TikTok dan tanpa campaign ikut dihitung, kecuali pada tabel Performa outreach dan pembagi Biaya per lead. Prospek yang sudah dihapus tidak dihitung.
- **TikTok** (`/reports/tiktok`): akun, produktivitas operator, dan hasil tugas DM yang dibuat pada periode. Terkirim lewat browser dan terkirim menurut operator dibedakan dari catatan kirim pertama tiap tugas.
- **Aturan & izin** (`/reports/compliance`, `GET /reports/compliance?from=&to=`): daftar larangan kontak, pesan WhatsApp ke nomor yang saat itu sudah di daftar larangan (belum tentu pelanggaran), klaim terlarang di pesan staf, DM yang belum terverifikasi, dan cakupan izin prospek. Dihitung saat dibuka, tanpa AI.

### Filter dan daftar di balik angka

- Keempat bagian punya filter periode (7/30/90 hari atau tanggal bebas, WIB, kedua ujung ikut) dan filter staf. TikTok
  punya filter akun tambahan. Rentang terpanjang 92 hari untuk WhatsApp dan Aturan & izin, satu tahun untuk Prospek dan TikTok.
- Filter staf memakai pemilik data (nomor WhatsApp, prospek, tugas). Yang tidak bisa dipisah per staf tidak ikut
  tersaring: pengunjung, registrasi terverifikasi, dan biaya disembunyikan di Prospek; daftar larangan di Aturan & izin tetap
  angka semua staf. Patokan rata-rata mingguan di WhatsApp tidak ditampilkan saat satu staf dipilih.
- Angka bergaris bawah titik-titik bisa diklik dan membuka daftarnya (maks. 200 baris), lewat
  `GET /analytics/report/detail`, `/reports/compliance/detail`, atau `/reports/live/detail` dengan filter yang sama plus
  `metric`. Angka dan daftarnya dihitung dengan fungsi filter yang sama; kalau menambah angka yang bisa diklik, tambahkan
  juga ke tes e2e yang membandingkan keduanya.
- Di WhatsApp hanya tab Angka terbaru yang bisa diklik. Laporan tersimpan adalah snapshot, jadi daftar yang dihitung sekarang
  tidak akan cocok dengan angkanya.

Dokumen ini menjelaskan bagian WhatsApp, yang merangkum WhatsApp semua staf. Sumber datanya hanya chat yang
tersimpan, jadi tidak ada yang perlu diisi staf.

## Kapan dibuat

- Otomatis (selalu tanpa AI): Senin 06.00 WIB ke atas, untuk Senin–Minggu minggu lalu. Bila server mati saat itu, dibuat begitu hidup lagi.
- Manual: pilih rentang tanggal (maks. 92 hari) lalu **Buat laporan**.

Penjadwalnya timer di **proses API** (tiap menit), seperti kirim terjadwal. Worker tidak diperlukan.

## Isi

Angka dihitung kode (`apps/api/src/reports/report-metrics.ts`); AI tidak pernah menghasilkan angka yang ditampilkan.

| Bagian                                                                              | Sumber                           |
| ----------------------------------------------------------------------------------- | -------------------------------- |
| Chat aktif/baru, pesan masuk/keluar, belum dibalas, median waktu balas, per staf    | Kode                             |
| Minta berhenti, kirim terjadwal terkirim/gagal                                      | Kode                             |
| Hasil menghubungi nomor: dihubungi, membalas dalam 3 hari, tanpa WhatsApp, dilewati | Kode                             |
| Kecepatan membalas, tindak lanjut, tingkat balas per kirim terjadwal                | Kode                             |
| Pesan staf berisi klaim terlarang (mis. janji profit)                               | Kode (`detectProhibitedClaims`)  |
| Tahap pelanggan, keberatan, pelanggan prioritas                                     | AI per chat                      |
| Ringkasan dan langkah berikutnya                                                    | AI dari angka dan hasil per chat |

Definisi:

- **Belum dibalas:** pesan terakhir dari pelanggan, lebih dari 24 jam, dalam 30 hari terakhir. Tidak termasuk yang minta
  berhenti, menolak, atau bukan prospek.
- **Median waktu balas:** dari pesan pelanggan pertama yang menunggu sampai balasan berikutnya, jam dinding (malam dan
  hari libur ikut dihitung).
- **Kirim terjadwal bukan balasan:** pesan dari kirim terjadwal tetap terhitung sebagai pesan keluar, tetapi tidak
  mengeluarkan chat dari Belum dibalas dan tidak menutup hitungan waktu balas.
- Satu pelanggan pada satu staf dihitung satu chat walau nomornya ditautkan ulang atau staf memakai beberapa nomor. Chat dari nomor yang sudah
  dihapus dari tampilan tetap dihitung dan ditandai "(arsip)".
- Laporan untuk periode lama memakai tahap pelanggan **terkini**, bukan tahap pada periode itu.

## Angka di teks AI

Di ringkasan AI dan jawaban "Tanya AI", model tidak mengetik angka. Ia menulis ID dari katalog, dan kode yang
menuliskan angkanya beserta labelnya (`apps/api/src/reports/narrative-check.ts`):

```
model menulis : Ada [[tim.belum_dibalas]].
yang tampil   : Ada 1 chat menunggu balasan staf lebih dari 24 jam (tim).
```

- Katalog (`buildCatalog`) memuat angka tim, periode sebelumnya, perubahannya, tiap staf, tahap, keberatan, dan nada
  pelanggan. Kalau AI perlu boleh menyebut angka baru, tambahkan ID di situ dengan label yang menyebut metriknya.
- Kalimat ditolak bila: ada angka yang diketik langsung (walaupun angkanya benar), ID-nya tidak ada di katalog, atau ID
  milik satu staf dipakai di kalimat yang bukan tentang staf itu.
- Pengecualian: batas definisi (`24 jam`, `3 hari`, `7 hari`, `1 jam`), judul langkah dan "Perlu diputuskan" (isinya saran),
  dan angka yang dikutip dari ucapan pelanggan di bagian Suara pelanggan.
- Bila ada yang ditolak, AI diminta menulis ulang sekali (satu panggilan tambahan, ikut tercatat di biaya). Yang masih
  ditolak dibuang per kalimat; jumlahnya tampil di bawah ringkasan dan di log server.
- Yang **tidak** tertangkap: angka yang ditulis dengan kata, dan kesimpulan yang keliru dari angka yang benar. Laporan
  yang dibuat sebelum fitur ini tidak ditulis ulang.

## Hasil menghubungi nomor

Bagian "Hasil menghubungi nomor" menjawab: dari nomor yang dihubungi staf, berapa yang membalas. Seluruhnya hitungan kode;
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
- **Tidak terkirim (dilewati/gagal):** penerima kirim terjadwal yang dilewati karena daftar larangan atau permintaan berhenti, dan yang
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

### Perlu dihubungi lagi, tren, dan ekspor

- **Perlu dihubungi lagi:** nomor yang tidak membalas dalam 3 hari dan tidak pernah ditindaklanjuti staf (lihat Tindak lanjut), maksimal
  30 yang terbaru dihubungi, dengan tautan ke chatnya. Nomor di daftar larangan tidak ikut. Tidak dikirim ke AI.
- **Tren** (`GET /reports/trend`): 12 laporan mingguan terakhir yang sudah memuat jangkauan nomor: jumlah dihubungi, tingkat
  balas total dan per staf (lima staf terbanyak), dan median waktu membalas pelanggan. Tiap titik adalah angka **saat
  laporannya dibuat**, tidak dihitung ulang, jadi minggu yang baru berlalu bisa terlalu rendah sampai balasan terakhir
  datang. Laporan manual tidak ikut agar tidak ada minggu yang tumpang tindih.
- **Unduh CSV** (`GET /reports/:id/export`): jangkauan per staf, kecepatan membalas, kirim terjadwal, dan daftar perlu
  dihubungi lagi, dalam satu file untuk Excel. Sel yang diawali rumus diberi tanda kutip. Daftar perlu dihubungi lagi memuat nama kontak,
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

## Perjalanan pelanggan dan calon pelanggan yang lama diam

- **Perjalanan pelanggan**: pelanggan aktif pada periode, dihitung sampai tahap terjauh yang pernah dicapai (Baru → Bertanya →
  Tertarik → Mempertimbangkan → Siap daftar). Menolak tetap terhitung sampai tahap yang pernah dicapai; bukan prospek
  tidak dihitung. Tahap selain Baru berasal dari analisis AI.
- **Lama di tahap**: riwayat baru dicatat sejak fitur ini ada, dan tahap dibaca saat laporan disusun. Jadi ketelitiannya
  sebatas jarak antar laporan, dan angka awalnya lebih pendek dari kenyataan.
- **Prospek dingin**: pernah membalas, belum menolak atau minta berhenti, dan tidak ada pesan 7 sampai 90 hari.
  Batasnya `COLD_MS` di `apps/api/src/reports/report-metrics.ts`. Bisa beririsan dengan daftar belum dibalas.

## Biaya

Halaman **Biaya laporan** (`/reports/costs`, tautan "Lihat biaya laporan" di tab Laporan tersimpan) menunjukkan token dan biaya AI per
laporan, bulan berjalan, dan sejak awal. Angka diambil dari riwayat pemakaian AI (jenis `CHAT_INSIGHT` dan
`SALES_REPORT`); percobaan yang dibuat ulang ikut dijumlah.

- Harga per 1 juta token diisi di **Asisten AI → Pengaturan AI**. Selama kosong, biaya tercatat $0, halaman
  menulis "Belum bisa dihitung", dan batas biaya bulanan tidak berlaku.
- Pemakaian yang terjadi sebelum harga diisi dihitung dengan harga sekarang dan diberi tanda "perkiraan".
- Satuannya dolar AS. Tagihan resmi tetap yang ada di akun penyedia AI.
- Daftar per laporan memuat 50 laporan terbaru; angka total mencakup semuanya.

## Mode AI dan tanpa AI

Dua saklar mengatur AI di laporan:

- **Server:** `REPORTS_AI_ENABLED` (default `false`). Selama `false`, pembuatan laporan tidak memanggil AI sama sekali, walau saklar "AI membaca isi chat" di halaman Laporan menyala. Setel `true` dan restart API supaya laporan yang dibuat boleh memakai AI.
- **Tampilan:** `HIDE_REPORT_AI` di `apps/dashboard/lib/feature-flags.ts`. `true` menyembunyikan semua bagian AI di halaman (ringkasan, tahap pelanggan, keberatan, "berminat", kotak AI, dan tombol Buat laporan); `false` menampilkannya.

Laporan langsung (di bawah) selalu tanpa AI. AI hanya jalan saat tombol **Buat laporan dengan AI** diklik (tombol berlabel begitu bila kedua saklar menyala dan kunci API terisi). Laporan mingguan Senin 06.00 tidak pernah memanggil AI; untuk minggu itu dengan AI, buat laporan manual dengan tanggal yang sama.

### Membedakan laporan dengan AI dan tanpa AI

Halaman Laporan punya dua tab:

- **Angka terbaru (tanpa AI):** pilih periode (7, 30, atau 90 hari; tombol "Atur tanggal" membuka kolom Dari dan Sampai), angka muncul sendiri. Tidak pernah memuat bagian AI.
- **Laporan tersimpan (bisa dengan AI):** pembuat laporan, pilihan laporan, dan laporan yang dipilih (terbaru bila belum memilih). Tiap laporan membawa `withAi` dan `metrics.ai.enabled` dari API: `withAi` bernilai `true` hanya bila analisis AI benar-benar jalan (ada ringkasan atau chat yang dianalisis). Laporan lama tanpa `ai.enabled` dianggap dibuat dengan AI bila punya ringkasan atau chat terbaca.

Penandanya:

- Pilihan laporan menyebut `dengan AI` atau `tanpa AI`, dan banner di atas laporan memakai badge "Dengan AI" atau "Tanpa AI".
- Pada laporan dengan AI, bagian dari AI diberi bingkai putus-putus dan badge "Ditulis AI" (ringkasan) atau "Dibaca AI" (perjalanan pelanggan, pelanggan prioritas, alasan pelanggan ragu, tahap). Kolom dan kalimat "Berminat (AI)" juga hanya ada di sini.
- Bagian lain dikelompokkan di bawah "Angka dari data chat" (dihitung kode); bagian AI di bawah "Analisis AI dari isi chat".
- Bila AI dinyalakan tetapi gagal, laporan tetap berstatus tanpa AI dan catatan kegagalannya tampil di atas.

## Laporan langsung

Bagian WhatsApp membuka laporan langsung: tidak ada tombol "Buat laporan". Server menghitung angkanya saat halaman dibuka (`GET /reports/live?from=&to=`), dari data chat terkini, tanpa AI dan tanpa menyimpan apa pun. Bawaannya 7 hari terakhir (hari ini ikut) dibanding 7 hari sebelumnya; tanggal bisa diganti, dan halaman menyegarkan diri tiap menit. Unduh CSV untuk laporan langsung lewat `GET /reports/live/export?from=&to=`.

Laporan tersimpan (mingguan Senin 06.00 WIB dan yang manual) tetap ada di pilihan "Laporan yang ditampilkan" dan menjadi sumber grafik tren. Tiap permintaan langsung membaca seluruh pesan periode itu ke memori, jadi cukup untuk puluhan ribu pesan; bila data membesar, hitung di SQL atau simpan hasilnya sebentar.

## Susunan halaman

Dari atas: Kesimpulan, angka utama, perlu tindakan, lalu "Rincian angka" (aktivitas pesan, hasil menghubungi nomor, tabel per staf, kecepatan membalas, kirim terjadwal, prospek dingin), cara menghitung, lalu grafik tren.

- **Kesimpulan** disusun kode (`buildInsights` di `packages/shared/src/report-insights.ts`) dengan aturan tetap, tanpa AI. Peringatan tampil dulu di "Perlu ditindaklanjuti" dengan huruf lebih besar; yang punya daftar (`to` pada `Insight`) diberi tautan "Lihat daftar" ke bagian di bawahnya. Yang membaik dan catatan lain tampil lebih kecil sesudahnya.
- **Warna tetap di seluruh halaman:** hijau untuk membalas atau cepat, abu gelap untuk tidak membalas, abu muda untuk masih menunggu, merah untuk belum dihubungi lagi atau lebih dari 24 jam. Batang jumlah pesan memakai `--chart-volume` (kuning lebih tua dari warna merek) supaya terbaca di latar putih.
- **Patokan** (`baselineOf`) adalah rata-rata sampai 4 laporan mingguan tersimpan sebelum periode yang dibuka. Tingkat balas dan median waktu balas dibandingkan dengan patokan itu; jumlah (nomor dihubungi, menunggu lebih dari 24 jam) dibandingkan dengan periode sebelumnya. Bila belum ada 2 laporan mingguan berisi jangkauan nomor, pembandingnya periode sebelumnya.
- **Sampel kecil:** persentase dari kurang dari 10 nomor (`MIN_RATE_SAMPLE`) ditandai dan tidak dinilai. Staf ditandai "jauh di bawah tim" bila tingkat balasnya 15 poin atau lebih di bawah tim dengan sampel cukup.
- Tabel per staf memuat lima kolom utama; "Dibalas ≤ 1 jam" dan "Belum dihubungi lagi" muncul lewat tombol "Tampilkan semua kolom" (dan selalu ikut saat dicetak). Setiap angka utama punya satu baris penjelasan di bawahnya. Tabel per staf menggabungkan jangkauan, kecepatan balas, belum dihubungi lagi, chat menunggu, dan klaim terlarang; kolom chat aktif, chat baru, dan pesan per staf tetap ada di CSV.

## Ritme harian dan jam sibuk

Laporan memuat `activity`: per hari (WIB) jumlah nomor dihubungi, pesan masuk, dan pesan keluar, serta sebaran pesan masuk dan keluar menurut jam 0 sampai 23. Dashboard menampilkannya sebagai grafik kecil dengan skala sendiri-sendiri; rentang 3 jam tersibuk disorot dan masuk ke kalimat Kesimpulan bila pesan masuknya minimal 20. Hanya pesan terkirim di dalam periode yang dihitung, dan "dihubungi" memakai aturan jangkauan nomor yang sama. CSV memuat bagian AKTIVITAS PER HARI dan PESAN PER JAM. Laporan lama tidak punya data ini, jadi bagiannya tidak tampil. Bagian ini tertutup secara bawaan dan hanya menampilkan ringkasan jam tersibuk; klik judulnya untuk membuka grafik. Saat dicetak, bagian ini otomatis terbuka.

## Mengukur dan memakai AI di laporan

Hanya untuk laporan tersimpan dengan AI.

- **Bukti.** Tiap analisis chat menyimpan kutipan pesan pelanggan yang mendasari tahapnya (`evidence`, nomor dan email disensor). Kutipan tampil di "Pelanggan prioritas". Analisis lama belum punya kutipan.
- **Penilaian staf.** Di "Pelanggan prioritas", Super Admin menandai analisis Benar atau Salah (`PUT /reports/insights/:chatId/verdict`; menekan tombol yang sama lagi menghapus). `GET /reports/ai-accuracy` mengembalikan jumlah benar dan salah serta chat yang sudah dinilai. Penilaian dikosongkan bila chat itu dianalisis ulang, jadi angkanya hanya menghitung analisis yang masih berlaku. Penilaian dicatat di audit log. Yang dinilai hanya daftar prioritas, jadi angkanya bukan akurasi seluruh analisis.
- **Tanya AI.** `POST /reports/:id/ask` menjawab satu pertanyaan (5 sampai 300 karakter) hanya dari fakta laporan itu: angka dan hasil analisis, dengan pelanggan dan staf dikirim sebagai kode. Chat tidak dibaca ulang. Pertanyaan disensor (nomor dan email); nama yang diketik di pertanyaan tidak bisa dikenali. Bila data laporan tidak memuat jawabannya, jawaban ditandai "Data laporan tidak cukup". Butuh `REPORTS_AI_ENABLED=true`. Pemakaiannya tercatat sebagai `REPORT_QA` dan ikut dihitung di halaman Biaya laporan serta batas biaya bulanan AI.

## Isi laporan dengan AI

Laporan yang dibuat dengan AI memuat bagian berikut (semuanya bertanda AI di halaman):

- **Ringkasan dan langkah berikutnya:** ringkasan 4 sampai 6 kalimat, lalu 3 sampai 6 langkah dengan prioritas (Segera, Minggu ini, Berikutnya), penanggung jawab, alasan, dan tautan chat.
- **Sorotan dan masalah:** hal yang berjalan baik dan yang perlu perhatian (dampak tinggi, sedang, rendah), tiap butir menyebut angka.
- **Analisis per staf:** kekuatan dan hal yang perlu diperbaiki per staf.
- **Suara pelanggan:** ringkasan keluhan dan pertanyaan, sebaran nada pelanggan (positif, netral, negatif), dan pertanyaan yang belum dijawab staf. Nada dan pertanyaan dibaca AI per chat, jadi baru terisi untuk chat yang dianalisis ulang sejak fitur ini ada; laporan menyebut berapa chat yang sudah dibaca.
- **Untuk atasan:** keputusan yang perlu diambil, risiko, dan keterbatasan data.

Bahan yang diterima AI selain angka periode: rata-rata 4 minggu sebelumnya, kesimpulan otomatis yang sama dengan yang tampil di halaman (nama staf diganti kode), sebaran keberatan dan nada, dan pertanyaan yang belum terjawab. AI diminta tidak menambah angka dan mengosongkan bagian yang datanya tidak ada. Laporan lama tetap terbaca: bagian yang tidak ada di data lama tidak ditampilkan. Biaya tiap laporan naik karena keluaran lebih panjang (batas 4.500 token) dan tiap chat dibaca dengan dua isian tambahan.
