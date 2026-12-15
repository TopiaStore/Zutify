// Lencana Zutify. Setiap lencana punya target (goal) dan nilai saat ini
// yang dihitung dari fakta mendengarkan nyata; lencana terbuka saat nilai >= goal.
// Yang belum terbuka tetap ada di daftar (ditampilkan gelap), yang sudah terbuka
// tampil dengan warna aslinya.
import { dayKey } from './listening.js';

const H = n => n * 3600, M = n => n * 60;
const pad = n => String(n).padStart(2, '0');

export const CATEGORIES = {
  time: { label: 'Waktu Dengar', icon: 'Timer', colors: ['#f7b733', '#fc4a1a'] },
  plays: { label: 'Putaran Lagu', icon: 'Repeat', colors: ['#4facfe', '#1d4ed8'] },
  tracks: { label: 'Lagu Berbeda', icon: 'Music', colors: ['#43e97b', '#0f9b8e'] },
  artists: { label: 'Artis Berbeda', icon: 'Mic', colors: ['#f78ca0', '#d6336c'] },
  genres: { label: 'Lintas Genre', icon: 'SlidersHorizontal', colors: ['#a18cd1', '#6a3dc8'] },
  days: { label: 'Hari Aktif', icon: 'CalendarDays', colors: ['#5ee7df', '#2563eb'] },
  streak: { label: 'Runtutan Hari', icon: 'Flame', colors: ['#ff9a44', '#e11d48'] },
  favorite: { label: 'Lagu Favorit', icon: 'Disc3', colors: ['#fbc2eb', '#c026d3'] },
  fan: { label: 'Penggemar Artis', icon: 'Star', colors: ['#ffe259', '#ffa751'] },
  likes: { label: 'Disukai', icon: 'Heart', colors: ['#ff758c', '#ff2d55'] },
  playlists: { label: 'Playlist', icon: 'ListMusic', colors: ['#8ec5fc', '#4f46e5'] },
  downloads: { label: 'Unduhan', icon: 'Download', colors: ['#84fab0', '#16a34a'] },
  moments: { label: 'Momen Dengar', icon: 'Moon', colors: ['#667eea', '#2d3a8c'] },
  special: { label: 'Hari Spesial', icon: 'PartyPopper', colors: ['#f6d365', '#fda085'] },
  journey: { label: 'Perjalanan', icon: 'Compass', colors: ['#c3cfe2', '#5b6b8c'] },
};

export const TIERS = ['Perunggu', 'Perak', 'Emas', 'Platinum', 'Berlian'];

function series(category, key, items, { icon, unit, format }) {
  const total = items.length;
  return items.map(([goal, name, description], index) => ({
    id: `${category}-${key}-${goal}`,
    name, description, category, goal,
    icon: icon || CATEGORIES[category].icon,
    tier: Math.min(TIERS.length - 1, Math.floor(index * TIERS.length / total)),
    unit, format,
  }));
}

const fmtDuration = s => s >= 3600 ? `${Number((s / 3600).toFixed(1))} jam` : s >= 60 ? `${Math.round(s / 60)} mnt` : `${Math.round(s)} dtk`;
const fmtCount = (n, unit) => `${Math.floor(n)} ${unit}`;

