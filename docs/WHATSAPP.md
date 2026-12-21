# WhatsApp via WAHA

Menu **WhatsApp** di sidebar memberi chat dua arah lewat nomor WhatsApp milik user sendiri. Satu user boleh
menautkan **beberapa nomor** (batas `WAHA_MAX_SESSIONS_PER_USER`, default 3). Chat masuk disimpan di SMGE, dan
balasan dikirim manusia dari dashboard. Tidak ada balasan otomatis, tidak ada kirim massal.

## Risiko yang harus diterima

1. **WAHA bukan jalur resmi WhatsApp.** WAHA menjalankan WhatsApp Web di server. Pemakaian otomatis dapat
   melanggar ketentuan WhatsApp dan **nomor bisa diblokir**. Pakai nomor khusus, bukan nomor utama bisnis.
   Jalur resmi adalah WhatsApp Business Platform (Meta).
2. **Versi WAHA.** Sejak WAHA **2026.6.1**, fitur yang dulu hanya di WAHA Plus (sesi tanpa batas, dll.) masuk ke
   WAHA Core yang gratis, dan tidak ada image Plus terpisah: pakai `devlikeapro/waha`. Versi lebih lama membatasi
   satu sesi bernama `default`; untuk itu lihat `WAHA_SESSION_NAME` di bawah. Cek versi Anda:
   `curl -H "X-Api-Key: <kunci>" http://127.0.0.1:3050/api/server/version`.
3. Satu layanan tambahan dengan sesi WhatsApp yang harus dijaga (memori, volume sesi).

## Mode

| Mode                               | `WAHA_SESSION_NAME` | WAHA       | Perilaku                                                                                            |
| ---------------------------------- | ------------------- | ---------- | --------------------------------------------------------------------------------------------------- |
| Banyak nomor (default, disarankan) | kosong              | ≥ 2026.6.1 | Tiap user menambah nomor sendiri, sampai `WAHA_MAX_SESSIONS_PER_USER`. Nama sesi `u-<uuid>-<acak>`. |
| Satu nomor bersama (WAHA lama)     | `default`           | < 2026.6.1 | Seluruh server hanya punya satu nomor; user lain mendapat 409. Batas per user dianggap 1.           |

Berpindah dari mode satu nomor ke banyak nomor aman: nomor `default` yang sudah ada tetap berfungsi (webhooknya
tetap valid) dan bisa diberi nama baru.

## Konfigurasi

```dotenv
WAHA_ENABLED=true
WAHA_BASE_URL=http://waha:3000                  # alamat WAHA dari sisi API
WAHA_API_KEY=<openssl rand -hex 16>             # sama dengan WAHA_API_KEY di container WAHA
WAHA_PUBLIC_WEBHOOK_BASE_URL=http://api:4000/api/webhooks/waha
WAHA_WEBHOOK_MASTER_SECRET=<openssl rand -hex 32>
WAHA_MAX_SESSIONS_PER_USER=3                    # nomor per user
WAHA_SESSION_NAME=                              # isi "default" hanya untuk WAHA < 2026.6.1
```

API menolak start bila `WAHA_ENABLED=true` tetapi konfigurasi tidak lengkap, dan di produksi bila nilainya masih
contoh. Daftar lengkap variabel (batas kirim, jeda, batas sesi) ada di `.env.example`.

- **Development:** `docker compose --profile waha up -d waha` (port `127.0.0.1:3050`, volume `wahadata` menyimpan sesi).
  Tanpa `docker compose`, tambahkan volume (`-v waha_sessions:/app/.sessions`) pada `docker run`, kalau tidak nomor yang
  sudah dipindai hilang saat container dihapus.
  Webhook dari container ke API di host: `http://host.docker.internal:4000/api/webhooks/waha`.
- **Produksi:** `docker-compose.waha.yml` menambah layanan `waha` di jaringan internal tanpa port publik;
  `smge.sh` memasangnya otomatis bila `WAHA_ENABLED=true`. Webhook lewat `http://api:4000/api/webhooks/waha`.
- Setelah upgrade, jalankan ulang seed (`pnpm db:seed`; produksi: layanan `migrate` otomatis) agar permission
  `whatsapp:use` masuk ke role Admin dan Marketing Operator. Viewer tidak mendapat akses.

## Pemakaian

1. **WhatsApp → Nomor saya → Tambah nomor.** (Pengguna yang belum punya nomor langsung dibawa ke tab ini.) Beri nama (mis. "CS 1"). SMGE membuat sesi di WAHA, memasang webhook
   bertanda tangan, lalu menampilkan QR di kartu nomor itu. Pindai dari WhatsApp di ponsel (Perangkat tertaut).
   Ulangi untuk nomor berikutnya sampai batas.
2. Pesan masuk muncul di tab **Chat**. Bila Anda punya lebih dari satu nomor, tersedia filter nomor dan setiap chat
   diberi nama nomornya. **Balasan selalu keluar dari nomor tempat chat itu berada**; tidak ada pemilih "kirim dari".
   Pelanggan yang sama yang menulis ke dua nomor menjadi dua chat terpisah.
3. Di tiap kartu nomor: **Buka chat**, **Hentikan sementara** (dulu "Hentikan sesi"), **Putuskan nomor**, **Atur ulang sesi** (hanya untuk sesi macet; ditolak bila
   nomor masih tersambung; tombol **Putuskan nomor** juga muncul untuk sesi mati yang nomornya masih tertaut di WAHA), ganti nama, dan **Hapus nomor**. Hapus hanya bila nomor belum tersambung **dan tidak punya
   chat**. Nomor yang punya chat memakai **Hapus nomor dan chat**
   (konfirmasi eksplisit, `DELETE /whatsapp/sessions/:id?withChats=true`). Tetap ditolak bila nomor masih tersambung.
   **Penghapusan hanya menyembunyikan**: baris `waha_sessions` ditandai `deleted_at`, sedangkan chat, pesan, media, dan
   riwayat kirim terjadwalnya tetap di database untuk CRM. Kirim terjadwal yang belum selesai dibatalkan (isi berkas
   lampirannya dibuang, seperti pembatalan biasa). Sesi di WAHA dihapus. Query CRM yang membaca tabel ini perlu
   memutuskan sendiri apakah menyertakan baris `deleted_at`. Belum ada jalur untuk memulihkan atau memusnahkan arsip.
