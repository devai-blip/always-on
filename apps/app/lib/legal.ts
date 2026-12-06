// Plain-language legal pages. Replace CONTACT with your own address before launch,
// and have the texts reviewed by a lawyer for your jurisdiction.
export const CONTACT = 'kontak@alwayson.example';
type Doc = { title: string; updated: string; sections: [string, string][] };

export const LEGAL: Record<'terms' | 'privacy' | 'guidelines' | 'children', Doc> = {
  terms: {
    title: 'Ketentuan Layanan', updated: '6 Desember 2026',
    sections: [
      ['Siapa yang boleh memakai', 'Always On hanya untuk pengguna berusia 16 tahun ke atas. Akun usia 16–17 tahun otomatis privat, tidak bisa siaran langsung, dan bisa didampingi orang tua lewat fitur Pendampingan Keluarga.'],
      ['Akunmu', 'Kamu bertanggung jawab atas aktivitas di akunmu. Jaga kata sandi, aktifkan autentikasi dua langkah, dan cabut perangkat yang hilang di Pengaturan → Perangkat tertaut.'],
      ['Kontenmu', 'Konten tetap milikmu. Dengan mengunggah, kamu memberi kami izin terbatas untuk menyimpan, memproses (misalnya mengubah video ke beberapa kualitas), dan menampilkannya kepada orang yang kamu pilih. Izin berakhir saat konten atau akunmu dihapus.'],
      ['Yang tidak boleh', 'Melanggar hukum, Pedoman Komunitas, atau hak orang lain; menyebar malware; mengakses akun orang lain; mengirim spam; atau mencoba membobol sistem.'],
      ['Penegakan', 'Kami dapat menghapus konten atau membatasi akun yang melanggar. Kamu akan diberi tahu alasannya dan bisa mengajukan keberatan lewat kontak di bawah.'],
      ['Penghapusan akun', 'Kamu bisa menghapus akun kapan saja. Akun dihapus permanen 14 hari setelah permintaan; selama itu kamu bisa membatalkannya.'],
      ['Tanpa jaminan', 'Layanan diberikan apa adanya. Kami berusaha menjaganya tetap aktif dan aman, tetapi tidak menjamin bebas gangguan.'],
      ['Kontak', `Pertanyaan dan keberatan: ${CONTACT}`],
    ],
  },
  privacy: {
    title: 'Kebijakan Privasi', updated: '6 Desember 2026',
    sections: [
      ['Pesan dan panggilan terenkripsi', 'Chat, grup, channel, lampiran, panggilan, dan siaran langsung dienkripsi ujung-ke-ujung. Kunci hanya ada di perangkatmu; server kami tidak bisa membaca isi pesan atau mendengar panggilan.'],
      ['Data yang kami simpan', 'Email, username, nama tampilan, foto profil, tanggal lahir (hanya untuk batas usia, tidak ditampilkan), post publik dan pengaturanmu, serta data teknis seperti waktu terakhir aktif. Untuk chat, server hanya menyimpan data terenkripsi dan siapa anggota percakapan.'],
      ['Untuk apa', 'Menjalankan layanan, menampilkan feed, mengirim notifikasi, mencegah spam dan penyalahgunaan, serta mematuhi hukum.'],
      ['Notifikasi', 'Notifikasi push tidak memuat isi pesan, hanya "Pesan baru dari …".'],
      ['Di mana data disimpan', 'Di server Supabase wilayah Singapura. Video bisa disimpan di penyimpanan yang dipilih pengelola layanan.'],
      ['Hak kamu', 'Melihat dan mengunduh datamu (Pengaturan → Akun → Ekspor data), memperbaikinya, membatasi siapa yang bisa melihat, dan menghapus akun. Ini sejalan dengan UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi.'],
      ['Berbagi data', 'Kami tidak menjual data pribadimu dan tidak memasang iklan. Data hanya dibuka kepada penegak hukum jika diwajibkan hukum, dan isi pesan terenkripsi tidak bisa kami buka.'],
      ['Kontak', `Petugas pelindungan data: ${CONTACT}`],
    ],
  },
  guidelines: {
    title: 'Pedoman Komunitas', updated: '6 Desember 2026',
    sections: [
      ['Hormati orang lain', 'Tidak ada pelecehan, perundungan, ancaman, atau ujaran kebencian berdasarkan suku, agama, ras, gender, disabilitas, atau orientasi.'],
      ['Keamanan anak', 'Tidak ada konten seksual yang melibatkan anak, dalam bentuk apa pun. Kami melaporkannya ke pihak berwenang.'],
      ['Konten sensitif', 'Kekerasan grafis dan konten dewasa harus ditandai "sensitif". Konten seksual eksplisit tidak diizinkan.'],
      ['Jujur', 'Tidak menyamar sebagai orang lain, menipu, menyebar hoaks berbahaya, atau menjual barang ilegal.'],
      ['Hak cipta', 'Unggah hanya konten milikmu atau yang boleh kamu bagikan.'],
      ['Melapor', 'Tekan "Laporkan" pada post, komentar, profil, chat, atau siaran langsung. Laporan ditinjau oleh moderator.'],
    ],
  },
  children: {
    title: 'Perlindungan Anak', updated: '6 Desember 2026',
    sections: [
      ['Batas usia', 'Usia minimal 16 tahun. Tanggal lahir dicek saat pendaftaran dan tidak bisa diubah setelahnya.'],
      ['Akun remaja (16–17 tahun)', 'Selalu privat, tidak muncul di rekomendasi orang asing, tidak bisa siaran langsung, dan pesan dari orang yang tidak diikuti masuk ke Permintaan Pesan.'],
      ['Pendampingan Keluarga', 'Remaja bisa menautkan akun orang tua. Orang tua bisa mengatur batas waktu layar harian, siapa yang boleh mengirim pesan, dan penyaringan konten sensitif, tanpa bisa membaca pesan.'],
      ['Mengikuti peraturan', 'Disusun mengacu pada PP No. 17 Tahun 2025 tentang tata kelola sistem elektronik dalam pelindungan anak.'],
      ['Melapor', `Laporan keselamatan anak diprioritaskan. Kontak darurat: ${CONTACT}`],
    ],
  },
};