const TIME = series('time', 'seconds', [
  [30, 'Awal Cerita', 'Mendengarkan setidaknya 30 detik pertama.'],
  [M(5), 'Lima Menit Pertama', 'Mencapai 5 menit waktu dengar.'],
  [M(15), 'Seperempat Jam', 'Mencapai 15 menit waktu dengar.'],
  [M(30), 'Setengah Jam', 'Mencapai 30 menit waktu dengar.'],
  [H(1), 'Satu Jam Bersama', 'Mencapai 1 jam waktu dengar nyata.'],
  [H(2), 'Dua Jam Mengalun', 'Mencapai 2 jam waktu dengar.'],
  [H(3), 'Tiga Jam Hanyut', 'Mencapai 3 jam waktu dengar.'],
  [H(5), 'Lima Jam Nada', 'Mencapai 5 jam waktu dengar.'],
  [H(8), 'Sehari Kerja', 'Mencapai 8 jam waktu dengar.'],
  [H(10), 'Sepuluh Jam', 'Mencapai 10 jam waktu dengar.'],
  [H(12), 'Setengah Hari', 'Mencapai 12 jam waktu dengar.'],
  [H(15), 'Lima Belas Jam', 'Mencapai 15 jam waktu dengar.'],
  [H(20), 'Dua Puluh Jam', 'Mencapai 20 jam waktu dengar.'],
  [H(24), 'Sehari Penuh', 'Mencapai 24 jam waktu dengar.'],
  [H(30), 'Tiga Puluh Jam', 'Mencapai 30 jam waktu dengar.'],
  [H(40), 'Empat Puluh Jam', 'Mencapai 40 jam waktu dengar.'],
  [H(50), 'Setengah Abad Jam', 'Mencapai 50 jam waktu dengar.'],
  [H(75), 'Tujuh Puluh Lima', 'Mencapai 75 jam waktu dengar.'],
  [H(100), 'Seratus Jam', 'Mencapai 100 jam waktu dengar.'],
  [H(150), 'Seratus Lima Puluh', 'Mencapai 150 jam waktu dengar.'],
  [H(200), 'Dua Ratus Jam', 'Mencapai 200 jam waktu dengar.'],
  [H(250), 'Maraton Nada', 'Mencapai 250 jam waktu dengar.'],
  [H(300), 'Tiga Ratus Jam', 'Mencapai 300 jam waktu dengar.'],
  [H(365), 'Sejam Setiap Hari', 'Mencapai 365 jam waktu dengar.'],
  [H(500), 'Lima Ratus Jam', 'Mencapai 500 jam waktu dengar.'],
  [H(750), 'Legenda Waktu', 'Mencapai 750 jam waktu dengar.'],
  [H(1000), 'Seribu Jam', 'Mencapai 1.000 jam waktu dengar.'],
], { format: fmtDuration });

const PLAYS = series('plays', 'count', [
  [1, 'Putaran Pertama', 'Menyelesaikan 1 putaran lagu yang dihitung.'],
  [5, 'Lima Putaran', 'Mencapai 5 putaran lagu.'],
  [10, 'Pendengar Setia', 'Mencapai 10 putaran lagu.'],
  [25, 'Dua Puluh Lima', 'Mencapai 25 putaran lagu.'],
  [50, 'Setengah Ratus', 'Mencapai 50 putaran lagu.'],
  [75, 'Tujuh Puluh Lima Putaran', 'Mencapai 75 putaran lagu.'],
  [100, 'Seratus Putaran', 'Mencapai 100 putaran lagu.'],
  [150, 'Seratus Lima Puluh Putaran', 'Mencapai 150 putaran lagu.'],
  [200, 'Dua Ratus Putaran', 'Mencapai 200 putaran lagu.'],
  [250, 'Kolektor Putaran', 'Mencapai 250 putaran lagu.'],
  [300, 'Tiga Ratus Putaran', 'Mencapai 300 putaran lagu.'],
  [400, 'Empat Ratus Putaran', 'Mencapai 400 putaran lagu.'],
  [500, 'Lima Ratus Putaran', 'Mencapai 500 putaran lagu.'],
  [750, 'Mesin Putar', 'Mencapai 750 putaran lagu.'],
  [1000, 'Seribu Putaran', 'Mencapai 1.000 putaran lagu.'],
  [1500, 'Seribu Lima Ratus', 'Mencapai 1.500 putaran lagu.'],
  [2000, 'Dua Ribu Putaran', 'Mencapai 2.000 putaran lagu.'],
  [2500, 'Piringan Tak Henti', 'Mencapai 2.500 putaran lagu.'],
  [3000, 'Tiga Ribu Putaran', 'Mencapai 3.000 putaran lagu.'],
  [5000, 'Lima Ribu Putaran', 'Mencapai 5.000 putaran lagu.'],
  [7500, 'Raja Putaran', 'Mencapai 7.500 putaran lagu.'],
  [10000, 'Sepuluh Ribu Putaran', 'Mencapai 10.000 putaran lagu.'],
], { unit: 'putaran' });

