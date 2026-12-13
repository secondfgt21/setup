# gpay-closer — Automation Suite (Termux & Desktop Playwright Core)

Kumpulan skrip otomasi berbasis Node.js (`playwright-core` & ADB/Shizuku) yang dapat dijalankan langsung melalui satu pintu (**`main.mjs`**) maupun masing-masing file bot secara terpisah.

---

## Gate Utama (`main.mjs`)

Jalankan `main.mjs` untuk membuka menu pemilihan bot interaktif:

```bash
node main.mjs
```

Atau jalankan bot tertentu langsung lewat argumen CLI:

```bash
node main.mjs 1                 # Jalankan bot.mjs
node main.mjs bot1              # Jalankan bot1.mjs
node main.mjs bot3 5            # Jalankan bot3.mjs dengan 5 sesi paralel
node main.mjs bot5 emails.txt   # Jalankan bot5.mjs membaca daftar email
node main.mjs 8                 # Jalankan bot6.mjs --import-cookies
```

---

## Daftar & Fungsi Bot (`bot` – `bot6`)

| No | Skrip | Fungsi Utama | Input | Output / Efek |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **`bot.mjs`** | **Close Payment Profile & Family**<br>Menutup profil pembayaran Google Payments (`payments.google.com`) secara otomatis (termasuk konverter Base32 → TOTP 6 digit & bypass pop-up), lalu mengecek & menghapus anggota Google Family. | `accounts.json` *(array objek URL `akun.impura.id` atau kredensial)* | Profil pembayaran tertutup & anggota Google Family dibersihkan; screenshot error disimpan saat gagal. |
| 2 | **`bot1.mjs`** | **Auto Ganti Password & Authenticator**<br>Login ke akun Google, mengganti password menjadi password baru (`NEW_PASSWORD` di `bot1.mjs`), lalu merotasi/memasang Google Authenticator (2FA) baru melalui input QR/secret interaktif. | `accounts.json` + input kode/secret Authenticator di terminal | Password & 2FA baru tersimpan ke `berhasil.txt`. |
| 3 | **`bot2.mjs`** | **Check Captcha & Status Email Google (Live / Die)**<br>Menguji daftar email Google satu per satu untuk melihat apakah akun lolos sampai kolom password (`LIVE`) atau terblokir reCAPTCHA / tidak ditemukan (`DIE`). | `emails.txt` *(atau `email.txt` / `email`)* | Hasil dipisah otomatis ke `live.txt` & `die.txt`. |
| 4 | **`bot3.mjs`** | **Muse.ai Bulk Auto-Register & Waitlist (Playwright)**<br>Membuka banyak sesi Playwright paralel untuk daftar `https://muse.ai/`: input email → input OTP → isi nama & tanggal lahir acak Indonesia (jika kolom nama tidak ada, otomatis isi tanggal lahir saja) → konfirmasi → gabung daftar tunggu. | Input jumlah bot / email & OTP di terminal (bisa langsung via argumen) | Akun terdaftar tersimpan ke `muse-berhasil.txt`. |
| 5 | **`bot4.mjs`** | **Muse Multi Cloner Bulk Bot (ADB / Shizuku)**<br>Otomasi cepat pendaftaran akun aplikasi Android Muse menggunakan **Multi Cloner** lewat ADB/Shizuku dalam 3 fase (buka Multi Cloner → tap ikon cari kaca pembesar → ketik nomor ruang → klik Muse → isi email → input OTP massal → isi profil/tanggal lahir & daftar tunggu). | Input daftar email, nomor awal Muse (mis. `21`), & OTP di terminal | Akun terdaftar tersimpan ke `muse-berhasil.txt`. |
| 6 | **`bot5.mjs`** | **Muse.ai Bulk Login & Cookie Exporter**<br>Login single atau bulk paralel ke `https://muse.ai/` via Email + OTP, memverifikasi cookie sesi (`hatch_sess` / `__Host-hatch_one_tap`), dan mengekspor `storageState` Playwright. | Email dipisah koma atau file (`emails.txt`) + OTP di terminal | Single: `session_<email>.json`<br>Batch: 1 file `sessions_batch_*.txt` (dipisah `==============`) + salin otomatis ke folder Download HP. |
| 7 | **`bot6.mjs`** | **Google Lens Comic OCR (Desktop Headless)**<br>Mengunggah gambar komik secara berurutan (*natural sort*) ke Google Lens mode Desktop (`1280x800`), mengklik tombol pilih teks / menyalin via clipboard & ekstraksi DOM tanpa suara menu Google, serta mendukung resume otomatis. | Folder `./input-komik` (`.jpg`, `.jpeg`, `.png`, `.webp`) & opsional `./cookies.json` | Teks per halaman `./output-komik/halaman-XX.txt`, gabungan `./output-komik/semua-teks.txt`, dan checkpoint `./output-komik/progress.json`. |

---

## Modul Pendukung & Utilitas

- **`vpn.mjs`** — Adapter jaringan Proton VPN / WireGuard untuk Playwright (`wireproxy`, `proxy`, atau koneksi `system` dengan proteksi anti-WebRTC leak). Konfigurasi dibaca dari `vpn.config.json`, `.env`, dan `proton-wg.conf`. Cek koneksi via `node vpn.mjs` atau opsi `9` di `main.mjs`.
- **`device-profile.mjs`** — Membaca properti perangkat Android (`getprop`) / versi Chromium untuk menyinkronkan User-Agent, Client Hints (`Sec-CH-UA`), viewport, serta stealth anti-deteksi (`--disable-blink-features=AutomationControlled`). Mendukung mode `mobile` dan override `desktop` (dipakai oleh `bot6.mjs`).
- **`server.mjs`** — Web runner ringan di port `3000` (`npm run dev` / `npm start`) untuk mengedit `accounts.json` & `emails.txt`, menjalankan `bot.mjs`/`bot1.mjs`/`bot2.mjs`, dan memantau log + `live.txt`/`die.txt` dari browser.

---

## Persiapan & Instalasi

1. **Install dependensi:**
   ```bash
   npm install
   ```
2. **Termux Android:** Pastikan `chromium` sudah terpasang (`pkg install chromium` atau atur `CHROMIUM_PATH` di `.env`). Semua skrip Playwright sudah menyertakan patch `process.platform` (`android` → `linux`) agar `playwright-core` berjalan native di Termux.
3. **Google Lens OCR (`bot6.mjs`) dengan cookie akun (opsional, tanpa GUI):**
   Letakkan ekspor cookie JSON di `./cookies.json`, lalu impor ke profil persisten:
   ```bash
   node bot6.mjs --import-cookies
   node bot6.mjs
   ```
4. **Cek sintaks seluruh skrip:**
   ```bash
   npm run build
   npm run lint
   ```