4. **Chat baru** (tombol di samping kolom pencarian): ketik nama kontak atau nomor lengkap (0812…, +62812…, dan 62812…
   sama saja), lalu pilih. Lihat bagian _Memulai chat duluan_ di bawah.
   **Nomor staf dicatat** di `waha_sessions.own_phone` begitu tersambung dan tetap ada setelah diputus atau dihapus,
   supaya CRM tahu tiap chat lewat nomor mana. Slot yang sudah berisi chat **terkunci ke nomor itu**: dipindai dengan
   nomor lain akan diputus otomatis dan diberi peringatan, dan pesannya tidak dimasukkan. Slot tanpa chat boleh ganti
   nomor. Slot yang sudah terputus sebelum kolom ini ada tidak diketahui nomornya.
   **Nomor yang sudah pernah dihubungi** diberi tanda "Pernah dihubungi" di dialog Chat baru, pemilih kontak, dan daftar
   penerima kirim terjadwal (`POST /whatsapp/contact-history`). Tidak ada larangan: satu nomor boleh dihubungi staf mana
   pun (keputusan klien). Yang dihitung hanya pesan keluar yang tidak gagal, dari SMGE maupun dari ponsel, termasuk chat dari
   nomor yang sudah dihapus dari tampilan. Staf lain hanya muncul sebagai jumlah dan waktu terakhir, tanpa nama dan isi pesan.
   Daftar larangan kontak tetap berlaku untuk semua staf.
5. Super Admin melihat tab **Semua nomor** (nama nomor, pemilik, status, bisa menghentikan/memutus per nomor) dan chat
   semua user. Super Admin tidak dapat mengelola atau membalas di nomor milik orang lain.

Bila sesi (mis. `default`) sudah ada di WAHA sebelum SMGE membuatnya, SMGE **tidak mengubah konfigurasinya**. Pasang
webhook lewat environment container WAHA dengan:

```bash
WAHA_WEBHOOK_MASTER_SECRET=... node infrastructure/scripts/waha-webhook-secret.mjs default http://api:4000/api/webhooks/waha
```

## Berkas di chat (gambar, video, suara, dokumen)

Semua lampiran dari pelanggan (dan pesan yang diketik dari ponsel) disimpan di database dan bisa dilihat atau
diunduh dari chat. Sebelumnya hanya gambar, stiker, dan MP4.

- **Alur:** webhook membawa `media.url` dari WAHA (`http://localhost:3000/api/files/<sesi>/<berkas>`). API mengunduh
  berkas itu dari server WAHA yang dikonfigurasi (`WAHA_BASE_URL`) dengan kunci API; host di payload **tidak pernah
  dihubungi**, dan hanya path `/api/files/<sesi ini>/<berkas>` yang diterima. Tanpa itu pesan tetap masuk sebagai penanda.
- **Yang disimpan:** apa saja, maks. **20 MB** per berkas (`WHATSAPP_MEDIA_MAX_BYTES`). Tipe ditentukan dari **isi**
  berkas, bukan klaim WAHA. Yang tidak dikenali (teks, ZIP, SVG, dll.) disimpan sebagai `application/octet-stream`
  dan **hanya bisa diunduh**, tidak pernah ditampilkan. Nama berkas asli (`media.filename`) ikut disimpan setelah
  dibersihkan dari folder dan karakter kontrol.
- **Tampilan:** gambar/stiker dan video tampil langsung; suara punya pemutar; PDF punya **Pratinjau** (tab baru,
  penampil bawaan browser); Word/Excel/PowerPoint dan berkas lain berupa kartu berkas (nama, ukuran). Semuanya punya
  **Unduh**. Office tidak punya pratinjau: tanpa layanan konversi (atau mengirim berkas ke pihak ketiga) browser tidak
  bisa menampilkannya.
- **Penyimpanan:** tabel `whatsapp_message_media` (BYTEA), terpisah dari pesan supaya daftar pesan tidak memuat isi
  berkas. Ikut terhapus bersama pesan dan chat-nya. Pesan yang berkasnya gagal diunduh (WAHA mati, berkas hilang,
  lebih dari 20 MB) tetap tersimpan sebagai penanda, dan webhook tetap dijawab sukses. Penyebabnya ditulis di log API
  (`Lampiran pesan tidak disimpan: …`), tanpa isi berkas. Pesan "webhook tanpa media.url" berarti WAHA tidak
  mengunduh media: cek `WHATSAPP_DOWNLOAD_MEDIA` di WAHA.
- **Akses:** `GET /whatsapp/messages/:id/media` (tambahkan `?download=1` untuk memaksa unduh), dengan cakupan yang
  sama dengan chat (pemilik nomor; Super Admin melihat semua). Respons memakai `X-Content-Type-Options: nosniff`, CSP
  `sandbox`, dan `Cache-Control: private`. Hanya gambar, video, suara, dan PDF yang `inline`; selain itu `attachment`.
- **Privasi dan risiko:** berkas pelanggan sekarang ikut tersimpan di database SMGE dan terlihat oleh pemilik nomor dan
  **Super Admin**. Tidak ada masa simpan otomatis; hapus chat untuk menghapusnya. Pelanggan bisa mengirim berkas apa
  saja, jadi **dokumen yang diunduh bisa berisi malware**; tidak ada pemindaian virus. Database bertambah sebesar
  berkas yang masuk (sampai 20 MB per pesan): pantau ukuran tabel ini dan pertimbangkan object storage bila besar.
