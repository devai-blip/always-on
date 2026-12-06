# Always On

Media sosial baru yang berdiri sendiri: feed foto & teks, video pendek dan panjang, story, siaran langsung, chat terenkripsi end-to-end (pribadi, grup, channel), dan panggilan suara/video. Satu codebase untuk web, Android, dan iOS. Tidak tersambung ke Instagram, TikTok, Telegram, X, YouTube, atau WhatsApp.

Semua bagian memakai layanan **gratis**: Supabase Free, Web Push, Expo Push, STUN publik, GitHub Actions, dan hosting statis gratis.

Status: 63 dari 75 fitur wajib selesai, 12 sebagian; skor paritas 67/100 (`replica/features.csv`). Backend sudah terpasang di project Supabase `always-on` (`oymmblluanlnbqcqlnys`, Singapura).

## Isi repo

```
apps/app/              Expo Router: web, Android, iOS (+ PWA)
  dist/                hasil build web lengkap (PWA + push) -> host di mana saja
  dist-single/         always-on.html: seluruh app dalam satu file
packages/e2ee/         AO-E2E v2: kripto chat (libsodium) + tes
workers/transcoder/    worker video: FFmpeg -> HLS 240p-720p (Docker / GitHub Actions)
supabase/migrations/   skema Postgres + RLS + RPC + cron (11 migrasi)
supabase/functions/    push (Web Push + Expo), signup, livekit-* (opsional)
supabase/tests/        tes RLS di Postgres lokal
replica/               recon, matriks fitur, arsitektur
```

## Batasan lama dan penyelesaiannya

| Batasan | Penyelesaian (gratis) |
| --- | --- |
| Kunci perangkat dicuri membuka pesan lama | Prekey bertanda tangan yang diganti tiap minggu + kunci efemeral per pesan; kunci pesan dihapus dari server setelah diterima. Pesan lama tidak bisa dibuka dengan kunci yang dicuri belakangan. |
| Grup besar dan channel tidak E2E | Sender keys (seperti Signal): semua grup dan channel E2E; kunci diganti otomatis saat anggota keluar. |
| Panggilan hanya berdering saat app terbuka | Push notification: Web Push (browser & PWA, termasuk iPhone iOS 16.4+ yang ditambahkan ke Layar Utama) dan Expo Push (APK Android). |
| Batas file 50 MB Supabase Free | Upload dipecah per 45 MB, worker menyatukan lagi. Output bisa ke Backblaze B2 (10 GB gratis) atau disk worker. |
| HP harus memakai development build | PWA: buka web, "Tambahkan ke Layar Utama". APK Android bisa dibuat gratis dengan EAS (lihat bawah). |
| Desain sementara | Brand "signal amber", tema gelap/terang, kontras WCAG AA, bahasa Indonesia/Inggris. |
| Baru 7 dari 71 fitur wajib | 63 dari 75 fitur wajib selesai (lihat `replica/features.csv`). |
| Panggilan/live butuh SFU berbayar | WebRTC peer-to-peer: panggilan grup (mesh) dan live hingga 20 penonton, offer bertanda tangan kunci perangkat. LiveKit tetap bisa dipakai opsional. |
| Batas email Supabase Free | Fungsi `signup` membuat akun langsung aktif tanpa email konfirmasi (dibatasi 5 akun/IP/jam). |

## Memakai sekarang

**Cara tercepat:** buka `always-on.html` di Chrome, Edge, Firefox, atau Safari (desktop atau HP). Semua fitur jalan, kecuali notifikasi push (butuh versi yang di-hosting).

**Versi lengkap (PWA + push), gratis:** unggah isi `apps/app/dist/` ke salah satu:

- Cloudflare Pages: Workers & Pages → Create → Pages → Upload assets.
- Netlify Drop: seret folder `dist` ke app.netlify.com/drop.
- GitHub Pages: push `dist` ke branch `gh-pages`.

Pada host itu, atur fallback SPA (semua path ke `index.html`). Cloudflare Pages dan Netlify melakukannya otomatis untuk app satu halaman bila file `_redirects` berisi `/* /index.html 200`.

Lalu di Supabase: Authentication → URL Configuration → Site URL = alamat host-mu (supaya tautan reset sandi kembali ke app).

## Worker video (gratis)

Video diubah ke HLS oleh worker. Pilih salah satu:

1. **GitHub Actions** (tanpa server): push repo ke GitHub (privat boleh), lalu Settings → Secrets → Actions: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (dari dashboard Supabase → Project Settings → API). Workflow `.github/workflows/transcode.yml` berjalan tiap 10 menit.
2. **Raspberry Pi / PC sendiri**: `cd workers/transcoder && cp .env.example .env` (isi 2 nilai di atas) lalu `docker build -t ao-worker . && docker run -d --restart unless-stopped --env-file .env ao-worker`.

Service role key hanya untuk worker. Jangan pernah menaruhnya di app.

## Android dan iPhone

- **Android (APK gratis):** `npm i -g eas-cli && cd apps/app && eas login && eas build -p android --profile preview`. Akun Expo gratis mendapat antrean build gratis. Hasilnya APK yang bisa dipasang langsung.
- **iPhone:** pakai PWA (Safari → Bagikan → Tambahkan ke Layar Utama). Build iOS native butuh Apple Developer Program berbayar.

## Opsional (gratis)

- Login Google: Supabase → Authentication → Providers → Google, isi Client ID dari Google Cloud Console.
- TURN untuk jaringan ketat: jalankan coturn di Pi, isi `EXPO_PUBLIC_TURN_*`.
- Penyimpanan video besar: Backblaze B2, isi `OUTPUT_STORAGE=s3` dan `S3_*` di worker.
- Admin moderasi: `insert into public.admins (user_id) values ('<uuid kamu>');` di SQL Editor.

## Membangun ulang web

```bash
npm install
npm run build:web            # dist/ + dist-single/always-on.html
```

Nilai publik ada di `apps/app/.env` (URL Supabase, publishable key, VAPID public key). Kunci rahasia push ada di Supabase Vault, bukan di repo.

## Tes

```bash
npm test               # e2ee (10), transcoder (12), RLS (19 grup), edge functions (8)
npm run test:p2p       # WebRTC nyata di Chrome: mesh 3 orang, penyusup & MITM ditolak, live
npm run test:e2e-web   # always-on.html vs Supabase sungguhan: daftar, post, chat E2E, panggilan, grup
```

## Keamanan

- RLS di semua tabel; hak kolom membatasi apa yang boleh diubah (peran anggota, penghitung like, dan kunci tidak bisa diubah klien).
- Fungsi internal tidak bisa dipanggil lewat API; fungsi bantu hanya menjawab tentang pemanggilnya sendiri.
- Pesan, lampiran, panggilan, dan live terenkripsi ujung-ke-ujung; notifikasi push tidak memuat isi pesan.
- Di web, kunci perangkat disimpan di browser itu (tidak ada keystore perangkat keras). Pakai versi web hanya di komputer/HP sendiri, dan cabut perangkat yang hilang di Pengaturan → Perangkat tertaut.
- Aturan usia PP 17/2025: di bawah 16 ditolak, 16–17 akun privat, tanpa live, bisa didampingi orang tua.

## Yang masih di luar jangkauan gratis

- Build iOS native (Apple Developer Program berbayar). Jalan keluar gratis: PWA.
- Daftar hash materi eksploitasi anak hanya diberikan ke peserta program resmi; tabel dan pemeriksaannya sudah siap.
- Login dengan nomor HP (SMS berbayar); diganti kode masuk lewat email.
