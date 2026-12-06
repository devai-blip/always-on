# Recon map: Always On — gabungan Instagram, TikTok, Telegram, X, YouTube, WhatsApp (web + Android + iOS)

Scope: seluruh fitur keenam app (pilihan pemilik). Karena ukurannya XL, layar dikelompokkan ke 15 modul (A–O) dan 5 fase build (lihat bagian "Modul dan fase"), supaya bisa dibangun per irisan vertikal.
For: produk milik sendiri, pasar awal Indonesia.
Date: 2026-12-06

Metode: hanya sumber publik (help center, listing store, changelog resmi, dokumentasi API publik, berita). Tidak memakai akun siapa pun, tidak scraping, tidak membaca kode/API privat. Ketentuan layanan Meta, TikTok, X dan Google membatasi akses otomatis dan pengumpulan data, jadi akun pemilik sengaja tidak dipakai. Folder `screens/` kosong: screenshot referensi bisa diambil manual nanti dari listing store di tabel sumber, dan tidak pernah masuk ke app.

Singkatan app asli dipakai di seluruh dokumen: IG = Instagram, TT = TikTok, TG = Telegram, X = X/Twitter (+ XChat), YT = YouTube, WA = WhatsApp.

## Sources

| # | source | URL | notes |
| --- | --- | --- | --- |
| 1 | help center IG | https://help.instagram.com | feed, Reels, Stories, DM, privasi, akun remaja |
| 2 | help center TT | https://support.tiktok.com | For You, kamera/editor, LIVE, duet/stitch, privasi |
| 3 | FAQ TG | https://telegram.org/faq | chat, grup, channel, secret chat, bot |
| 4 | help center X | https://help.x.com | post, reply, repost, quote, bookmark, list, Premium |
| 5 | help center YT | https://support.google.com/youtube | upload, channel, playlist, Shorts, live, Studio |
| 6 | help center WA | https://faq.whatsapp.com | chat, grup, komunitas, channel, status, panggilan |
| 7 | pricing X Premium | https://help.x.com/en/using-x/x-premium | fitur yang dikunci berbayar |
| 8 | pricing YT Premium | https://www.youtube.com/premium | tanpa iklan, background play, download |
| 9 | pricing TG Premium | https://telegram.org/faq_premium | batas upload lebih besar, transkrip, dll. |
| 10 | pricing IG Plus / Meta | https://metricool.com/instagram-news/ | Instagram Plus (audiens story ganda, insight rewatch) dan tier Meta untuk kreator |
| 11 | changelog TG | https://telegram.org/blog | 2026: AI summaries, member tags, Login with Telegram, AI editor, live photos, guest AI bots, smartwatch, Communities, rich text editor, welcome messages |
| 12 | changelog WA | https://blog.whatsapp.com | 2026: member tags, text stickers, event reminders; sebelumnya channel questions, missed call messages |
| 13 | changelog YT | https://blog.youtube/news-and-events/innovation-youtube-era-made-on-viewers-creators/ | Made On YouTube 2026: custom feeds, Shorts series, A/B test video, auto-dubbing live |
| 14 | changelog TT | https://newsroom.tiktok.com | 2026: Shared Collection, komentar stiker/foto/video, voice comment, polls, Repost Notes, TikTok GO, Shop |
| 15 | changelog IG (tracker) | https://napoleoncat.com/blog/instagram-new-features-and-updates/ | 2026: Edits, Instants, susun ulang carousel setelah terbit, game di DM, Features (video panjang) |
| 16 | XChat | https://www.macrumors.com/2026/04/24/xchat-app-now-available/ | app chat X terpisah: E2E, grup, panggilan, file, disappearing |
| 17 | listing store IG | https://apps.apple.com/app/instagram/id389801252 · https://play.google.com/store/apps/details?id=com.instagram.android | screenshot layar utama |
| 18 | listing store TT | https://apps.apple.com/app/tiktok/id835599320 · https://play.google.com/store/apps/details?id=com.ss.android.ugc.trill | versi Play untuk Indonesia |
| 19 | listing store TG | https://apps.apple.com/app/telegram-messenger/id686449807 · https://play.google.com/store/apps/details?id=org.telegram.messenger | |
| 20 | listing store X | https://apps.apple.com/app/x/id333903271 · https://play.google.com/store/apps/details?id=com.twitter.android | |
| 21 | listing store YT | https://apps.apple.com/app/youtube/id544007664 · https://play.google.com/store/apps/details?id=com.google.android.youtube | |
| 22 | listing store WA | https://apps.apple.com/app/whatsapp-messenger/id310633997 · https://play.google.com/store/apps/details?id=com.whatsapp | |
| 23 | API publik TG | https://core.telegram.org/schema · https://core.telegram.org/bots/api | model data chat/grup/channel/pesan paling lengkap yang terbuka |
| 24 | API publik YT | https://developers.google.com/youtube/v3/docs | resource: videos, channels, playlists, comments, subscriptions, liveBroadcasts, liveChatMessages |
| 25 | API publik X | https://docs.x.com | objek post, user, like, repost, bookmark, list |
| 26 | API publik IG | https://developers.facebook.com/docs/instagram-platform | objek media, komentar, story (akun bisnis/kreator) |
| 27 | API publik TT | https://developers.tiktok.com/doc | objek video & user |
| 28 | API publik WA | https://developers.facebook.com/docs/whatsapp | tipe pesan (teks, media, lokasi, kontak, interaktif) |
| 29 | regulasi RI: PP Tunas | https://infopublik.id/kategori/pp-tunas/961932/pp-tunas-tunda-akses-media-sosial-bagi-anak-di-bawah-16-tahun | PP 17/2025: tunda akses medsos berisiko tinggi untuk anak < 16, verifikasi usia, pelaporan |
| 30 | regulasi RI: aturan teknis | https://perpustakaan.dpr.go.id/epaper/index/detail-export/id/20614 | berlaku 28 Maret 2026, pedoman teknis Permenkomdigi 9/2026 |
| 31 | akun pemilik | (tidak dipakai) | lihat Metode |
| 32 | video walkthrough | (belum dipakai) | opsional untuk replica-diff |