- **Gambar yang dikirim dari SMGE** (kirim terjadwal) juga tampil: setelah terkirim, salinan gambar atau videonya
  disimpan di pesan itu. PDF dan dokumen yang dikirim tidak disalin. Isi lampiran kirim terjadwal sendiri tetap dihapus
  begitu pengiriman selesai; yang tinggal adalah **satu salinan per pesan**, jadi 100 penerima dengan gambar 5 MB berarti
  sampai 500 MB di database (gambar biasa jauh lebih kecil). Pertimbangkan ini sebelum mengirim gambar besar ke banyak
  penerima.
- **Tidak mencakup:** berkas dari **riwayat yang diimpor** (sinkronisasi memakai `downloadMedia=false`) tetap berupa
  penanda, dan berkas yang diterima **sebelum** perubahan ini tidak diunduh ulang.
- Di dashboard, stiker (WebP tanpa keterangan) tampil kecil, foto tampil sampai tinggi 288 px, dan daftar chat menulis
  "Gambar", "Video", atau "Suara" untuk pesan tanpa keterangan.

## Memulai chat duluan

Tombol **Chat baru** di inbox membuka satu kolom: ketik nama untuk mencari di **kontak ponsel**, atau ketik **nomor
lengkap**. Memilih hanya membuka ruang chat; pesan pertama tetap Anda tulis dan kirim sendiri lewat alur kirim yang
sama (semua pengaman di bawah berlaku). Satu per satu: tidak ada kirim massal.

- **Nomor dicek dulu** ke WhatsApp (`check-exists`). Nomor yang tidak terdaftar ditolak (422), karena mengirim ke
  nomor tanpa WhatsApp menaikkan risiko blokir.
- **Batas chat baru per nomor per hari** (`WAHA_NEW_CHATS_PER_DAY`, default 20, hari WIB). Chat yang sudah ada (termasuk
  dari pesan masuk, juga yang berbentuk `@lid` dengan nomor yang sama) langsung dibuka dan tidak memakai jatah.
- **Ditolak** bila nomor ada di daftar larangan kontak, nomor itu adalah nomor Anda sendiri, nomor belum `WORKING`,
  atau sesinya milik orang lain (404).
- Chat baru yang tidak pernah dikirimi pesan dibersihkan worker setelah 24 jam.
- Nomor tidak ditulis ke log audit; yang dicatat hanya `whatsapp.chat.start` dengan ID chat.

### Kontak ponsel (opsional)

Daftar kontak ponsel hanya tersedia bila sesi dibuat dengan **NOWEB store + full sync**. Aktifkan dengan
`WAHA_CONTACTS_SYNC=true` (atau `WAHA_HISTORY_SYNC=true`, yang memakai konfigurasi yang sama); konfigurasi itu dipasang pada nomor yang **baru** ditambahkan.

- **Konsekuensi privasi dan sumber daya:** WAHA menyimpan **seluruh riwayat chat ponsel** di volumenya (bukan hanya
  kontak) dan sinkronisasi awal bisa berat untuk akun yang besar. SMGE sendiri hanya membaca kontak. Karena itu
  defaultnya mati.
- **Nomor yang sudah tertaut tidak ikut tersinkron**: sinkronisasi hanya terjadi saat pemindaian pertama. Putuskan
  nomor, hapus/atur ulang sesinya, lalu pindai ulang setelah mengaktifkan opsi ini.
- Tanpa opsi ini, kolom pencarian tetap bisa dipakai untuk mengetik nomor lengkap; dialog menjelaskan bahwa kontak
  belum tersinkron.

## Riwayat chat dari ponsel (sinkron otomatis)

Tanpa ini, inbox hanya berisi pesan yang masuk **setelah** nomor ditautkan. Dengan `WAHA_HISTORY_SYNC=true`, SMGE
mengimpor riwayat chat 1:1 dari ponsel supaya konteks percakapan sebelumnya ikut terbawa saat Anda membalas prospek.

- **Cara kerja:** nomor baru dibuat dengan NOWEB store aktif, sehingga WAHA menyimpan riwayat yang dikirim WhatsApp
  setelah pemindaian. Penjadwal di API membaca daftar chat dan pesan dari WAHA lalu menyimpannya di SMGE. Putaran
  awal berdekatan (10 kali, jarak 30 detik, dicek tiap `WAHA_HISTORY_TICK_SECONDS` = 30 detik) karena riwayat tiba
  bertahap, lalu penyusul tiap 6 jam. Jadi chat muncul sendiri beberapa menit setelah nomor terhubung; tombol
  **Sinkronkan sekarang** di kartu nomor menjalankannya segera.
- **Batas:** hanya chat 1:1 dengan pesan dalam `WAHA_HISTORY_DAYS` (default 30) terakhir, paling banyak
  `WAHA_HISTORY_MAX_CHATS` (200) chat dan `WAHA_HISTORY_MESSAGES_PER_CHAT` (50) pesan per chat. Grup, status, dan
  channel tidak diimpor. Lampiran dari riwayat hanya berupa penanda `[Lampiran: …]` (gambarnya tidak diunduh).
- **Aman diulang:** pesan yang sama (ID WhatsApp) tidak digandakan, termasuk terhadap webhook dan balasan dari SMGE.
  Riwayat **tidak menambah "belum dibaca"** dan tidak memakai jatah chat baru per hari. Chat yang sudah lebih baru dan
  nama kontak yang sudah ada tidak ditimpa.
- **Pengaman balas ikut bekerja pada riwayat:** bila pesan terakhir pelanggan di riwayat adalah "stop/berhenti",
  balasan diblokir sampai ia menulis hal lain.
- **Lease di database** mencegah API, worker, atau replika menyinkronkan nomor yang sama bersamaan (basi 15 menit).
- **Pasangan baru:** begitu nomor kembali menunggu QR (hasil putus/atur ulang/pindai ulang), progres riwayat diulang
  dari awal.