const TRACKS = series('tracks', 'unique', [
  [1, 'Lagu Pertama', 'Mendengarkan 1 lagu.'],
  [3, 'Tiga Lagu', 'Mendengarkan 3 lagu berbeda.'],
  [5, 'Penjelajah Musik', 'Mendengarkan 5 lagu berbeda.'],
  [10, 'Sepuluh Lagu', 'Mendengarkan 10 lagu berbeda.'],
  [15, 'Lima Belas Lagu', 'Mendengarkan 15 lagu berbeda.'],
  [20, 'Dua Puluh Lagu', 'Mendengarkan 20 lagu berbeda.'],
  [25, 'Rak Kecil', 'Mendengarkan 25 lagu berbeda.'],
  [30, 'Tiga Puluh Lagu', 'Mendengarkan 30 lagu berbeda.'],
  [40, 'Empat Puluh Lagu', 'Mendengarkan 40 lagu berbeda.'],
  [50, 'Lima Puluh Lagu', 'Mendengarkan 50 lagu berbeda.'],
  [75, 'Tujuh Puluh Lima Lagu', 'Mendengarkan 75 lagu berbeda.'],
  [100, 'Seratus Lagu', 'Mendengarkan 100 lagu berbeda.'],
  [150, 'Kurator Muda', 'Mendengarkan 150 lagu berbeda.'],
  [200, 'Dua Ratus Lagu', 'Mendengarkan 200 lagu berbeda.'],
  [250, 'Perpustakaan Nada', 'Mendengarkan 250 lagu berbeda.'],
  [300, 'Tiga Ratus Lagu', 'Mendengarkan 300 lagu berbeda.'],
  [400, 'Empat Ratus Lagu', 'Mendengarkan 400 lagu berbeda.'],
  [500, 'Lima Ratus Lagu', 'Mendengarkan 500 lagu berbeda.'],
  [750, 'Ensiklopedia Lagu', 'Mendengarkan 750 lagu berbeda.'],
  [1000, 'Seribu Lagu', 'Mendengarkan 1.000 lagu berbeda.'],
], { unit: 'lagu' });

const ARTISTS = series('artists', 'unique', [
  [1, 'Artis Pertama', 'Mendengarkan 1 artis.'],
  [3, 'Tiga Suara', 'Mendengarkan 3 artis berbeda.'],
  [5, 'Lima Artis', 'Mendengarkan 5 artis berbeda.'],
  [10, 'Sepuluh Artis', 'Mendengarkan 10 artis berbeda.'],
  [15, 'Lima Belas Artis', 'Mendengarkan 15 artis berbeda.'],
  [20, 'Dua Puluh Artis', 'Mendengarkan 20 artis berbeda.'],
  [25, 'Pemburu Suara', 'Mendengarkan 25 artis berbeda.'],
  [30, 'Tiga Puluh Artis', 'Mendengarkan 30 artis berbeda.'],
  [40, 'Empat Puluh Artis', 'Mendengarkan 40 artis berbeda.'],
  [50, 'Lima Puluh Artis', 'Mendengarkan 50 artis berbeda.'],
  [75, 'Panggung Besar', 'Mendengarkan 75 artis berbeda.'],
  [100, 'Seratus Artis', 'Mendengarkan 100 artis berbeda.'],
  [150, 'Festival Pribadi', 'Mendengarkan 150 artis berbeda.'],
  [200, 'Dua Ratus Artis', 'Mendengarkan 200 artis berbeda.'],
], { unit: 'artis' });

const GENRES = series('genres', 'unique', [
  [1, 'Genre Pertama', 'Mendengarkan musik dari 1 genre.'],
  [2, 'Dua Warna', 'Mendengarkan musik dari 2 genre.'],
  [3, 'Lintas Genre', 'Mendengarkan musik dari 3 genre.'],
  [4, 'Empat Genre', 'Mendengarkan musik dari 4 genre.'],
  [5, 'Lima Genre', 'Mendengarkan musik dari 5 genre.'],
  [6, 'Enam Genre', 'Mendengarkan musik dari 6 genre.'],
  [8, 'Pelangi Nada', 'Mendengarkan musik dari 8 genre.'],
  [10, 'Sepuluh Genre', 'Mendengarkan musik dari 10 genre.'],
  [12, 'Dua Belas Genre', 'Mendengarkan musik dari 12 genre.'],
  [15, 'Tanpa Batas Genre', 'Mendengarkan musik dari 15 genre.'],
], { unit: 'genre' });

