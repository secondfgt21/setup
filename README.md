# gpay-closer

Suite otomasi berbasis **Node.js** dan **Playwright Core** (`playwright-core`) untuk mengelola akun Google secara otomatis di **Termux (Android)** maupun **Linux/Desktop**, dilengkapi **Web Runner UI** (`server.mjs`) untuk kontrol dan pemantauan dari browser.

---

## Struktur Proyek

| File | Deskripsi |
| --- | --- |
| `bot.mjs` | **Google Payments Auto-Closer & Family Cleaner** — Menutup profil Google Payments dan membersihkan anggota Google Family secara otomatis dari `accounts.json`. |
| `bot1.mjs` | **Google Password & Authenticator Rotator** — Mengganti kata sandi Google, merotasi 2FA Google Authenticator, dan menyimpan hasil ke `berhasil.txt`. |
| `bot2.mjs` | **Parallel Google Email Live/Die Checker** — Mengecek status email dari `emails.txt` secara paralel dengan context terisolasi dan manajemen antrean file otomatis. |
| `server.mjs` | **Web Runner Dashboard** (`PORT=3000`) — Antarmuka web untuk mengedit `accounts.json` / `emails.txt`, menjalankan/menghentikan `bot.mjs`, `bot1.mjs`, `bot2.mjs`, serta memantau log & hasil `live.txt` / `die.txt`. |
| `logger.mjs` | Modul logger terstruktur untuk `bot.mjs` dan `bot1.mjs`. |
| `accounts.json` | Daftar akun input untuk `bot.mjs` dan `bot1.mjs` (mendukung JSON array/objek maupun baris `email---password---2fa` / URL). |
| `emails.txt` | Daftar email (1 baris per email) untuk dicek oleh `bot2.mjs`. |
| `live.txt` / `die.txt` | File output hasil pengecekan `bot2.mjs` (bebas duplikat). |
| `.env.example` | Template variabel lingkungan (`CHROMIUM_PATH`, `PORT`, `CHECK_CONCURRENCY`). |

---

## Fitur Utama Setiap Bot

### 1. `bot.mjs` — Payments Profile & Family Closer
- Membaca daftar akun dari `accounts.json` (mendukung URL sumber kredensial seperti `https://akun.impura.id/...` maupun format langsung `email---password---2fa`).
- Login otomatis ke Google dengan konverter **Base32 Secret -> 6-digit TOTP**.
- Menutup profil Google Payments (`payments.google.com`) dan membersihkan anggota Google Family.
- Kompatibel dengan Termux Android (melakukan patch `process.platform` ke `linux` sebelum memuat `playwright-core`).

### 2. `bot1.mjs` — Password & Authenticator Rotator
- Menggunakan daftar akun dari `accounts.json`.
- Mengubah sandi akun Google ke sandi baru yang dikonfigurasi (`NEW_PASSWORD` di `bot1.mjs`) serta merotasi secret Google Authenticator (2FA).
- Menyimpan kredensial baru yang berhasil ke `berhasil.txt` dengan format `email---passwordBaru---secretBaru`.

### 3. `bot2.mjs` — Parallel Email Live/Die Checker
- **Stateless Ephemeral Context:** Setiap email dijalankan di `BrowserContext` terisolasi (`browser.newContext()`) dalam mode `headless: true` dan selalu ditutup (`page.close()` & `context.close()`) di blok `finally` agar tidak membawa sisa cookie/cache/storage.
- **Parallel Worker Pool & Periodic Restart:** Menjalankan pengecekan paralel sesuai `CHECK_CONCURRENCY` (default `3`), serta me-restart instance Chromium secara berkala setiap 18 item untuk mencegah memory leak.
- **Optimasi Kecepatan:** Memblokir aset berat (`image`, `stylesheet`, `font`, `media`) via `context.route`, navigasi `{ waitUntil: 'domcontentloaded' }`, dan `Promise.race` antara `page.waitForResponse()` dan `locator.waitFor()`.
- **Manajemen Antrean File Aman Paralel:**
  - `LIVE` → ditambahkan ke `live.txt` (tanpa duplikat) dan dihapus dari `emails.txt`.
  - `DIE` (tidak ditemukan / dinonaktifkan / terkena Captcha) → ditambahkan ke `die.txt` (tanpa duplikat) dan dihapus dari `emails.txt`.
  - `TIMEOUT` / `ERROR` → **tidak** ditulis ke `live.txt`/`die.txt` dan tetap dipertahankan di `emails.txt` untuk dicek ulang pada sesi berikutnya.
- **Log 1 Baris per Item:**
  ```text
  [21:26:21] [55/258] [W2] contoh@gmail.com -> ✔ LIVE (8.1s) - Kolom password tersedia
  [21:26:20] [56/258] [W1] contoh2@gmail.com -> ✖ DIE (7.3s) - Terkena verifikasi Captcha (Saya bukan robot)
  ```

---

## Persiapan & Instalasi

### 1. Install Dependencies
```bash
npm install
```

### 2. Pastikan Chromium Tersedia
- **Termux (Android):**
  ```bash
  pkg install x11-repo tur-repo
  pkg install chromium
  ```
- **Linux / Desktop:** Install `chromium` / `google-chrome`, atau tentukan path-nya di `.env`.

### 3. Konfigurasi `.env`
Salin `.env.example` menjadi `.env` lalu sesuaikan bila perlu:
```env
# Optional path to a Chromium/Chrome executable for Playwright Core
CHROMIUM_PATH=
# Port for the web runner server (AI Studio requires 3000)
PORT=3000
# Number of parallel worker contexts for bot2.mjs email checker
CHECK_CONCURRENCY=3
```

---

## Menyiapkan File Input

### `accounts.json` (untuk `bot.mjs` & `bot1.mjs`)
Format JSON array URL sumber kredensial:
```json
[
  { "url": "https://akun.impura.id/contoh1" },
  { "url": "https://akun.impura.id/contoh2" }
]
```
Atau langsung memakai objek kredensial / teks baris `email---password---totpSecret`.

### `emails.txt` (untuk `bot2.mjs`)
Isi satu alamat email per baris (baris diawali `#` diabaikan):
```text
contoh1@gmail.com
contoh2@gmail.com
contoh3@gmail.com
```

---

## Cara Menjalankan

### Via Terminal (CLI)
```bash
# Menjalankan bot.mjs (Close Payment Profile & Family)
npm run bot

# Menjalankan bot1.mjs (Auto Ganti Password & Authenticator)
npm run bot1

# Menjalankan bot2.mjs (Parallel Email Live/Die Checker)
npm run bot2
```

Atau jalankan langsung dengan Node.js dan override env:
```bash
CHECK_CONCURRENCY=5 node bot2.mjs
CHROMIUM_PATH=/usr/bin/chromium node bot.mjs
```

### Via Web Runner Dashboard (`server.mjs`)
```bash
npm run dev
# atau
npm start
```
Buka `http://localhost:3000` di browser untuk:
- Mengedit dan menyimpan `accounts.json` serta `emails.txt`.
- Menjalankan atau menghentikan `bot.mjs`, `bot1.mjs`, dan `bot2.mjs`.
- Memantau log konsol, status deteksi Chromium, serta hasil `live.txt` dan `die.txt`.

---

## Pemeriksaan Sintaks (Lint / Build)
```bash
npm run lint
npm run build
```