**Privasi, baca sebelum mengaktifkan.** Semua chat 1:1 dalam jendela hari itu masuk ke database SMGE, **termasuk chat
pribadi dan keluarga**, bukan hanya prospek. Chat itu terlihat oleh pemilik nomor dan **Super Admin**. Selain itu WAHA
menyimpan seluruh riwayat ponsel di volumenya. Untuk menguranginya, perkecil `WAHA_HISTORY_DAYS`, dan gunakan nomor
khusus pemasaran. Defaultnya mati.

**Hanya berlaku pada nomor yang dipindai setelah opsi aktif.** WhatsApp mengirim riwayat hanya saat pemindaian
pertama. Nomor yang sudah tertaut sebelumnya menunjukkan "belum bisa disinkronkan" (`store_disabled`): putuskan nomor,
**Mulai sesi**, **Atur ulang sesi**, lalu pindai ulang.

**Belum terverifikasi:** bentuk respons `/api/{sesi}/chats` dan `/chats/{id}/messages` mengikuti dokumentasi WAHA dan
dibaca secara defensif, tetapi belum diuji dengan store berisi data nyata (sandbox tidak punya nomor terpindai).
Bila hasil impor kosong atau aneh, `historyError` pada kartu nomor menunjukkan kodenya.

## Kirim terjadwal ke daftar terpilih

Tab **Kirim terjadwal** mengirim **satu pesan ke daftar kecil orang yang Anda kenal**, bertahap, bukan blast massal.
Aktifkan dengan `WAHA_BROADCAST_ENABLED=true` (default mati).

**Cara pakai:** _Kirim terjadwal baru_ → pilih nomor → tulis pesan (`{{nama}}` diganti nama penerima, atau "kak" bila
tidak ada) → pilih penerima dari **kontak tersimpan** di ponsel (daftar dengan centang, bisa pilih banyak, kontak yang
hanya punya nama profil tidak ditampilkan) dan/atau ketik nomor (satu per baris: `nomor` atau `nama, nomor`) → centang konfirmasi bahwa semua penerima mengenal Anda dan setuju dihubungi → **Mulai kirim**.
Kemajuan, jeda, lanjutkan, dan batalkan ada di kartu pengirimannya.

**Impor dari file:** tombol _Impor dari CSV / Excel_ di dialog membaca file `.csv`, `.txt`, atau `.xlsx` (sheet
pertama, maks. 1000 baris dan 1 MB) lalu menambahkan penerimanya ke kolom daftar, jadi bisa diperiksa dan diedit
sebelum dikirim. Header dikenali lewat nama kolom (`nama`/`name`, `nomor`/`telepon`/`phone`/`hp`/`wa`); tanpa header,
nomor = sel pertama yang berbentuk nomor dan nama = sel terisi lainnya. File hanya dibaca, tidak disimpan, dan semua
aturan di bawah (batas penerima, persetujuan, DNC, dll.) tetap berlaku.

**Variabel dari kolom file:** dengan header, kolom selain nomor dan nama (maks. 10) menjadi variabel yang bisa dipakai
di pesan, bernama sesuai headernya: kolom `Kota` menjadi `{{kota}}`, `Produk Favorit` menjadi `{{produk_favorit}}`
(huruf kecil, angka, garis bawah; diawali huruf). `{{nama}}` tetap nama penerima. Aturan yang ditegakkan server dan
dashboard bersama-sama:

- Variabel yang tidak ada di data penerima mana pun dianggap salah ketik dan ditolak.
- **Setiap penerima wajib punya nilai** untuk setiap variabel yang dipakai pesan. Bila ada yang kosong, seluruh
  pengiriman ditolak dengan jumlahnya ("1 penerima tidak punya nilai untuk {{kota}}"), supaya tidak ada pesan yang
  terkirim dengan `{{kota}}` mentah atau celah. Hapus barisnya atau lengkapi datanya.
- Hasil render per penerima tidak boleh melewati 4096 karakter; nilai dipotong 200 karakter.
- **Hanya variabel yang dipakai pesan yang disimpan** (kolom `vars` pada penerima). Kolom lain di file, mis. email
  atau alamat, tidak dikirim ke server dan tidak disimpan. Nilai variabel tidak masuk audit.
- Variabel hanya datang dari file. Nomor yang diketik atau dipilih dari kontak tidak punya variabel selain `{{nama}}`.

**Lampiran:** tombol _Lampirkan berkas_ di dialog menambahkan satu berkas ke seluruh pengiriman; pesan menjadi
keterangan (caption) di bawahnya.

- **Tipe:** gambar apa saja yang bisa dibaca browser (JPEG, PNG, WebP, GIF, dll.) dan PDF. Server hanya menerima
  **JPEG** (maks. 5 MB) dan **PDF** (maks. 10 MB), karena WAHA mewajibkan JPEG untuk gambar dan tidak
  mengonversinya. Karena itu **dashboard mengubah gambar non-JPEG ke JPEG di browser** sebelum diunggah: transparansi
  jadi latar putih, GIF animasi hanya bingkai pertama, sisi terpanjang maks. 2560 px, dan kualitas diturunkan bertahap
  (0,9 sampai 0,6) sampai hasilnya muat 5 MB. Berkas pilihan maks. 10 MB; JPEG asli lebih dari 5 MB ditolak. Format yang
  tidak bisa dibaca browser (mis. HEIC di Chrome) ditolak dengan pesan. Klien API lain tetap harus mengirim JPEG atau
  PDF: tipe dikenali dari **isi** berkas, bukan nama atau tipe kiriman klien, jadi PNG yang dinamai `.jpg` ditolak server.