const DAYS = series('days', 'active', [
  [1, 'Hari Pertama', 'Mendengarkan pada 1 hari.'],
  [2, 'Hari Kedua', 'Aktif mendengarkan pada 2 hari berbeda.'],
  [3, 'Tiga Hari', 'Aktif mendengarkan pada 3 hari berbeda.'],
  [5, 'Lima Hari', 'Aktif mendengarkan pada 5 hari berbeda.'],
  [7, 'Sepekan Aktif', 'Aktif mendengarkan pada 7 hari berbeda.'],
  [10, 'Sepuluh Hari', 'Aktif mendengarkan pada 10 hari berbeda.'],
  [14, 'Dua Pekan', 'Aktif mendengarkan pada 14 hari berbeda.'],
  [20, 'Dua Puluh Hari', 'Aktif mendengarkan pada 20 hari berbeda.'],
  [30, 'Sebulan Aktif', 'Aktif mendengarkan pada 30 hari berbeda.'],
  [45, 'Empat Puluh Lima Hari', 'Aktif mendengarkan pada 45 hari berbeda.'],
  [60, 'Dua Bulan Aktif', 'Aktif mendengarkan pada 60 hari berbeda.'],
  [90, 'Tiga Bulan Aktif', 'Aktif mendengarkan pada 90 hari berbeda.'],
  [120, 'Empat Bulan Aktif', 'Aktif mendengarkan pada 120 hari berbeda.'],
  [150, 'Lima Bulan Aktif', 'Aktif mendengarkan pada 150 hari berbeda.'],
  [180, 'Setengah Tahun', 'Aktif mendengarkan pada 180 hari berbeda.'],
  [200, 'Dua Ratus Hari', 'Aktif mendengarkan pada 200 hari berbeda.'],
  [250, 'Dua Ratus Lima Puluh Hari', 'Aktif mendengarkan pada 250 hari berbeda.'],
  [300, 'Tiga Ratus Hari', 'Aktif mendengarkan pada 300 hari berbeda.'],
  [365, 'Setahun Aktif', 'Aktif mendengarkan pada 365 hari berbeda.'],
], { unit: 'hari' });

const STREAK = series('streak', 'best', [
  [2, 'Dua Hari Beruntun', 'Mendengarkan 2 hari berturut-turut.'],
  [3, 'Tiga Hari Beruntun', 'Mendengarkan 3 hari berturut-turut.'],
  [5, 'Lima Hari Beruntun', 'Mendengarkan 5 hari berturut-turut.'],
  [7, 'Sepekan Beruntun', 'Mendengarkan 7 hari berturut-turut.'],
  [10, 'Sepuluh Hari Beruntun', 'Mendengarkan 10 hari berturut-turut.'],
  [14, 'Dua Pekan Beruntun', 'Mendengarkan 14 hari berturut-turut.'],
  [21, 'Tiga Pekan Beruntun', 'Mendengarkan 21 hari berturut-turut.'],
  [30, 'Sebulan Beruntun', 'Mendengarkan 30 hari berturut-turut.'],
  [45, 'Api Tak Padam', 'Mendengarkan 45 hari berturut-turut.'],
  [60, 'Dua Bulan Beruntun', 'Mendengarkan 60 hari berturut-turut.'],
  [90, 'Tiga Bulan Beruntun', 'Mendengarkan 90 hari berturut-turut.'],
  [100, 'Seratus Hari Beruntun', 'Mendengarkan 100 hari berturut-turut.'],
  [180, 'Setengah Tahun Beruntun', 'Mendengarkan 180 hari berturut-turut.'],
  [365, 'Setahun Beruntun', 'Mendengarkan 365 hari berturut-turut.'],
], { unit: 'hari' });