## Core loop

Satu akun, satu app: buka Always On, gulir konten (foto, teks, video pendek, video panjang) dari yang diikuti dan rekomendasi, bereaksi, lalu lanjut ngobrol dengan teman atau grup tanpa pindah app. Konten membuat orang datang, chat membuat orang tinggal.

Tiap app asli menyumbang satu loop:

- IG: lihat foto/carousel + story teman, like, komentar, DM.
- TT: geser video vertikal tanpa henti dari algoritma, follow, pakai suara yang sama untuk bikin video.
- TG: chat cepat lintas perangkat, grup besar, channel broadcast, bot.
- X: baca timeline teks real-time, reply, repost, quote, trending.
- YT: cari dan tonton video panjang, subscribe channel, komentar, playlist.
- WA: chat pribadi & grup keluarga/teman lewat nomor HP, status, panggilan, terenkripsi E2E.

## Screens

States: E = kosong, L = loading, F = terisi, X = error, P = izin ditolak/privat, M = mobile, O = offline.

### A. Auth & onboarding

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S01 | Splash / landing | buka app pertama kali, `/` (web, belum login) | pilih daftar atau masuk | Logo, Button primary/secondary | F, O |
| S02 | Daftar | S01 → Daftar | buat akun via HP, email, Google, Apple | Input, PhoneInput, OAuthButton | F, X (sudah terdaftar) |
| S03 | Verifikasi OTP | setelah S02 / S08 | konfirmasi HP/email | OTPInput, countdown kirim ulang | F, X (kode salah/kedaluwarsa) |
| S04 | Verifikasi usia | setelah S03 | tanggal lahir + cek usia (PP Tunas) | DatePicker, Banner, link persetujuan ortu | F, X (< 16: akun ditunda / mode remaja) |
| S05 | Setup profil | setelah S04 | nama, username, foto, bio | AvatarUpload, Input (cek username live) | F, X (username dipakai) |
| S06 | Pilih minat & ikuti akun | setelah S05 | isi feed awal | ChipGroup, UserRow + FollowButton | F, E |
| S07 | Izin kontak & notifikasi | setelah S06 | temukan teman, aktifkan push | PermissionCard | F, P |
| S08 | Masuk | S01 → Masuk, `/login` | login | Input, OAuthButton, link lupa sandi, QR login (web) | F, X |
| S09 | Pemulihan akun | S08 → lupa sandi | reset sandi / passkey | Input, OTPInput | F, X |

### B. Shell

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S10 | App shell | setelah login | navigasi antar modul | BottomNav (M), Sidebar 3 kolom (web), TopBar, FAB buat konten, badge unread | F, O |

### C. Feed foto & teks (IG + X)

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S11 | Beranda | tab Beranda, `/home` | feed post; tab Untukmu / Mengikuti | StoryBar, PostCard (foto, carousel, teks, poll), PullToRefresh, InfiniteList | E, L, F, X, O |
| S12 | Detail post | tap PostCard, `/p/:id` | lihat post + komentar | MediaCarousel, ActionBar, CommentList, CommentInput | L, F, X (dihapus), P (privat) |
| S13 | Thread teks | tap post teks, `/p/:id` | percakapan reply bercabang ala X | ThreadLine, PostCard, ReplyComposer | L, F, X |
| S14 | Composer post | FAB → Post | tulis teks, lampirkan foto, poll, thread | Textarea (hitung karakter), MediaPicker, PollEditor, AudienceSelect, Schedule | F, X (upload gagal) |
| S15 | Editor foto | S14 → pilih foto | crop, filter, tag orang, lokasi, alt text, susun carousel | CropTool, FilterStrip, TagPeople, LocationPicker | F |
| S16 | Repost / quote | ActionBar → repost | repost atau kutip dengan komentar | BottomSheet, QuoteCard | F |
| S17 | Share sheet | ActionBar → bagikan | kirim ke chat, story, salin link, aplikasi lain | ShareSheet, UserRow multi-select | F, E |
| S18 | Tersimpan / koleksi | Profil → Tersimpan | bookmark & koleksi (bisa dibagi bersama, TT Shared Collection) | Grid, CollectionCard | E, F |
| S19 | Daftar like / repost | S12 → angka like | siapa yang suka/repost | UserRow list | E, F, P |

### D. Story / status (IG + WA + TG)

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S20 | Story viewer | tap StoryBar | lihat story 24 jam | ProgressBars, tap kiri/kanan, ReplyInput, ReactionQuick | L, F, X |
| S21 | Kamera & editor story | StoryBar → + | foto/video/teks, stiker (poll, kuis, mention, link, musik, lokasi) | Camera, StickerTray, TextTool, DrawTool, AudienceSelect (teman dekat) | F, P (kamera ditolak) |
| S22 | Penonton story | story sendiri → geser atas | siapa melihat, balasan | UserRow list | E, F |
| S23 | Sorotan (highlights) | Profil → lingkaran sorotan | arsip story permanen | HighlightCircle, editor sampul | E, F |
| S24 | Teman dekat / audiens | Settings → teman dekat | daftar audiens terbatas | UserRow + Checkbox | E, F |