- **Video:** **MP4** (maks. 16 MB) dikirim sebagai video, apa adanya; pakai H.264 dengan audio AAC. **MOV** (maks.
  16 MB) dikirim sebagai **berkas**: konversi bawaan WAHA gagal pada MOV yang membawa jalur data (lazim pada rekaman
  iPhone). Di produksi, Nginx mengizinkan 17 MB khusus untuk jalur unggah lampiran.
- **Audio:** MP3, M4A, OGG/Opus, WAV (maks. 16 MB) dikirim sebagai **voice note** (`sendVoice` dengan `convert`, memakai
  ffmpeg di WAHA). Voice note tidak punya caption: di chat teksnya harus kosong; di kirim terjadwal suara dikirim lebih
  dulu lalu teksnya sebagai pesan kedua. Merekam suara langsung dari dashboard belum ada.
- **Dokumen:** PDF, Word (doc/docx), Excel (xls/xlsx), PowerPoint (ppt/pptx), ZIP, maks. 10 MB, lewat `sendFile`.
  Berkas tidak dibuka atau dipindai server, jadi isi berbahaya (mis. makro) tidak terdeteksi.
- **Caption maksimal 1024 karakter** (setelah variabel dirender) bila ada lampiran; tanpa lampiran tetap 4096.
- **Alur:** berkas diunggah dulu (`POST /whatsapp/broadcasts/attachments`) dan disimpan sementara di database, lalu
  dikaitkan lewat `attachmentId` saat pengiriman dibuat. Satu lampiran tertunda per pengguna: unggahan baru membuang
  yang lama, dan lampiran yatim lebih dari 24 jam milik siapa pun ikut dibuang saat ada unggahan.
- **Gambar dikirim lewat `sendImage`, video lewat `sendVideo`, PDF lewat `sendFile`** (base64). Pesan tersimpan di percakapan dengan penanda
  `[Lampiran: nama]` di awal.
- **Isi berkas dihapus dari database begitu pengiriman selesai atau dibatalkan**; nama, tipe, dan ukuran tetap untuk
  riwayat. Bila berkas hilang saat giliran kirim, pengiriman dijeda (`attachment_missing`) tanpa memakai jatah chat baru.
- Nama dan isi berkas tidak masuk audit atau log; hanya tipe dan ukuran.
- **Belum terverifikasi dengan nomor WhatsApp sungguhan.** Bentuk request mengikuti dokumentasi WAHA
  (`session`, `chatId`, `caption`, `file{mimetype, filename, data}`), dan endpoint `sendImage`/`sendFile` terbukti ada
  di WAHA Core 2026.9.2. Tetapi WAHA memeriksa status sesi (`WORKING`) sebelum memvalidasi body, jadi tanpa nomor
  tertaut bentuk payload dan respons (apakah memuat ID pesan) tidak bisa dibuktikan. Respons tanpa ID dicatat sebagai
  "status tidak pasti, periksa ponsel" (`response_without_message_id`), bukan kegagalan biasa. Coba dulu ke satu
  nomor sendiri sebelum dipakai ke daftar penerima.

**Unduh kontak:** tautan _Unduh semua kontak (CSV)_ di dialog (muncul bila kontak ponsel tersinkron) mengunduh semua
kontak tersimpan di ponsel nomor itu (`Nama,Nomor`, urut nama), hanya milik sendiri. Berisi buku kontak pribadi, jadi
simpan dengan hati-hati; audit hanya mencatat jumlahnya. File ini bisa langsung diimpor kembali sebagai penerima.
Bila kontak belum tersinkron, jawabannya 409.

**Cek nomor:** tombol _Cek nomor di WhatsApp_ di dialog (opsional) mengecek tiap nomor ke WhatsApp tanpa mengirim
pesan dan tanpa memakai jatah chat baru. Dikirim per 20 nomor, berurutan dengan jeda 0,1 sampai 0,25 detik, dan
progresnya tampil. Hasilnya: terdaftar, tidak terdaftar, atau belum dicek (bila WAHA gagal di tengah jalan, sisanya
tidak dicoba). Daftar tidak berubah sendiri: nomor tidak terdaftar baru dihapus saat Anda menekan _Hapus … yang tidak
terdaftar_. Ini bukan jaminan: saat giliran kirim, setiap nomor tetap dicek lagi. Nomor tidak masuk audit, hanya
jumlahnya. Hasil cek (terdaftar atau tidak, dan kapan) disimpan per pemilik nomor di `whatsapp_number_checks`
sebagai dasar angka "tidak punya WA" di laporan; cek di chat baru dan kirim terjadwal ikut memperbaruinya. Pengecekan beruntun ke banyak nomor yang tidak Anda kenal sendiri bisa terlihat mencurigakan bagi WhatsApp,
jadi pakai untuk daftar yang memang sudah Anda kenal.

**Laporan:** tombol _Unduh laporan (CSV)_ di kartu pengiriman mengunduh nomor, nama, status (Terkirim, Gagal,
Dilewati, Menunggu), keterangan, dan waktu kirim (WIB). Nama yang diawali rumus (`=`, `+`, `-`, `@`) diberi tanda
kutip agar Excel tidak menjalankannya. Hanya pemilik yang bisa mengunduh; audit mencatat jumlah penerima tanpa nomor.

**Aturan:**

- **Maksimal `WAHA_BROADCAST_MAX_RECIPIENTS` penerima** (default 50) per pengiriman. Nomor dinormalisasi dan didedupe.
- **Jam kirim:** hanya Senin sampai Sabtu pukul 08.00–18.00 **WIB**, di luar libur nasional (mengacu batas jam di
  POJK 22/2023 Pasal 39). Di luar itu pengiriman menunggu lalu lanjut sendiri. Libur 1 Januari, 1 Mei, 1 Juni,
  17 Agustus, dan 25 Desember sudah dikenali; libur lain **wajib diisi** di `WAHA_BROADCAST_HOLIDAYS`
  (`YYYY-MM-DD`, dipisah koma). Penerima di WITA/WIT menerima 1 sampai 2 jam lebih malam. Kirim manual dari chat
  tidak dibatasi.