const FAVORITE = series('favorite', 'plays', [
  [3, 'Mulai Suka', 'Memutar satu lagu yang sama 3 kali.'],
  [5, 'Lagu Andalan', 'Memutar satu lagu yang sama 5 kali.'],
  [10, 'Repeat Mode', 'Memutar satu lagu yang sama 10 kali.'],
  [20, 'Hafal Liriknya', 'Memutar satu lagu yang sama 20 kali.'],
  [25, 'Lagu Wajib', 'Memutar satu lagu yang sama 25 kali.'],
  [50, 'Soundtrack Hidup', 'Memutar satu lagu yang sama 50 kali.'],
  [100, 'Seratus Kali Sama', 'Memutar satu lagu yang sama 100 kali.'],
  [200, 'Tak Pernah Bosan', 'Memutar satu lagu yang sama 200 kali.'],
  [500, 'Lagu Abadi', 'Memutar satu lagu yang sama 500 kali.'],
], { unit: 'kali' });

const FAN = series('fan', 'seconds', [
  [M(10), 'Penggemar Baru', 'Mendengarkan satu artis selama 10 menit.'],
  [M(30), 'Penggemar Serius', 'Mendengarkan satu artis selama 30 menit.'],
  [H(1), 'Fans Sejam', 'Mendengarkan satu artis selama 1 jam.'],
  [H(3), 'Fans Berat', 'Mendengarkan satu artis selama 3 jam.'],
  [H(5), 'Fans Garis Keras', 'Mendengarkan satu artis selama 5 jam.'],
  [H(10), 'Fandom Resmi', 'Mendengarkan satu artis selama 10 jam.'],
  [H(24), 'Sehari untuk Idola', 'Mendengarkan satu artis selama 24 jam.'],
  [H(50), 'Penggemar Nomor Satu', 'Mendengarkan satu artis selama 50 jam.'],
  [H(100), 'Fans Legendaris', 'Mendengarkan satu artis selama 100 jam.'],
], { format: fmtDuration });

const LIKES = series('likes', 'count', [
  [1, 'Suka Pertama', 'Menyukai 1 lagu.'],
  [5, 'Lima Hati', 'Menyukai 5 lagu.'],
  [10, 'Sepuluh Hati', 'Menyukai 10 lagu.'],
  [25, 'Koleksi Hati', 'Menyukai 25 lagu.'],
  [50, 'Lima Puluh Hati', 'Menyukai 50 lagu.'],
  [100, 'Seratus Hati', 'Menyukai 100 lagu.'],
  [200, 'Dua Ratus Hati', 'Menyukai 200 lagu.'],
  [500, 'Hati Tak Terhingga', 'Menyukai 500 lagu.'],
], { unit: 'lagu' });

const PLAYLISTS = series('playlists', 'count', [
  [1, 'Playlist Pertama', 'Membuat 1 playlist.'],
  [3, 'Tiga Playlist', 'Memiliki 3 playlist.'],
  [5, 'Lima Playlist', 'Memiliki 5 playlist.'],
  [10, 'Kurator Playlist', 'Memiliki 10 playlist.'],
  [20, 'Dua Puluh Playlist', 'Memiliki 20 playlist.'],
  [50, 'Arsitek Playlist', 'Memiliki 50 playlist.'],
], { unit: 'playlist' });

const DOWNLOADS = series('downloads', 'count', [
  [1, 'Unduhan Pertama', 'Mengunduh 1 lagu untuk luring.'],
  [5, 'Lima Unduhan', 'Mengunduh 5 lagu untuk luring.'],
  [10, 'Siap Luring', 'Mengunduh 10 lagu untuk luring.'],
  [25, 'Dua Puluh Lima Unduhan', 'Mengunduh 25 lagu untuk luring.'],
  [50, 'Bekal Perjalanan', 'Mengunduh 50 lagu untuk luring.'],
  [100, 'Seratus Unduhan', 'Mengunduh 100 lagu untuk luring.'],
], { unit: 'lagu' });

const flag = (category, id, name, description, icon, key) => ({ id: `${category}-${id}`, name, description, category, icon, goal: 1, tier: 2, key, unit: '' });