### E. Video pendek (TT + Reels + Shorts)

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S25 | Feed video pendek | tab Pendek, `/short` | geser vertikal; Untukmu / Mengikuti | VideoPlayer fullscreen, SideActions (like, komentar, simpan, bagi), CaptionOverlay, SoundChip | L, F, X, O |
| S26 | Panel komentar | SideActions → komentar | komentar teks/stiker/foto/video/suara, balas, like | BottomSheet, CommentList, CommentInput + attach | E, L, F |
| S27 | Kamera video | FAB → Video pendek | rekam multi-klip, timer, kecepatan, efek, filter | Camera, RecordButton, SegmentBar, EffectTray | F, P |
| S28 | Editor video | setelah S27 / upload galeri | trim, teks, stiker, suara, voiceover, teks otomatis | Timeline, TrimHandles, SoundPicker, CaptionTool | F, L (render) |
| S29 | Halaman suara | tap SoundChip | semua video yang memakai suara; pakai suara | SoundHeader, VideoGrid | L, F, E |
| S30 | Duet / stitch / remix | SideActions → bagi → duet | rekam berdampingan / sambung video lain | SplitCamera | F, P (pemilik mematikan) |
| S31 | Detail posting video | setelah S28 | caption, sampul, privasi, izin komentar/duet, jadwal | Textarea, CoverPicker, Toggle list | F, X |
| S32 | Draf | Profil → Draf | lanjutkan video belum terbit | Grid | E, F |

### F. Video panjang & live (YT)

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S33 | Tonton (beranda video) | tab Tonton, `/watch-home` | rekomendasi video panjang; chip kategori; custom feed | VideoCard (thumbnail, durasi, channel, views), ChipBar | E, L, F, X |
| S34 | Halaman tonton | tap VideoCard, `/v/:id` | player + info + komentar + video berikutnya | VideoPlayer (kualitas, kecepatan, subtitle, PiP, fullscreen, chapter), LikeDislike, SubscribeButton, Description (expand), CommentList, UpNext | L, F, X, P (privat/umur) |
| S35 | Halaman channel | tap nama channel, `/@handle` | tab Beranda, Video, Pendek, Live, Playlist, Post | Banner, ChannelHeader, Tabs, VideoGrid | E, F |
| S36 | Upload video panjang | FAB → Video | wizard: file, detail, thumbnail, bab, subtitle, visibilitas, jadwal | Stepper, FileDrop, ProgressBar, ThumbnailPicker | L (upload/proses), F, X |
| S37 | Playlist | channel → Playlist / tombol simpan | daftar putar, urutkan | PlaylistHeader, DraggableList | E, F |
| S38 | Feed langganan | Tonton → Langganan | video terbaru dari channel yang diikuti | VideoCard list, ChannelStrip | E, F |
| S39 | Riwayat & tonton nanti | Profil → Riwayat | riwayat tonton, lanjutkan, tonton nanti | VideoCard + progress | E, F |
| S40 | Studio kreator | Profil → Studio | daftar konten, analitik, moderasi komentar, A/B thumbnail | Chart, DataTable, Filter | E, L, F |
| S41 | Live viewer | tap live | tonton live + live chat + gift | VideoPlayer live, LiveChat, GiftTray | L, F, X (live berakhir) |
| S42 | Mulai live | FAB → Live | judul, audiens, kamera/stream key, co-host | Form, Camera, Toggle | F, P |

### G. Chat, grup, channel, panggilan (WA + TG + XChat + DM IG/TT)

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S43 | Daftar chat | tab Chat, `/chat` | semua percakapan; filter semua/belum dibaca/grup/favorit; arsip; pin; folder | ChatRow (avatar, nama, pratinjau, waktu, badge, centang), SearchBar, FilterChips | E, L, F, O |
| S44 | Ruang chat 1-1 | tap ChatRow, `/chat/:id` | kirim teks, media, voice note, dokumen; balas, reaksi, edit, hapus, teruskan, sematkan | MessageBubble (status kirim/terkirim/dibaca), Composer (emoji, lampiran, rekam suara), ReplyPreview, ReactionPicker, TypingIndicator | E, L, F, O (antre kirim) |
| S45 | Info chat / kontak | header S44 | media/file/link bersama, bisukan, pesan sementara, blokir, kode keamanan E2E | ProfileHeader, Tabs media, Toggle list | F |
| S46 | Chat baru | S43 → ikon pena | pilih kontak / cari username / undang | ContactList, SearchBar | E, F, P (kontak ditolak) |
| S47 | Buat grup | S46 → Grup baru | pilih anggota, nama, foto | UserRow multi-select, Input | F |
| S48 | Ruang chat grup | ChatRow grup | mention, poll, acara, tag anggota, topik (forum) | sama S44 + MentionList, PollBubble, EventBubble, TopicTabs | E, F |
| S49 | Info grup & admin | header S48 | anggota, peran admin, izin, link undangan, persetujuan masuk, riwayat pesan untuk anggota baru | MemberList, RoleBadge, PermissionToggles, InviteLink | F, P (bukan admin) |
| S50 | Direktori channel | tab Chat → Channel / Update | temukan & ikuti channel | ChannelCard, SearchBar | E, F |
| S51 | Tampilan channel | tap channel | broadcast satu arah; reaksi; komentar; pertanyaan | PostBubble, ReactionBar, CommentThread | E, F |
| S52 | Buat channel | S50 → Buat | nama, deskripsi, publik/privat, admin | Form | F |
| S53 | Komunitas | tab Chat → Komunitas | kumpulan grup + pengumuman + channel | CommunityHeader, GroupList | E, F |
| S54 | Panggilan | tombol telepon/video | panggilan suara/video 1-1 & grup, berbagi layar | CallScreen, ControlBar, ParticipantGrid | L (memanggil), F, X (gagal/sibuk), P (mic/kamera) |
| S55 | Riwayat panggilan | tab Panggilan | riwayat, link panggilan, panggilan tak terjawab | CallRow, link | E, F |
| S56 | Voice chat grup | grup → mulai voice chat | ruang suara/live di grup (Spaces X) | SpeakerGrid, RaiseHand | F |
| S57 | Penampil media | tap media di chat | lihat foto/video/dokumen, sekali lihat | MediaViewer | L, F, X |
| S58 | Bagikan lokasi | Composer → lampiran → lokasi | lokasi sekarang / live location | Map, DurationPicker | F, P |
| S59 | Bagikan kontak | Composer → lampiran → kontak | kirim kartu kontak | ContactCard | F |
| S60 | Picker emoji/stiker/GIF | Composer → emoji | emoji, stiker, GIF, buat stiker teks | Tabs, SearchBar, Grid | L, F |
| S61 | Chat bot / asisten AI | Chat → bot | bot & asisten AI dalam chat | MessageBubble + InlineButtons | F |
| S62 | Verifikasi enkripsi | S45 → enkripsi | cek kode keamanan E2E | QRCode, SafetyNumber | F |
| S63 | Pesan tersimpan | chat dengan diri sendiri | catatan pribadi | sama S44 | E, F |