- **Template:** "Pilih template" mengisi kolom Pesan dari template aktif (menu Outbound, tab Template; butuh izin
  `outreach:work`). Kirim terjadwal hanya mengenal `{{nama}}` dan kolom dari file penerima, jadi template berisi
  `{{akun}}` atau `{{link}}` perlu disunting. Isian manual seperti `[NAMA KAMU]` harus diganti sebelum bisa dikirim.
- **Bertahap:** satu penerima per putaran dengan jeda acak `WAHA_BROADCAST_MIN/MAX_DELAY_SECONDS` (20 sampai 60 detik).
- **Batas harian per nomor:** `WAHA_BROADCAST_PER_DAY` (default 30, hari WIB). Sisanya lanjut otomatis keesokan harinya.
- **Setiap penerima melewati alur "Chat baru" lalu "kirim" yang sama dengan pengiriman manual**, jadi ikut berlaku: cek
  nomor terdaftar di WhatsApp, daftar larangan kontak (dilewati), pelanggan yang pernah minta "stop" (dilewati), nomor
  sendiri (dilewati), batas chat baru per hari, dan pembatas kirim.
- **Tiga kegagalan berturut-turut menjeda otomatis** (tanda nomor bermasalah), alih-alih terus mencoba.
- **Nomor terputus menjeda** tanpa kehilangan penerima; lanjutkan setelah tersambung.
- **Aman terhadap proses yang mati:** setiap penerima memakai ID kirim tetap, jadi tidak terkirim dua kali. Gagal
  karena _timeout_ berarti status tidak pasti (periksa ponsel sebelum mengirim ulang) dan **tidak diulang otomatis**.
- **Isolasi:** hanya pemilik nomor yang melihat dan mengelola pengirimannya (Super Admin pun tidak).
- **Audit:** pembuatan, jeda, lanjut, batal, dan tiap pesan tercatat; nomor penerima dan isi pesan tidak masuk audit.

**Risiko, baca sebelum memakai.** WAHA bukan jalur resmi WhatsApp. Pesan beruntun dengan isi yang sama ke banyak
orang adalah pola yang dipakai WhatsApp untuk mendeteksi spam, walau jeda acak dan batas harian menurunkannya.
Penerima yang tidak mengenal Anda dan melaporkan pesan adalah penyebab blokir paling umum. Fitur ini dirancang untuk
puluhan kontak yang sudah kenal, **bukan** untuk nomor asing atau ratusan penerima: untuk itu pakai WhatsApp Business
Platform resmi (template disetujui Meta, wajib opt-in), yang belum diintegrasikan di SMGE.

**Belum ada:** variasi isi pesan otomatis, penjadwalan jam mulai, pemilihan penerima dari prospek CRM, lampiran lebih dari satu, dan konversi video. Daftar kontak tersimpan butuh sinkron kontak aktif (nomor dipindai setelah `WAHA_CONTACTS_SYNC` atau `WAHA_HISTORY_SYNC` menyala).

## Aturan yang ditegakkan

- **Kepemilikan data.** Chat milik user pemilik nomor. User lain (termasuk Admin) mendapat 404; Super Admin dapat
  membaca semua chat tetapi **tidak dapat membalas** di nomor milik orang lain. ID nomor milik orang lain dianggap tidak
  ada (404) pada semua operasi sesi.
- **Webhook fail-closed.** `POST /api/webhooks/waha/:kunci` wajib `X-Webhook-Hmac` (HMAC-SHA512 atas body mentah).
  Secret tiap sesi diturunkan dari `WAHA_WEBHOOK_MASTER_SECRET` dan nama sesi, tidak disimpan. Tanpa tanda tangan,
  tanda tangan salah, atau kunci tak dikenal: 401 dengan pesan yang sama. Pemilik chat selalu dari baris sesi di
  database, tidak pernah dari body.
- **Hanya chat 1:1** (`@c.us`, `@lid`). Grup, status, broadcast, dan channel diabaikan. Lampiran disimpan sebagai
  penanda `[Lampiran: <mimetype>]`; berkas lampiran dari pesan baru diunduh (lihat _Berkas di chat_).
- **Idempotensi.** Event yang sama tidak menggandakan pesan; gema pesan yang dikirim dari SMGE diadopsi.
  Mengirim ulang dengan `clientMessageId` yang sama tidak mengirim dua kali.
- **Tulis dulu, kirim kemudian.** Pesan keluar disimpan `SENDING` sebelum memanggil WAHA. Yang macet lebih dari
  `WAHA_SEND_STUCK_SECONDS` ditandai gagal oleh worker. Gagal karena **timeout** berarti status tidak pasti:
  pesan mungkin sudah terkirim, periksa ponsel sebelum mengirim ulang.
- **Kirim ditolak** bila nomor belum `WORKING`, pelanggan baru saja menulis "stop/berhenti/…" (dibuka lagi setelah
  ia menulis hal lain), atau nomornya ada di **daftar larangan kontak** (DNC, kanal telepon).