const MOMENTS = [
  flag('moments', 'dawn', 'Burung Pagi', 'Mendengarkan antara pukul 04.00–05.59.', 'Bird', 'dawn'),
  flag('moments', 'morning', 'Semangat Pagi', 'Mendengarkan antara pukul 06.00–09.59.', 'Sunrise', 'morning'),
  flag('moments', 'noon', 'Teman Siang', 'Mendengarkan antara pukul 10.00–14.59.', 'Sun', 'noon'),
  flag('moments', 'afternoon', 'Senja Bernada', 'Mendengarkan antara pukul 15.00–17.59.', 'Sunset', 'afternoon'),
  flag('moments', 'evening', 'Malam Santai', 'Mendengarkan antara pukul 18.00–22.59.', 'CloudMoon', 'evening'),
  flag('moments', 'midnight', 'Tengah Malam', 'Mendengarkan antara pukul 23.00–00.59.', 'MoonStar', 'midnight'),
  flag('moments', 'owl', 'Burung Hantu', 'Mendengarkan antara pukul 01.00–03.59.', 'Moon', 'owl'),
  flag('moments', 'weekend', 'Akhir Pekan', 'Mendengarkan pada hari Sabtu atau Minggu.', 'Sofa', 'weekend'),
  flag('moments', 'weekday', 'Hari Kerja', 'Mendengarkan pada hari Senin–Jumat.', 'Briefcase', 'weekday'),
  flag('moments', 'monday', 'Senin Semangat', 'Mendengarkan pada hari Senin.', 'CalendarCheck', 'monday'),
  flag('moments', 'friday', 'Jumat Ceria', 'Mendengarkan pada hari Jumat.', 'Zap', 'friday'),
  flag('moments', 'sunday', 'Minggu Tenang', 'Mendengarkan pada hari Minggu.', 'Leaf', 'sunday'),
  flag('moments', 'allday', 'Sepanjang Hari', 'Mendengarkan pagi, siang, sore, dan malam dalam sehari.', 'Clock', 'allday'),
  flag('moments', 'fullweek', 'Tujuh Hari Lengkap', 'Pernah mendengarkan pada setiap hari dalam seminggu (Senin–Minggu).', 'CalendarRange', 'fullweek'),
  flag('moments', 'marathon', 'Maraton Sehari', 'Mendengarkan 3 jam atau lebih dalam satu hari.', 'Footprints', 'marathon'),
  flag('moments', 'bigday', 'Hari Besar', 'Memutar 30 lagu atau lebih dalam satu hari.', 'Tent', 'bigday'),
  flag('moments', 'explorer', 'Penjelajah Sehari', 'Mendengarkan 10 lagu berbeda dalam satu hari.', 'Luggage', 'explorer'),
];

const SPECIAL = [
  flag('special', 'newyear', 'Tahun Baru', 'Mendengarkan pada 1 Januari.', 'Sparkles', 'd-01-01'),
  flag('special', 'valentine', 'Hari Kasih Sayang', 'Mendengarkan pada 14 Februari.', 'HeartHandshake', 'd-02-14'),
  flag('special', 'musicday', 'Hari Musik Nasional', 'Mendengarkan pada 9 Maret.', 'Music4', 'd-03-09'),
  flag('special', 'kartini', 'Hari Kartini', 'Mendengarkan pada 21 April.', 'Flower2', 'd-04-21'),
  flag('special', 'pancasila', 'Hari Lahir Pancasila', 'Mendengarkan pada 1 Juni.', 'Feather', 'd-06-01'),
  flag('special', 'worldmusic', 'Hari Musik Sedunia', 'Mendengarkan pada 21 Juni.', 'Globe', 'd-06-21'),
  flag('special', 'merdeka', 'Hari Kemerdekaan', 'Mendengarkan pada 17 Agustus.', 'Flag', 'd-08-17'),
  flag('special', 'sumpah', 'Sumpah Pemuda', 'Mendengarkan pada 28 Oktober.', 'Hand', 'd-10-28'),
  flag('special', 'halloween', 'Malam Halloween', 'Mendengarkan pada 31 Oktober.', 'Ghost', 'd-10-31'),
  flag('special', 'pahlawan', 'Hari Pahlawan', 'Mendengarkan pada 10 November.', 'Medal', 'd-11-10'),
  flag('special', 'christmas', 'Malam Natal', 'Mendengarkan pada 25 Desember.', 'TreePine', 'd-12-25'),
  flag('special', 'yearend', 'Penutup Tahun', 'Mendengarkan pada 31 Desember.', 'Wine', 'd-12-31'),
];