### H. Cari & jelajah (IG Explore + X Explore + TT Discover + YT Search)

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S64 | Jelajah | tab Cari, `/explore` | grid konten rekomendasi | MasonryGrid, SearchBar | L, F |
| S65 | Hasil cari | ketik di SearchBar | tab: Teratas, Akun, Video, Foto, Pendek, Tagar, Suara, Channel, Grup | Tabs, ResultRow, riwayat cari | E, L, F |
| S66 | Trending | S64 → Trending | topik & tagar yang sedang ramai | TrendRow | L, F |
| S67 | Halaman tagar | tap #tagar | semua post bertagar | TagHeader, Grid | E, F |
| S68 | Peta / lokasi | tap lokasi / tab peta | konten & teman di peta | Map, Pin, Cluster | L, F, P (lokasi ditolak) |

### I. Profil

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S69 | Profil sendiri | tab Profil, `/@me` | grid post, pendek, video, repost, ditandai, sorotan, statistik | ProfileHeader, Tabs, Grid | E, F |
| S70 | Profil orang lain | tap avatar/nama, `/@handle` | ikuti, pesan, bisukan, blokir, laporkan | ProfileHeader, FollowButton (ikuti/diminta/mengikuti), OverflowMenu | F, P (akun privat), X (tidak ada/diblokir) |
| S71 | Edit profil | S69 → Edit | nama, username, bio, link, foto, banner, musik profil | Form, AvatarUpload | F, X |
| S72 | Pengikut / mengikuti | S69 → angka | daftar | UserRow list, SearchBar | E, F, P |
| S73 | QR profil | S69 → QR | bagikan profil via QR | QRCode, ScanQR | F, P (kamera) |

### J. Notifikasi

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S74 | Aktivitas | ikon lonceng, `/notifications` | like, komentar, mention, follow, permintaan ikut, video baru dari langganan | NotificationRow (dikelompokkan), FilterChips | E, L, F |
| S75 | Push notification | OS | buka konten terkait | (sistem) | F |

### K. Pengaturan & privasi

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S76 | Pengaturan | Profil → menu | indeks pengaturan | SettingsList, SearchBar | F |
| S77 | Akun & keamanan | S76 → Akun | username, email, HP, sandi, 2FA, passkey, sesi aktif | Form, SessionRow | F, X |
| S78 | Privasi | S76 → Privasi | akun privat, siapa bisa DM/komentar/mention/duet/telepon, terakhir dilihat, centang biru dibaca, foto profil | RadioGroup per item | F |
| S79 | Blokir / bisukan / batasi | S76 → Privasi | kelola daftar | UserRow + aksi | E, F |
| S80 | Notifikasi | S76 → Notifikasi | per jenis, per chat, jam tenang | Toggle list | F |
| S81 | Data & penyimpanan | S76 → Data | unduh otomatis, kualitas upload, hapus cache | Toggle, StorageBar | F |
| S82 | Tampilan & bahasa | S76 → Tampilan | tema gelap/terang, bahasa, ukuran teks, wallpaper chat | Radio, Slider | F |
| S83 | Kontrol konten | S76 → Konten | filter sensitif, kata tersembunyi, topik tidak diminati, reset feed | Toggle, TagInput | F |
| S84 | Waktu layar | S76 → Kesejahteraan | batas harian, pengingat istirahat | TimePicker | F |
| S85 | Akun remaja / pendampingan keluarga | S76 → Keluarga | tautkan akun ortu, batasan remaja (PP Tunas) | LinkCode, Toggle | F, P |
| S86 | Unduh data / hapus akun | S76 → Akun | ekspor data, nonaktifkan, hapus | Button danger, ConfirmDialog | F |
| S87 | Perangkat tertaut | S76 → Perangkat | login web/desktop via QR, keluarkan perangkat | QRScanner, DeviceRow | E, F |
| S88 | Ganti akun | tahan tab Profil | multi-akun | AccountRow | F |

### L. Keamanan & moderasi (sisi pengguna)

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S89 | Laporkan | menu ⋯ pada konten/akun/pesan | alur laporan bertingkat | BottomSheet, ReasonList, Textarea | F |
| S90 | Pusat bantuan | S76 → Bantuan | artikel & kontak | SearchBar, ArticleList | F |
| S91 | Catatan komunitas | di bawah post | konteks tambahan dari pengguna (X Community Notes, TT Footnotes) | NoteCard, RatingButtons | F |
| S92 | Status akun & banding | S76 → Status akun | pelanggaran & banding | StatusCard, Form | E, F |

### M. Monetisasi & niaga

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S93 | Langganan premium app | S76 → Premium | paket berbayar (bebas iklan, upload besar, dll.) | PlanCard, Checkout | F |
| S94 | Langganan kreator / member | profil kreator → Gabung | tier member, konten khusus | TierCard | F |
| S95 | Hadiah / tip | live / komentar / channel | Super Chat, gift, bintang | GiftTray, CoinBalance | F, X (saldo kurang) |
| S96 | Tag produk | post/video | produk di konten | ProductCard | F |
| S97 | Checkout | ProductCard → Beli | pembayaran | CheckoutForm | F, X |
| S98 | Dompet koin | S76 → Dompet | saldo koin, riwayat, tarik dana kreator | BalanceCard, TxRow | E, F |
| S99 | Profil bisnis & katalog | S76 → Alat bisnis | katalog, balasan cepat, pesan sambutan (WA Business) | CatalogGrid, Form | E, F |