- **"Stop" otomatis masuk daftar larangan.** Pesan masuk yang seluruh isinya "stop", "berhenti", "unsubscribe",
  "jangan kirim (pesan) lagi", atau "jangan hubungi lagi" (tanpa memedulikan tanda baca dan huruf besar) menambahkan
  nomornya ke DNC, dan semua prospek dengan nomor itu ikut ditandai "jangan dihubungi" (izin dicabut, tugas terbuka
  dibatalkan). Hanya pesan yang masuk lewat webhook dan berusia kurang dari 24 jam; riwayat yang diimpor dan pesan dari
  ponsel Anda sendiri tidak memicunya. "cukup" dan "hentikan" tetap memblokir balasan sampai pelanggan menulis lagi,
  tetapi **tidak** masuk DNC karena bisa bermakna lain. Konsekuensinya:
  - **Larangan berlaku untuk semua pengguna**, sama seperti entri manual, dan tetap berlaku walau pelanggan menulis
    lagi. Hanya pengguna ber-izin `dnc:manage` yang bisa mencabutnya (menu larangan kontak), mis. bila pelanggan
    ternyata ingin lanjut atau "stop" itu salah paham.
  - Entri tercatat atas nama pemilik nomor yang menerima pesan, dengan alasan "Meminta berhenti lewat WhatsApp".
    Audit `dnc.added_by_opt_out` mencatat jumlah prospek terdampak, tanpa nomor.
  - Tab **Permintaan berhenti** (dulu "Berhenti dihubungi") di halaman WhatsApp mendaftar nomor yang menolak, dengan cara menolaknya ("Membalas 2",
    "Mengetik stop"; entri lama tanpa keterangan tampil "Meminta berhenti"), sejak kapan, dan sudah berapa lama. Larangan
    **tidak punya batas waktu** ("Selamanya"), jadi tidak ada hitungan mundur. Pengguna biasa hanya melihat nomor yang
    menolak lewat nomornya sendiri; Super Admin melihat semua. Paling banyak 200 terbaru.
    Pemilik izin `dnc:manage` (Super Admin) bisa mencentang nomor lalu **Hapus dari daftar** setelah ada persetujuan
    baru dari pemilik nomor (`POST /whatsapp/opt-outs/remove`, hanya entri hasil penolakan WhatsApp, tercatat di audit).
    Status prospek terkait tidak dipulihkan otomatis.
  - Dicatat sebelum pesan disimpan: bila gagal, webhook gagal dan WAHA mengulang, sehingga permintaan tidak hilang.
- **Tanya "mau tetap dapat info?"** (kirim terjadwal, aktif secara bawaan, bisa dimatikan per pengiriman). Menambah
  "Mau tetap dapat info dari kami? Balas 1 untuk Ya, 2 untuk Tidak." di akhir pesan. Balasan utuh "2" atau "tidak"
  memasukkan nomor ke DNC dengan aturan yang sama seperti "stop", **hanya** bila pesan terakhir kita di chat itu memuat
  pertanyaan tersebut. Ini balasan teks biasa, bukan tombol "Penawaran dan pengumuman" milik WhatsApp.
- **Penerima yang belum membalas tetap dikirimi** kirim terjadwal; tidak ada jeda atau batas jumlah kiriman. Yang dilewati
  hanya nomor di daftar larangan kontak (termasuk yang membalas 2 atau ketik stop) dan nomor sendiri. Konsekuensinya
  nomor yang tidak menjawab bisa dikirimi berkali-kali, yang menaikkan risiko dilaporkan dan nomor diblokir WhatsApp.
- **Pembatas kirim** di memori proses: jeda minimum + acak antar pesan per nomor, dan batas per menit per chat dan
  per nomor (429). Dengan beberapa replika API, batas berlaku per replika.
- **Status koneksi.** Dari webhook `session.status` dan worker (tiap menit). Nomor yang turun dari `WORKING` bukan
  karena tindakan user ditandai terputus dan tampil sebagai spanduk di halaman WhatsApp.
- **Audit.** Mulai/berhenti/putus sesi dan setiap pengiriman dicatat; isi pesan tidak masuk audit, log, atau pesan error.

## Endpoint