const JOURNEY = [
  flag('journey', 'installed', 'Aplikasi Terpasang', 'Memasang Zutify di layar utama.', 'Smartphone', 'installed'),
  flag('journey', 'account', 'Punya Akun', 'Masuk dengan akun Zutify.', 'UserRound', 'signedIn'),
  flag('journey', 'verified', 'Email Terverifikasi', 'Memverifikasi alamat email akun.', 'BadgeCheck', 'verified'),
  flag('journey', 'private', 'Sesi Privat', 'Mencoba mode sesi privat.', 'EyeOff', 'privateSession'),
  flag('journey', 'week1', 'Seminggu Bersama', 'Sudah 7 hari sejak pertama kali mendengarkan.', 'Sprout', 'age7'),
  flag('journey', 'month1', 'Sebulan Bersama', 'Sudah 30 hari sejak pertama kali mendengarkan.', 'Leaf', 'age30'),
  flag('journey', 'year1', 'Setahun Bersama', 'Sudah 365 hari sejak pertama kali mendengarkan.', 'TreeDeciduous', 'age365'),
  flag('journey', 'collector', 'Kolektor Lengkap', 'Punya lagu disukai, playlist, dan unduhan sekaligus.', 'Trophy', 'collector'),
  flag('journey', 'half', 'Setengah Jalan', 'Membuka separuh dari seluruh lencana.', 'Medal', 'half'),
  flag('journey', 'all', 'Pemburu Lencana', 'Membuka semua lencana lainnya.', 'Crown', 'all'),
];

export const BADGES = [...TIME, ...PLAYS, ...TRACKS, ...ARTISTS, ...GENRES, ...DAYS, ...STREAK, ...FAVORITE, ...FAN, ...LIKES, ...PLAYLISTS, ...DOWNLOADS, ...MOMENTS, ...SPECIAL, ...JOURNEY];
export const BADGE_COUNT = BADGES.length;

function dayStats(activity) {
  const days = Object.keys(activity?.days || {}).filter(Boolean).sort();
  let best = 0, run = 0, previous = null, marathon = false, bigday = false, explorer = false;
  const weekdays = new Set(), dates = new Set();
  for (const day of days) {
    const metrics = Object.values(activity.days[day] || {});
    const seconds = metrics.reduce((n, m) => n + (Number(m?.seconds) || 0), 0);
    const plays = metrics.reduce((n, m) => n + (Number(m?.plays) || 0), 0);
    if (!seconds && !plays) continue;
    if (seconds >= H(3)) marathon = true;
    if (plays >= 30) bigday = true;
    if (metrics.filter(m => (Number(m?.seconds) || 0) > 0).length >= 10) explorer = true;
    const date = new Date(`${day}T12:00:00`);
    weekdays.add(date.getDay());
    dates.add(day.slice(5));
    const current = Math.round(date.getTime() / 86400000);
    run = previous !== null && current - previous === 1 ? run + 1 : 1;
    previous = current;
    best = Math.max(best, run);
  }
  const active = days.filter(day => Object.values(activity.days[day] || {}).some(m => (Number(m?.seconds) || 0) > 0 || (Number(m?.plays) || 0) > 0));
  return { active: active.length, best, weekdays, dates, marathon, bigday, explorer };
}

function hourStats(activity) {
  const hours = new Set(), perDay = new Map();
  const stamps = [...(activity?.recent || []).map(r => r.at), ...Object.values(activity?.totals || {}).map(m => m?.lastAt)].filter(v => Number.isFinite(v) && v > 0);
  for (const at of stamps) {
    const date = new Date(at), hour = date.getHours();
    hours.add(hour);
    const key = dayKey(at), set = perDay.get(key) || new Set();
    set.add(hour < 10 ? 'pagi' : hour < 15 ? 'siang' : hour < 18 ? 'sore' : 'malam');
    perDay.set(key, set);
  }
  const between = (a, b) => [...hours].some(h => h >= a && h <= b);
  return {
    dawn: between(4, 5), morning: between(6, 9), noon: between(10, 14), afternoon: between(15, 17), evening: between(18, 22),
    midnight: hours.has(23) || hours.has(0), owl: between(1, 3),
    allday: [...perDay.values()].some(set => set.size >= 4),
  };
}