### N. Web & legal

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S100 | Landing page marketing | `/` (tamu) | jelaskan Always On, unduh app | Hero, FeatureGrid, StoreBadges | F |
| S101 | Halaman legal | footer | Ketentuan, Privasi, Pedoman Komunitas, Kebijakan Anak | Prose | F |

### O. Admin internal (tidak ada di sisi pengguna app asli, tapi dibutuhkan)

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S102 | Antrean moderasi | `/admin/reports` | tindak laporan: hapus, peringatan, suspend | DataTable, ContentPreview, ActionBar | E, F |
| S103 | Manajemen pengguna | `/admin/users` | cari pengguna, status, verifikasi | DataTable, Detail | F |

Total: 103 layar.

## Flows

```
F01 Daftar dan masuk ke feed
    S01 -> S02 -> S03 -> S04 -> S05 -> S06 -> S07 -> S11
    happy path clicks: ~10 (WA: ~6 karena cukup nomor HP; IG/TT: ~10)
    edge: OTP tidak datang, nomor/email sudah terdaftar, username dipakai,
          usia < 16 (akun ditunda / butuh persetujuan ortu), izin ditolak, offline

F02 Posting foto / carousel
    S11 -> S14 -> S15 -> S14 -> terbit -> S12
    happy path clicks: 6
    edge: upload putus di tengah, format/ukuran tidak didukung, carousel > batas,
          tag akun yang memblokir, edit / susun ulang setelah terbit

F03 Posting teks / thread / poll
    S11 -> S14 (tulis, + tambah ke thread, + poll) -> terbit -> S13
    happy path clicks: 3
    edge: melebihi batas karakter, poll kedaluwarsa, hapus satu post di tengah thread

F04 Interaksi di feed
    S11 -> like (ketuk 2x) -> S12 komentar -> S16 repost/quote -> S17 kirim ke chat -> simpan (S18)
    happy path clicks: 1 per aksi
    edge: post dihapus saat dibuka, komentar dimatikan, akun privat, spam komentar

F05 Buat dan lihat story / status
    S11 -> S21 -> (stiker, teks, audiens) -> bagikan ; S20 lihat -> balas -> masuk S44
    happy path clicks: 4
    edge: kamera ditolak, story kedaluwarsa saat dibuka, audiens teman dekat

F06 Rekam dan posting video pendek
    S10 FAB -> S27 -> S28 -> S31 -> terbit -> S25
    happy path clicks: ~8
    edge: render gagal, suara tidak tersedia di wilayah, draf (S32), aplikasi ditutup saat upload

F07 Tonton video pendek
    S25 geser -> like -> S26 komentar -> follow -> S29 pakai suara -> S27
    happy path clicks: 1 per video
    edge: jaringan lambat (preload), video dihapus, konten sensitif tertutup

F08 Upload video panjang
    S10 FAB -> S36 (file -> detail -> thumbnail -> visibilitas) -> proses -> S34
    happy path clicks: ~8
    edge: file besar (resumable), proses transcode lama, jadwal tayang, hak cipta

F09 Tonton video panjang
    S33 -> S34 -> subscribe -> like -> komentar -> simpan ke playlist (S37) / tonton nanti (S39)
    happy path clicks: 2 sampai menonton
    edge: video privat/batas umur, lanjutkan dari posisi terakhir, ganti kualitas, offline

F10 Live streaming
    Kreator: S42 -> mulai -> akhiri -> simpan rekaman
    Penonton: S74/S11 -> S41 -> chat -> gift (S95)
    happy path clicks: kreator 3, penonton 1
    edge: koneksi kreator putus, chat banjir (slow mode), moderator, gift saldo kurang

F11 Mulai chat 1-1
    S70 -> Pesan -> S44   atau   S43 -> S46 -> pilih kontak -> S44
    happy path clicks: 2
    edge: penerima membatasi DM (masuk permintaan pesan), diblokir, akun belum ada (undang)

F12 Kirim media / voice note / dokumen
    S44 -> lampiran / tahan mikrofon -> kirim ; balas, reaksi, edit, hapus untuk semua, teruskan
    happy path clicks: 2
    edge: offline (antre lalu kirim), file > batas, batas waktu edit/hapus, sekali lihat

F13 Buat grup dan undang
    S43 -> S46 -> S47 -> S48 -> S49 link undangan -> bagikan
    happy path clicks: 5
    edge: grup penuh, persetujuan admin aktif, anggota baru melihat riwayat (opsional), keluar sebagai pemilik (pindah kepemilikan)

F14 Channel broadcast
    S50 -> S52 -> S51 posting ; pengguna lain: S50 -> ikuti -> reaksi
    happy path clicks: 4
    edge: channel privat via link, komentar dimatikan, admin ganda

F15 Panggilan suara / video
    S44 -> ikon telepon -> S54 -> akhiri -> S55
    happy path clicks: 1
    edge: tidak diangkat (pesan panggilan tak terjawab), jaringan buruk (turun ke audio), izin mic/kamera, panggilan grup

F16 Cari dan jelajah
    S64 -> ketik -> S65 -> buka hasil ; S66 -> S67
    happy path clicks: 2
    edge: tidak ada hasil, typo, kata terlarang, riwayat cari

F17 Ikuti / berhenti ikuti
    S70 -> Ikuti (akun privat: Diminta -> disetujui di S74)
    happy path clicks: 1
    edge: batas follow per jam (anti-spam), saling ikut, hapus pengikut

F18 Notifikasi ke konten
    push (S75) / S74 -> konten terkait
    happy path clicks: 1
    edge: konten sudah dihapus, notifikasi dibisukan, banyak notifikasi digabung

F19 Laporkan dan blokir
    menu ⋯ -> S89 -> alasan -> kirim -> (opsional) blokir
    happy path clicks: 4
    edge: laporan anak/CSAM (eskalasi wajib), laporan ganda, banding (S92)

F20 Privasi dan 2FA
    S76 -> S78 / S77 -> aktifkan 2FA -> kode cadangan
    happy path clicks: 5
    edge: kehilangan perangkat 2FA, sesi asing (keluarkan dari S77)

F21 Akun remaja / verifikasi usia
    S04 (usia < 18) -> mode remaja / < 16 ditunda -> S85 tautkan ortu
    happy path clicks: 4
    edge: usia dipalsukan, ortu menolak, ulang tahun ke-16/18 (buka batasan)

F22 Tautkan perangkat (web)
    web S08 tampil QR -> HP S87 pindai -> web masuk
    happy path clicks: 3
    edge: QR kedaluwarsa, HP offline, keluarkan perangkat dari jauh

F23 Dukung kreator
    S70 -> S94 gabung member / S95 kirim gift -> S97
    happy path clicks: 3
    edge: pembayaran gagal, refund, batas usia transaksi (PP Tunas)

F24 Unduh data / hapus akun
    S76 -> S86 -> konfirmasi -> (masa tenggang) -> terhapus
    happy path clicks: 4
    edge: batal dalam masa tenggang, data chat di perangkat lain

F25 Kreator cek analitik
    S69 -> S40 -> pilih konten -> grafik
    happy path clicks: 3
    edge: data belum ada (konten baru), rentang tanggal

F26 Admin menindak laporan
    S102 -> buka laporan -> tindakan -> notifikasi ke pengguna
    happy path clicks: 3
    edge: konten sudah dihapus pemilik, banding, laporan massal palsu
```

