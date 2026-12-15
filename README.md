# Zutify — backend dan frontend

## Menjalankan

Gunakan Node.js 24, lalu jalankan:

```sh
npm ci
npm run dev
```

Untuk build produksi: `npm run build`. Konfigurasi contoh tersedia di `.env.example`. Backend ada di `backend/` dan `api/`; frontend ada di `src/` dan `public/`. File `vercel.json` menyediakan konfigurasi deployment Vercel. Dependensi dan hasil build tidak disertakan.

## Sebelum dijual atau digunakan publik

- Konfigurasi Firebase dan Turnstile publik masih merujuk ke proyek asal. Tinjau dan ganti dengan konfigurasi milik Anda, beserta aturan keamanan dan variabel lingkungan yang dibutuhkan.
- Musik contoh, artwork, foto, dan merek yang disertakan belum tentu memiliki izin untuk distribusi komersial. Tinjau `ASSET_CREDITS.md` dan `asset-metadata.json`, lalu dapatkan izin yang diperlukan atau ganti aset tersebut sebelum dijual/didistribusikan.
- Jangan membagikan kredensial pribadi atau file `.env` yang berisi rahasia.
- Folder Android, tes dan dokumentasi pengembangan tidak disertakan. Perintah tes dan Android di `package.json` membutuhkan file yang tidak disertakan dalam paket ini.