// Mengumpulkan fakta dari ringkasan aktivitas dan koleksi pengguna.
export function buildBadgeFacts({ activity, summary, likedCount = 0, playlistCount = 0, downloadCount = 0, installed = false, signedIn = false, verified = false, privateSession = false, now = Date.now() }) {
  const days = dayStats(activity), hours = hourStats(activity);
  const topArtistSeconds = summary?.topArtists?.[0]?.seconds || 0;
  const topSongPlays = Math.max(0, ...(summary?.topSongs || []).map(song => Number(song.plays) || 0));
  const ageDays = activity?.since ? Math.floor((now - activity.since) / 86400000) : 0;
  const facts = {
    time: summary?.totalSeconds || 0, plays: summary?.totalPlays || 0, tracks: summary?.uniqueTracks || 0,
    artists: summary?.topArtists?.length || 0, genres: summary?.topGenres?.length || 0,
    days: days.active, streak: days.best, favorite: topSongPlays, fan: topArtistSeconds,
    likes: likedCount, playlists: playlistCount, downloads: downloadCount,
    flags: {
      ...hours,
      weekend: days.weekdays.has(0) || days.weekdays.has(6), weekday: [1, 2, 3, 4, 5].some(d => days.weekdays.has(d)),
      monday: days.weekdays.has(1), friday: days.weekdays.has(5), sunday: days.weekdays.has(0), fullweek: days.weekdays.size >= 7,
      marathon: days.marathon, bigday: days.bigday, explorer: days.explorer,
      installed, signedIn, verified, privateSession,
      age7: (summary?.totalSeconds || 0) > 0 && ageDays >= 7, age30: (summary?.totalSeconds || 0) > 0 && ageDays >= 30, age365: (summary?.totalSeconds || 0) > 0 && ageDays >= 365,
      collector: likedCount > 0 && playlistCount > 0 && downloadCount > 0,
    },
  };
  for (const date of days.dates) facts.flags[`d-${date}`] = true;
  return facts;
}

const valueOf = (badge, facts) => badge.key ? (facts.flags[badge.key] ? 1 : 0) : Number(facts[badge.category]) || 0;

// Mengembalikan semua lencana beserta status terbuka dan progres 0–1.
export function evaluateBadges(facts) {
  const base = BADGES.filter(badge => badge.key !== 'half' && badge.key !== 'all').map(badge => {
    const value = valueOf(badge, facts);
    const earned = value >= badge.goal;
    const format = badge.format || (n => badge.unit ? fmtCount(n, badge.unit) : String(Math.floor(n)));
    return { ...badge, value, earned, progress: Math.max(0, Math.min(1, value / badge.goal)), progressText: badge.key ? (earned ? 'Terbuka' : 'Belum terbuka') : `${format(Math.min(value, badge.goal))} / ${format(badge.goal)}`, colors: CATEGORIES[badge.category].colors, categoryLabel: CATEGORIES[badge.category].label, tierLabel: TIERS[badge.tier] };
  });
  const earnedCount = base.filter(b => b.earned).length;
  const meta = BADGES.filter(badge => badge.key === 'half' || badge.key === 'all').map(badge => {
    const goal = badge.key === 'half' ? Math.ceil(base.length / 2) : base.length;
    const earned = earnedCount >= goal;
    return { ...badge, goal, value: earnedCount, earned, progress: Math.min(1, earnedCount / goal), progressText: `${earnedCount} / ${goal} lencana`, colors: CATEGORIES[badge.category].colors, categoryLabel: CATEGORIES[badge.category].label, tierLabel: TIERS[badge.tier] };
  });
  return [...base, ...meta];
}

export const groupBadges = badges => Object.entries(CATEGORIES).map(([id, info]) => ({ id, ...info, badges: badges.filter(b => b.category === id) })).filter(group => group.badges.length);

export const todayDate = (now = Date.now()) => { const d = new Date(now); return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