## Components

| component | variants | states | used on |
| --- | --- | --- | --- |
| Button | primary, secondary, ghost, danger, icon | default, hover, focus, disabled, loading | semua |
| Input / Textarea | text, password, phone, search, multiline + counter | default, focus, error, disabled | S02–S09, S14, S71 |
| OTPInput | 6 digit | default, error, resend countdown | S03, S09 |
| Avatar | xs–xl, dengan ring story, dengan status online, grup (tumpuk) | default, ring belum dilihat, ring sudah dilihat | hampir semua |
| BottomNav / Sidebar | mobile 5 tab, web 3 kolom | active, badge | S10 |
| TopBar | default, transparan (video), dengan search | default, scrolled | semua |
| PostCard | foto, carousel, teks, poll, repost, quote, video | default, sensitif tertutup, dihapus | S11, S13, S69 |
| ActionBar | like, komentar, repost, bagikan, simpan, jumlah | default, aktif, animasi like | S11, S12, S25, S34 |
| MediaCarousel | 1–20 item, dot indicator | loading, error | S12, S15 |
| VideoPlayer | inline, fullscreen vertikal, horizontal, live, mini/PiP | loading, buffering, paused, error, ended | S25, S34, S41 |
| StoryBar / StoryViewer | lingkaran, progress bar | belum/sudah dilihat | S11, S20, S43 |
| CommentList / CommentItem | teks, stiker, foto, video, suara, pinned, dari kreator | collapsed thread, loading more | S12, S26, S34 |
| Composer | post, komentar, chat (emoji, lampiran, voice note) | default, recording, sending, error | S14, S26, S44 |
| MessageBubble | teks, foto, video, voice, dokumen, lokasi, kontak, poll, event, sistem, stiker | sending, sent, delivered, read, failed, edited, deleted | S44, S48, S51 |
| ChatRow | 1-1, grup, channel, bot | unread, muted, pinned, typing, draft | S43 |
| ReactionPicker | emoji cepat + semua emoji | open, selected | S20, S44, S51 |
| BottomSheet / Modal | sheet, dialog, confirm, fullscreen | open, closed | semua |
| ShareSheet | ke chat, story, salin link, eksternal | default | S17 |
| Tabs / ChipBar | underline, pill, scrollable | active, disabled | S11, S33, S35, S43, S65 |
| UserRow | dengan FollowButton, Checkbox, aksi | default, selected | S06, S19, S46, S72 |
| FollowButton / SubscribeButton | ikuti, mengikuti, diminta, ikuti balik, subscribe + lonceng | default, loading | S06, S34, S70 |
| VideoCard | grid kecil, besar dengan thumbnail+durasi, list | loading skeleton, progress tonton | S33, S35, S38 |
| Camera | foto, video, multi-klip, dual | izin ditolak, recording | S21, S27, S30 |
| Editor tools | crop, filter, teks, stiker, draw, trim, sound | default | S15, S21, S28 |
| NotificationRow | like, komentar, mention, follow, request, sistem | unread, grouped | S74 |
| SettingsList / Toggle / RadioGroup | item, toggle, navigasi | on, off, disabled | S76–S88 |
| Toast / Snackbar | info, sukses, error, undo | auto-dismiss | semua |
| EmptyState | per layar dengan ilustrasi + CTA | — | semua layar dengan state E |
| Skeleton | card, row, grid | — | semua layar dengan state L |
| CallScreen | suara, video, grup | ringing, connected, reconnecting, ended | S54 |
| Map | pin, live location, cluster | loading, izin ditolak | S58, S68 |
| QRCode / QRScanner | profil, login perangkat, verifikasi E2E | — | S62, S73, S87 |
| DataTable / Chart | analitik, admin | empty, loading | S40, S102, S103 |
| GiftTray / CoinBalance | gift animasi | saldo kurang | S41, S95 |

## Inferred data model

Model ini menggabungkan bukti dari keenam app. Model app masing-masing hampir sama inti-nya (user, konten, relasi, pesan), jadi diusulkan satu model gabungan. replica-architect mengubahnya menjadi skema nyata.