| Method | Path                                                | Akses               | Keterangan                                                                                                                   |
| ------ | --------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/whatsapp/config`                                  | `whatsapp:use`      | `{ enabled, maxSessionsPerUser, singleSession }`                                                                             |
| GET    | `/whatsapp/sessions`                                | `whatsapp:use`      | Nomor milik sendiri + status langsung dari WAHA (satu panggilan)                                                             |
| GET    | `/whatsapp/sessions/health`                         | `whatsapp:use`      | `{ linked, connectionLost, lostLabels }` dari data tersimpan, tanpa WAHA                                                     |
| POST   | `/whatsapp/sessions`                                | `whatsapp:use`      | `{ label (1–40) }` tambah nomor dan jalankan; 409 bila batas tercapai                                                        |
| PATCH  | `/whatsapp/sessions/:id`                            | `whatsapp:use`      | `{ label }` ganti nama                                                                                                       |
| DELETE | `/whatsapp/sessions/:id`                            | `whatsapp:use`      | Hanya bila belum tersambung dan tanpa chat                                                                                   |
| GET    | `/whatsapp/sessions/:id/contacts`                   | `whatsapp:use`      | `?search=` kontak ponsel (maks. 50); `available=false` bila sinkronisasi mati                                                |
| POST   | `/whatsapp/sessions/:id/chats`                      | `whatsapp:use`      | `{ phone, name? }` buka chat dengan nomor; 422 tidak terdaftar, 429 batas harian                                             |
| POST   | `/whatsapp/sessions/:id/sync-history`               | `whatsapp:use`      | Jalankan impor riwayat sekarang (latar belakang); `{ started }`                                                              |
| GET    | `/whatsapp/sessions/:id/contacts/export`            | `whatsapp:use`      | Semua kontak tersimpan sebagai CSV (milik sendiri); 409 bila belum tersinkron                                                |
| POST   | `/whatsapp/sessions/:id/check-numbers`              | `whatsapp:use`      | `{ phones[1–20] }`: `{ results[{phone, status: registered/not_registered/unchecked}] }`                                      |
| GET    | `/whatsapp/broadcasts`                              | `whatsapp:use`      | Pengiriman terjadwal milik sendiri + kemajuan                                                                                |
| POST   | `/whatsapp/broadcasts`                              | `whatsapp:use`      | `{ sessionId, name, message, recipients[{phone,name?}], consent:true }`                                                      |
| POST   | `/whatsapp/broadcasts/import-recipients`            | `whatsapp:use`      | Multipart `file` (.csv/.txt/.xlsx, maks. 1 MB): `{ recipients[{phone,name?,vars?}], invalid, variables[] }`, tanpa menyimpan |
| POST   | `/whatsapp/broadcasts/attachments`                  | `whatsapp:use`      | Multipart `file` (JPEG ≤ 5 MB / PDF ≤ 10 MB): `{ id, filename, mimetype, size }`                                             |
| GET    | `/whatsapp/broadcasts/:id`                          | `whatsapp:use`      | Detail + status tiap penerima                                                                                                |
| GET    | `/whatsapp/broadcasts/:id/export`                   | `whatsapp:use`      | Laporan CSV milik sendiri                                                                                                    |
| POST   | `/whatsapp/broadcasts/:id/{pause,resume,cancel}`    | `whatsapp:use`      | Jeda, lanjutkan, batalkan                                                                                                    |
| POST   | `/whatsapp/sessions/:id/{start,stop,logout,reset}`  | `whatsapp:use`      | Kelola satu nomor sendiri                                                                                                    |
| GET    | `/whatsapp/sessions/:id/qr`                         | `whatsapp:use`      | Gambar QR (`no-store`); 404 bila belum siap                                                                                  |
| GET    | `/whatsapp/chats`                                   | `whatsapp:use`      | `page`, `pageSize`, `search`, `unreadOnly`, `sessionId`; + `unreadTotal`                                                     |
| GET    | `/whatsapp/chats/:id`                               | `whatsapp:use`      | Pesan terakhir (maks. 200), `canReply`, `replyBlockedReason`                                                                 |
| POST   | `/whatsapp/chats/:id/read`                          | `whatsapp:use`      | Tandai terbaca di SMGE                                                                                                       |
| POST   | `/whatsapp/chats/:id/send`                          | `whatsapp:use`      | `{ text (1–4096), clientMessageId (8–64, [A-Za-z0-9_-]) }`                                                                   |
| GET    | `/whatsapp/admin/sessions`                          | Super Admin         | Semua nomor + status                                                                                                         |
| POST   | `/whatsapp/admin/sessions/:sessionId/{stop,logout}` | Super Admin         | Hentikan/putuskan satu nomor; tidak ada hapus                                                                                |
| POST   | `/webhooks/waha/:kunci`                             | publik, HMAC-SHA512 | Event `message`, `message.any`, `message.ack`, `session.status`                                                              |

## Keterbatasan

- Chat menampilkan teks, gambar, stiker, dan video MP4. Suara, dokumen, dan lokasi tetap penanda `[Lampiran: …]`. Balasan di tab Chat bisa membawa satu lampiran (`POST /whatsapp/chats/:id/send-attachment`, jenis dan batas ukuran sama dengan kirim terjadwal; keterangan opsional). Di chat bisa dipilih sampai 10 berkas sekaligus; dikirim berurutan sebagai pesan terpisah, keterangan menempel pada berkas pertama yang bukan suara, dan dashboard menunggu bila kena jeda kirim. Kirim terjadwal tetap satu lampiran. Gambar dan video (MP4, maks. 16 MB) dari balasan chat maupun dari pelanggan disimpan di database dan tampil atau bisa diputar di chat; PDF tampil sebagai penanda. Video dari kirim terjadwal **tidak** disimpan (akan tergandakan per penerima). Video menambah ukuran database dengan cepat, dan belum ada pembersihan terpisah untuknya. Balasan-kutipan dan indikator mengetik belum ada.
- Memulai chat satu per satu dari kontak ponsel atau nomor yang diketik; belum ada pemilihan dari prospek CRM.
- Bentuk respons kontak WAHA (`/api/contacts/all`) mengikuti dokumentasi dan diuji dengan server tiruan; endpoint
  asli baru terverifikasi menolak (400) saat store mati. Cek `/api/contacts/check-exists` terverifikasi pada WAHA asli.
- Chat belum otomatis ditautkan ke prospek CRM (nomor tersimpan di chat; pencocokan ke prospek menyusul).
- "Stop" eksplisit otomatis masuk DNC (lihat _Aturan yang ditegakkan_), tetapi hanya dari webhook langsung, bukan dari riwayat yang diimpor, dan tidak ada notifikasi ke pemilik nomor atau antarmuka khusus untuk meninjau entri otomatis.
- Diuji dengan WAHA Core 2026.9.2 sungguhan: membuat beberapa sesi sekaligus, webhook bertanda tangan, status, dan QR
  per nomor. Pengiriman dan penerimaan pesan nyata butuh nomor yang dipindai dan belum diuji.
- Satu nomor WhatsApp hanya boleh tertaut ke satu slot (di semua akun). Begitu dua sesi WORKING memakai nomor yang
  sama (dicek saat webhook `session.status` WORKING, saat daftar nomor dimuat, dan oleh pemantau tiap menit), slot yang
  **lebih dulu dibuat** dipertahankan dan yang lain diputus otomatis (`duplicate_blocked_at` terisi, tercatat di audit,
  tidak dihitung sebagai "terputus tanpa disengaja"). Kartu nomor menampilkan alasannya sampai tersambung lagi dengan
  nomor lain. Tanpa ini setiap chat tercatat ganda dan batas kirim nomor itu terhitung dua kali.
- Pembatas kirim dan jeda berada di memori proses (per replika).

## Pengembangan

```bash
pnpm --filter @smge/shared test
pnpm --filter @smge/api test                                   # termasuk waha-signature & send-limiter
pnpm --filter @smge/api test:e2e --testPathPattern whatsapp    # gateway WAHA palsu, tanpa jaringan
# UI kirim terjadwal (impor, cek nomor, unduh laporan), API di-mock, dashboard harus berjalan di :3000:
BROWSER_EXECUTABLE="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node apps/dashboard/test/whatsapp-broadcast-tools.browser.cjs
```