```
User          id, phone?, email?, password_hash/oauth, birth_date, age_tier (child | teen | adult),
              status (active | deactivated | suspended), created_at
              evidence: S02–S04, help "hapus akun" (semua), PP Tunas (sumber 29–30)
              confidence: high

Profile       user_id, username (unik), display_name, bio, avatar_url, banner_url, links[],
              is_private, is_verified, profile_music?, follower_count, following_count, post_count
              evidence: S69–S71, X API user object, YT channels resource
              confidence: high

Device        id, user_id, platform, push_token, last_seen_at, is_primary, public_key (E2E)
              evidence: S77, S87 (WA linked devices, TG sesi aktif)
              confidence: high

Follow        follower_id, followee_id, status (active | pending), notify (bool), created_at
              evidence: S70, S72, akun privat (IG/X), subscribe + lonceng (YT)
              confidence: high  — catatan: "subscribe" YT = Follow dengan notify

Block / Mute / Restrict   actor_id, target_id, kind, scope (posts | stories | chat), created_at
              evidence: S79, help IG "restrict", help X "mute"
              confidence: high

Post          id, author_id, kind (photo | text | short_video | long_video | live_replay),
              caption/text, visibility (public | followers | close_friends | private | unlisted),
              reply_to_id?, quote_of_id?, repost_of_id?, thread_root_id?,
              sound_id?, location?, scheduled_at?, published_at, edited_at?,
              comments_enabled, duet_enabled, like_count, comment_count, repost_count, view_count,
              is_sensitive, status (draft | processing | published | removed)
              evidence: S11–S16, S25, S31, S34, S36; X API post object (reply/quote/repost);
                        YT videos resource (status.privacyStatus incl. unlisted)
              confidence: high untuk field inti, medium untuk penyatuan satu tabel

Media         id, owner_id, type (image | video | audio | file), url, mime, width, height,
              duration_s?, size_bytes, blurhash/thumbnail, hls_url?, alt_text?, processing_state
              evidence: IG media object, WA API media types, S36 proses video
              confidence: high

PostMedia     post_id, media_id, position, tagged_users[]
              evidence: carousel IG (S12, S15), susun ulang carousel 2026 (sumber 15)
              confidence: high

VideoMeta     post_id, chapters (json), subtitles[] (lang, url), thumbnail_variants[], category,
              age_restricted, made_for_kids
              evidence: S36, YT videos resource, A/B thumbnail (sumber 13)
              confidence: high

Comment       id, post_id, author_id, parent_id?, body, attachment_media_id?, kind (text | sticker | photo | video | voice),
              like_count, is_pinned, is_creator_liked, created_at, status
              evidence: S12, S26, S34; komentar stiker/foto/video/suara TT 2026 (sumber 14); YT commentThreads
              confidence: high

Reaction      user_id, target_type (post | comment | message | story), target_id, kind (like | dislike | emoji),
              created_at
              evidence: like (IG/X/TT), dislike (YT), emoji reaction (WA/TG)
              confidence: high

Bookmark / Collection   user_id, post_id, collection_id?; Collection: id, owner_id, name, is_shared, members[]
              evidence: S18, X bookmarks, TT Shared Collection (sumber 14)
              confidence: high

Hashtag / Mention   tag text; PostHashtag(post_id, tag_id); Mention(post_id|comment_id|message_id, user_id)
              evidence: S67, S48
              confidence: high

Sound         id, title, artist?, source_post_id?, audio_media_id, usage_count, is_original
              evidence: S29 (TT halaman suara), Reels audio
              confidence: high  — katalog musik berlisensi: skip

Poll          id, owner (post | message), question, options[], multi_choice, ends_at, is_anonymous;
              PollVote(poll_id, user_id, option_ids, voted_at)
              evidence: S14 (X poll), S48 (WA/TG poll), timestamp vote TG 2026 (sumber 11)
              confidence: high

Story         id, author_id, media_id, overlays (json: stiker, teks, mention, link, poll),
              audience (all | close_friends | custom), expires_at, highlight_id?
              StoryView(story_id, viewer_id, viewed_at, reaction?)
              evidence: S20–S24, WA status, TG stories, audiens ganda IG Plus (sumber 10)
              confidence: high

Playlist      id, owner_id, title, visibility; PlaylistItem(playlist_id, post_id, position)
              evidence: S37, YT playlists/playlistItems
              confidence: high

WatchHistory  user_id, post_id, position_s, completed, watched_at
              evidence: S39 (lanjutkan menonton)
              confidence: high

LiveStream    id, host_id, title, status (scheduled | live | ended), ingest_key, playback_url,
              started_at, ended_at, peak_viewers, co_hosts[], replay_post_id?
              LiveChatMessage(id, live_id, author_id, body, gift_id?, created_at)
              evidence: S41, S42, YT liveBroadcasts/liveChatMessages, TT LIVE, TG live stories
              confidence: high

Conversation  id, kind (direct | group | channel | community | saved | bot), title?, avatar?,
              description?, is_public, invite_link?, join_approval, history_visible_to_new,
              disappearing_ttl?, e2e (bool), community_id?, created_by, created_at
              evidence: S43–S53; TG schema (chat/channel), WA komunitas & channel
              confidence: high

ConversationMember   conversation_id, user_id, role (owner | admin | member | subscriber),
              permissions (json), member_tag?, muted_until?, pinned, archived, last_read_message_id, joined_at
              evidence: S49, member tags WA & TG 2026 (sumber 11–12)
              confidence: high

Message       id, conversation_id, sender_id, kind (text | image | video | voice | file | location |
              contact | poll | event | sticker | system | call), body / ciphertext, media_id?,
              reply_to_id?, forwarded_from?, topic_id?, view_once, edited_at?, deleted_for_all,
              expires_at?, created_at
              MessageReceipt(message_id, user_id, delivered_at, read_at)
              evidence: S44, S48, WA API message types, TG schema message, XChat (sumber 16)
              confidence: high

Call          id, conversation_id, kind (voice | video), started_by, started_at, ended_at, status
              (missed | answered | declined); CallParticipant(call_id, user_id, joined_at, left_at)
              evidence: S54, S55
              confidence: high

Notification  id, user_id, type, actor_ids[], target_type, target_id, read_at, created_at
              evidence: S74 (dikelompokkan: "A dan 12 lainnya menyukai")
              confidence: high

Report        id, reporter_id, target_type, target_id, reason, details, status (open | actioned | dismissed),
              created_at; ModerationAction(id, report_id?, admin_id, action, note, created_at)
              evidence: S89, S92, S102; kewajiban pelaporan PP Tunas
              confidence: medium (sisi admin tidak terlihat publik)

CommunityNote id, post_id, author_id, body, helpful_count, status
              evidence: S91 (X Community Notes, TT Footnotes)
              confidence: medium

AgeVerification / ParentLink   user_id, method, verified_at; parent_user_id, child_user_id, status, controls (json)
              evidence: S04, S85, PP Tunas
              confidence: medium (detail teknis dari Permenkomdigi 9/2026 perlu dibaca)

Subscription (premium) / Membership / Gift / Wallet / Transaction / Product
              user_id, plan/tier, status, provider_ref; Gift(id, name, price_coins); Wallet(user_id, balance);
              Transaction(id, user_id, kind, amount, ref); Product(id, seller_id, title, price, stock)
              evidence: S93–S99, YT member & Super Chat, TT gift & Shop, TG Stars
              confidence: medium
```

Relationships: User 1-1 Profile, User 1-n Device, User n-n User (Follow, Block), User 1-n Post, Post 1-n PostMedia n-1 Media, Post 1-n Comment (bercabang lewat parent_id), Post n-1 Sound, Post 0-1 VideoMeta, Post n-1 Post (reply/quote/repost/thread), User 1-n Story 1-n StoryView, User 1-n Playlist 1-n PlaylistItem, User 1-n LiveStream 1-n LiveChatMessage, Conversation 1-n ConversationMember n-1 User, Conversation 1-n Message 1-n MessageReceipt, Conversation 1-n Call, Community 1-n Conversation, User 1-n Notification, Report n-1 (Post | Comment | Message | User).

Keputusan desain yang perlu dikonfirmasi di replica-architect:

1. Satu tabel `Post` untuk foto, teks, video pendek dan video panjang (feed gabungan lebih mudah), atau tabel terpisah per format.
2. Chat terenkripsi E2E (seperti WA/XChat/secret chat TG) berarti server tidak bisa mencari isi pesan atau membuat ringkasan AI. Grup besar dan channel ala TG biasanya tidak E2E. Usulan: E2E untuk 1-1 dan grup kecil, cloud chat untuk grup besar dan channel.
3. Identitas: username wajib (seperti IG/X/TG), nomor HP opsional (WA wajib nomor).

## Feature matrix

See `features.csv` (181 baris). Must: 75, should: 51, could: 46, skip: 9. Dari jumlah itu 5 baris khas Always On (`original` = no), sehingga parity menghitung 167 fitur dengan 71 must-have. Kolom `original` = yes untuk semua fitur yang ada di minimal satu app asli; app asalnya ditulis di `notes`.

## Modul dan fase

| fase | isi | layar | catatan |
| --- | --- | --- | --- |
| 1 Fondasi + sosial inti | auth, verifikasi usia, profil, follow, feed foto & teks, komentar, like, repost, notifikasi, chat 1-1 & grup realtime, lapor & blokir, pengaturan dasar, web + Android + iOS | S01–S19, S43–S49, S57, S60, S69–S80, S89, S101–S102 | sudah layak dicoba pengguna nyata |
| 2 Story + video pendek + jelajah | story/status, kamera & editor, feed video vertikal, suara, cari, trending, tagar | S20–S32, S64–S67 | butuh pipeline video |
| 3 Video panjang + channel + panggilan | upload video panjang, halaman tonton, channel, playlist, riwayat, channel broadcast, komunitas, panggilan suara/video | S33–S39, S50–S55, S62 | butuh transcode HLS + WebRTC/TURN |
| 4 Kreator + live | live streaming, live chat, studio analitik, voice chat grup, bot/AI, perangkat tertaut, multi-akun | S40–S42, S56, S61, S63, S87, S88 | biaya infrastruktur naik tajam |
| 5 Monetisasi + niaga | premium, member, gift & koin, tag produk, checkout, profil bisnis, peta | S68, S93–S99 | butuh payment gateway lokal (Midtrans/Xendit) dan izin terkait |

## Out of scope (cannot or should not be cloned)

- Jaringan & pengguna keenam app (miliaran akun, graf pertemanan, konten mereka). Always On mulai dari nol pengguna.
- Katalog musik berlisensi (suara Reels/TikTok, YouTube Music). Pakai suara asli pengguna + pustaka bebas royalti, atau lisensi sendiri nanti.
- Algoritma rekomendasi asli dan data perilaku miliaran pengguna. Rekomendasi Always On dibangun dari nol (mulai dari aturan sederhana).
- Logo, ikon, nama, warna khas, suara notifikasi, ilustrasi, teks UI milik keenam app.
- Menyambungkan akun asli pengguna (feed IG/TT, chat WA pribadi) ke Always On: tidak tersedia lewat API resmi untuk keperluan ini.
- Kemitraan & konten eksklusif (Coachella di YT, TikTok GO/booking hotel, YouTube TV, Meta Verified).
- Jaringan iklan & ads manager skala besar (could, nanti).
- Blockchain/NFT gift TG, mata uang kripto.
- Fitur perangkat keras & ekosistem (Apple Watch app, smart TV app, kacamata Meta).

## Size

Screens 103, flows 26, entities ~30. Hard parts: pipeline video (upload resumable, transcode ke HLS, CDN, biaya penyimpanan dan bandwidth), chat realtime + enkripsi E2E multi-perangkat, feed rekomendasi, panggilan suara/video (WebRTC + TURN), live streaming (ingest RTMP/WHIP + distribusi), push notification di 3 platform, sinkron offline chat, moderasi konten + kewajiban PP Tunas (verifikasi usia, pelaporan, deteksi materi eksploitasi anak), skala fan-out notifikasi. Size: XL — rescope. Seluruh fitur tetap dicatat sesuai permintaan, tapi dibangun bertahap per fase di atas. Fase 1 sendiri kira-kira L (satu kuartal) untuk satu pengembang dibantu AI. Tidak ada janji tiruan sempurna.
