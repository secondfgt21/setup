/**
 * Muse.ai / Meta Account & Waitlist Auto-Register Bot (Termux & Desktop Playwright Core)
 * Mendukung mode single maupun bulk paralel (membuka banyak sesi Playwright sekaligus).
 *
 * Jalankan: node bot3.mjs
 * Opsional langsung tentukan jumlah browser: node bot3.mjs 5
 * Opsional override path Chromium: CHROMIUM_PATH=/path/to/chromium node bot3.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import readline from 'node:readline';

// PATCH WAJIB TERMUX NATIVE:
// playwright-core melempar "Error: Unsupported platform: android" saat inisialisasi
// jika process.platform === 'android'. Patch ke 'linux' SEBELUM dynamic import().
if (process.platform === 'android') {
  Object.defineProperty(process, 'platform', {
    value: 'linux',
    configurable: true,
  });
  process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD ||= '1';
  process.env.XDG_CACHE_HOME ||= path.join(os.homedir(), '.cache');
}

const { chromium } = await import('playwright-core');
import { initVpnSession } from './vpn.mjs';
import { resolveDeviceProfile } from './device-profile.mjs';

const MUSE_URL = 'https://muse.ai/';
const HEADLESS = true;
const SEPARATE_BROWSER_PER_BOT = false; // true = launch proses Chromium terpisah per bot, false = 1 Chromium + N context terisolasi (lebih hemat RAM Termux)
const SAVE_ERROR_TO_SDCARD = true;
const BROWSER_LOCALE = 'id-ID';
const TARGET_BIRTH_YEAR = 2000;

// ============================================================================
// DATA NAMA RANDOM INDONESIA & BULAN
// ============================================================================
const NAMA_DEPAN_ID = [
  'Adi', 'Agus', 'Ahmad', 'Andi', 'Arif', 'Bagas', 'Bayu', 'Budi', 'Dani', 'Dedi',
  'Dewi', 'Dian', 'Dimas', 'Eko', 'Fajar', 'Farid', 'Fitri', 'Gilang', 'Hadi', 'Hendra',
  'Ilham', 'Indra', 'Intan', 'Joko', 'Kurnia', 'Lestari', 'Maya', 'Nanda', 'Nia', 'Putra',
  'Putri', 'Rahmat', 'Raka', 'Rani', 'Ratna', 'Rendy', 'Reza', 'Rian', 'Rina', 'Risky',
  'Rudi', 'Sari', 'Sinta', 'Surya', 'Tari', 'Taufik', 'Wahyu', 'Wulan', 'Yoga', 'Yudi',
];

const NAMA_BELAKANG_ID = [
  'Pratama', 'Saputra', 'Wijaya', 'Kusuma', 'Hidayat', 'Santoso', 'Nugroho', 'Setiawan',
  'Permana', 'Ramadhan', 'Wibowo', 'Hartono', 'Gunawan', 'Susanto', 'Kurniawan', 'Prasetyo',
  'Utomo', 'Mahendra', 'Hakim', 'Firmansyah', 'Anggraini', 'Puspita', 'Maharani', 'Rahayu',
  'Astuti', 'Wulandari', 'Safitri', 'Kartika', 'Handayani', 'Fauzi', 'Maulana', 'Iskandar',
  'Siregar', 'Nasution', 'Lubis', 'Suryadi', 'Hermawan', 'Budiman', 'Prabowo', 'Wahyudi',
];

const MONTH_META = {
  1: { id: 'Januari', en: 'January', short: ['Jan'] },
  2: { id: 'Februari', en: 'February', short: ['Feb'] },
  3: { id: 'Maret', en: 'March', short: ['Mar'] },
  4: { id: 'April', en: 'April', short: ['Apr'] },
  5: { id: 'Mei', en: 'May', short: ['Mei', 'May'] },
  6: { id: 'Juni', en: 'June', short: ['Jun'] },
  7: { id: 'Juli', en: 'July', short: ['Jul'] },
  8: { id: 'Agustus', en: 'August', short: ['Agu', 'Agt', 'Aug'] },
  9: { id: 'September', en: 'September', short: ['Sep', 'Sept'] },
  10: { id: 'Oktober', en: 'October', short: ['Okt', 'Oct'] },
  11: { id: 'November', en: 'November', short: ['Nov'] },
  12: { id: 'Desember', en: 'December', short: ['Des', 'Dec'] },
};

function generateIndonesianProfile() {
  const firstName = NAMA_DEPAN_ID[crypto.randomInt(0, NAMA_DEPAN_ID.length)];
  const lastName = NAMA_BELAKANG_ID[crypto.randomInt(0, NAMA_BELAKANG_ID.length)];
  const day = crypto.randomInt(1, 29); // 1 - 28
  const month = crypto.randomInt(1, 13); // 1 - 12
  const year = TARGET_BIRTH_YEAR;
  return { firstName, lastName, day, month, year };
}

// ============================================================================
// INTERACTIVE TERMINAL UI / LOGGER (TERMUX & DESKTOP FRIENDLY)
// ============================================================================
const USE_COLOR = !process.env.NO_COLOR;
const IS_TTY = Boolean(process.stdout.isTTY);
const C = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[90m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
  brightCyan: USE_COLOR ? '\x1b[96m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  brightGreen: USE_COLOR ? '\x1b[92m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  brightYellow: USE_COLOR ? '\x1b[93m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  brightRed: USE_COLOR ? '\x1b[91m' : '',
  magenta: USE_COLOR ? '\x1b[35m' : '',
  blue: USE_COLOR ? '\x1b[34m' : '',
  brightBlue: USE_COLOR ? '\x1b[94m' : '',
  white: USE_COLOR ? '\x1b[97m' : '',
};

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

function getBoxWidth() {
  const cols = process.stdout.columns || 54;
  return Math.max(38, Math.min(cols - 2, 68));
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*m/g, '');
}

function fitLine(str, maxLen) {
  const plain = stripAnsi(str);
  if (plain.length <= maxLen) return str;
  return `${plain.slice(0, Math.max(1, maxLen - 1))}…`;
}

function shortUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '-';
  try {
    const u = new URL(s);
    const clean = `${u.host}${u.pathname === '/' ? '' : u.pathname}`;
    return clean.length > 44 ? `${clean.slice(0, 41)}...` : clean;
  } catch {
    return s.length > 44 ? `${s.slice(0, 41)}...` : s;
  }
}

function formatDuration(ms) {
  const sec = Math.max(0, ms / 1000);
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

function buildBar(ratio, width = 14) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * width);
  return `${C.brightCyan}${'█'.repeat(filled)}${C.dim}${'░'.repeat(width - filled)}${C.reset}`;
}

function nowTime() {
  return new Date().toTimeString().slice(0, 8);
}

const ui = {
  _timer: null,
  _frame: 0,
  _spinText: '',
  _spinStart: 0,

  _clearLine() {
    if (IS_TTY) {
      process.stdout.write('\r\x1b[2K');
    }
  },

  _renderSpin() {
    if (!IS_TTY || !this._spinText) return;
    const frame = SPINNER_FRAMES[this._frame % SPINNER_FRAMES.length];
    this._frame += 1;
    const elapsed = ((Date.now() - this._spinStart) / 1000).toFixed(1);
    const maxCols = Math.max(24, (process.stdout.columns || 54) - 12);
    const label = fitLine(this._spinText, maxCols);
    process.stdout.write(`\r\x1b[2K${C.brightCyan}${frame}${C.reset} ${C.white}${label}${C.reset} ${C.dim}(${elapsed}s)${C.reset}`);
  },

  spin(text) {
    this._spinText = String(text || '');
    this._spinStart = Date.now();
    if (!IS_TTY) return;
    if (!this._timer) {
      this._timer = setInterval(() => this._renderSpin(), 90);
      if (this._timer.unref) this._timer.unref();
    }
    this._renderSpin();
  },

  stopSpin() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
    this._spinText = '';
    this._clearLine();
  },

  _print(line) {
    this._clearLine();
    process.stdout.write(`${line}\n`);
    if (IS_TTY && this._spinText) {
      this._renderSpin();
    }
  },

  box(lines, borderColor = C.cyan) {
    this.stopSpin();
    const w = getBoxWidth();
    const inner = w - 4;
    const top = `${borderColor}┌${'─'.repeat(w - 2)}┐${C.reset}`;
    const bot = `${borderColor}└${'─'.repeat(w - 2)}┘${C.reset}`;
    process.stdout.write(`\n${top}\n`);
    for (const raw of lines) {
      const plainLen = stripAnsi(raw).length;
      if (plainLen <= inner) {
        const pad = ' '.repeat(inner - plainLen);
        process.stdout.write(`${borderColor}│${C.reset} ${raw}${pad} ${borderColor}│${C.reset}\n`);
      } else {
        const clipped = fitLine(stripAnsi(raw), inner);
        const pad = ' '.repeat(Math.max(0, inner - clipped.length));
        process.stdout.write(`${borderColor}│${C.reset} ${clipped}${pad} ${borderColor}│${C.reset}\n`);
      }
    }
    process.stdout.write(`${bot}\n`);
  },

  banner() {
    this.box(
      [
        `${C.bold}${C.brightCyan}MUSE.AI BULK AUTO-REGISTER & WAITLIST BOT${C.reset}`,
        `${C.dim}Target: ${C.white}${MUSE_URL}${C.dim}  •  Mode: ${C.brightGreen}${HEADLESS ? 'Headless' : 'UI'}${C.reset}`,
      ],
      C.brightCyan
    );
  },

  step(tag, msg) {
    const t = `${C.dim}[${nowTime()}]${C.reset}`;
    const badge = `${C.bold}${C.brightCyan}[${tag}]${C.reset}`;
    this._print(`${t} ${badge} ${C.white}${msg}${C.reset}`);
    this.spin(msg);
  },

  botOk(botIdx, msg) {
    this._print(`   ${C.brightGreen}✓${C.reset} ${C.bold}[Bot #${botIdx + 1}]${C.reset} ${C.green}${msg}${C.reset}`);
  },

  botSub(botIdx, msg) {
    this._print(`   ${C.cyan}▸${C.reset} ${C.dim}[Bot #${botIdx + 1}] ${msg}${C.reset}`);
  },

  botFail(botIdx, msg) {
    this._print(`   ${C.brightRed}✖ [Bot #${botIdx + 1}] ${msg}${C.reset}`);
  },

  ok(msg) {
    this._print(`   ${C.brightGreen}✓${C.reset} ${C.green}${msg}${C.reset}`);
  },

  sub(msg) {
    this._print(`   ${C.cyan}▸${C.reset} ${C.dim}${msg}${C.reset}`);
  },

  info(msg) {
    this._print(`   ${C.brightBlue}ℹ${C.reset} ${C.cyan}${msg}${C.reset}`);
  },

  warn(msg) {
    this._print(`   ${C.brightYellow}⚠${C.reset} ${C.yellow}${msg}${C.reset}`);
  },

  fail(msg) {
    this.stopSpin();
    this._print(`   ${C.brightRed}✖ ${msg}${C.reset}`);
  },

  summary(sessions, totalMs) {
    const okCount = sessions.filter((s) => s.status === 'done').length;
    const failCount = sessions.length - okCount;
    const bar = buildBar(1, 14);
    this.box(
      [
        `${C.bold}${C.brightGreen}RINGKASAN DAFTAR MUSE.AI${C.reset}  ${bar} ${C.brightCyan}100%${C.reset}`,
        `${C.dim}Total Bot  :${C.reset} ${C.white}${sessions.length} sesi${C.reset}  ${C.dim}(${formatDuration(totalMs)})${C.reset}`,
        `${C.brightGreen}✓ Berhasil :${C.reset} ${okCount} (tersimpan di muse-berhasil.txt)`,
        `${C.brightRed}✖ Gagal    :${C.reset} ${failCount}`,
      ],
      failCount === 0 ? C.brightGreen : C.yellow
    );
  },
};

function promptInput(question) {
  ui.stopSpin();
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(String(answer || '').trim());
    });
  });
}

// ============================================================================
// CHROMIUM RESOLVER & HELPERS
// ============================================================================
function resolveChromiumExecutable() {
  const candidates = [
    process.env.CHROMIUM_PATH,
    '/data/data/com.termux/files/usr/bin/chromium-browser',
    '/data/data/com.termux/files/usr/bin/chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  try {
    const pwPath = chromium.executablePath();
    if (pwPath && fs.existsSync(pwPath)) {
      return pwPath;
    }
  } catch {
    // Ignore
  }
  throw new Error('Binary Chromium tidak ditemukan! Set CHROMIUM_PATH.');
}

function resolveDownloadDir() {
  const candidates = [
    '/storage/emulated/0/Download',
    path.join(os.homedir(), 'storage', 'downloads'),
    '/sdcard/Download',
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir)) {
        fs.accessSync(dir, fs.constants.W_OK);
        return dir;
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

async function saveDiagnosticScreenshot(page, botIndex, stepName) {
  if (!page || page.isClosed()) return;
  const random12 = String(crypto.randomInt(100000000000, 1000000000000));
  const fileName = `muse-err-bot${botIndex + 1}-${random12}.png`;
  const localShot = path.resolve(process.cwd(), fileName);

  try {
    await page.screenshot({ path: localShot, fullPage: true });
    ui.botSub(botIndex, `Screenshot error (${stepName}): ${fileName}`);

    if (SAVE_ERROR_TO_SDCARD) {
      const downloadDir = resolveDownloadDir();
      if (downloadDir) {
        const publicShot = path.join(downloadDir, fileName);
        fs.copyFileSync(localShot, publicShot);
        ui.botSub(botIndex, `Tersalin ke Download: ${publicShot}`);
      }
    }
  } catch {
    // Ignore screenshot failure
  }
}

async function findVisibleLocatorInAllFrames(page, locatorFactory) {
  const scopes = [page, ...page.frames()];
  for (const scope of scopes) {
    try {
      const list = locatorFactory(scope);
      const count = Math.min(await list.count(), 30);
      for (let i = 0; i < count; i++) {
        const loc = list.nth(i);
        if (await loc.isVisible().catch(() => false)) {
          return { scope, locator: loc };
        }
      }
    } catch {
      // Ignore frame during navigation
    }
  }
  return null;
}

async function smartClick(locator) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  try {
    await locator.click({ timeout: 5000 });
  } catch {
    try {
      await locator.click({ force: true, timeout: 5000 });
    } catch {
      await locator.evaluate((el) => el.click());
    }
  }
}

async function typeHuman(locator, text, delayMs = 42) {
  const expected = String(text ?? '');
  const page = locator.page();

  for (let attempt = 1; attempt <= 3; attempt++) {
    await locator.scrollIntoViewIfNeeded().catch(() => {});
    await locator.click({ force: true }).catch(() => {});
    await page.waitForTimeout(150).catch(() => {});

    await locator.fill(expected).catch(() => {});
    let current = await locator.inputValue().catch(() => '');
    if (current === expected) return true;

    await locator.click({ force: true }).catch(() => {});
    await locator.press('ControlOrMeta+A').catch(() => {});
    await locator.press('Backspace').catch(() => {});
    await locator.pressSequentially(expected, { delay: delayMs }).catch(() => {});
    current = await locator.inputValue().catch(() => '');
    if (current === expected) return true;

    await locator
      .evaluate((el, val) => {
        el.focus();
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(el, val);
        else el.value = val;
        const tracker = el._valueTracker;
        if (tracker) tracker.setValue('');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, expected)
      .catch(() => {});
    current = await locator.inputValue().catch(() => '');
    if (current === expected) return true;

    await page.waitForTimeout(450).catch(() => {});
  }
  return false;
}

function saveSuccessRecord(email, profile) {
  const dd = String(profile.day).padStart(2, '0');
  const mm = String(profile.month).padStart(2, '0');
  const namePart = profile.nameFilled === false ? '' : ` | ${profile.firstName} ${profile.lastName}`;
  const line = `${email}${namePart} | ${dd}-${mm}-${profile.year}\n`;
  const outPath = path.resolve(process.cwd(), 'muse-berhasil.txt');
  fs.appendFileSync(outPath, line, 'utf-8');
}

// ============================================================================
// STEP 1: BUKA MUSE.AI & TUNGGU KOLOM INPUT EMAIL
// ============================================================================
const EMAIL_INPUT_SELECTOR =
  'input[type="email"]:not([type="hidden"]):not([disabled]), input[name="email"]:not([type="hidden"]):not([disabled]), input[name="identifier"]:not([type="hidden"]):not([disabled]), input[autocomplete="email"]:not([type="hidden"]):not([disabled]), input[autocomplete="username"]:not([type="hidden"]):not([disabled]), input[placeholder*="email" i]:not([type="hidden"]):not([disabled]), input[placeholder*="surel" i]:not([type="hidden"]):not([disabled]), input[placeholder*="ponsel" i]:not([type="hidden"]):not([disabled]), input[aria-label*="email" i]:not([type="hidden"]):not([disabled]), input[aria-label*="ponsel" i]:not([type="hidden"]):not([disabled])';

async function openMuseUntilEmailInput(session) {
  const { page, index } = session;
  ui.botSub(index, `Membuka ${MUSE_URL}...`);
  await page.goto(MUSE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForLoadState('load', { timeout: 12000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(1000);

  let clickedEntryBtn = false;
  for (let attempt = 0; attempt < 25; attempt++) {
    const emailInput = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator(EMAIL_INPUT_SELECTOR)
    );
    if (emailInput) {
      ui.botOk(index, `Kolom input email siap (${shortUrl(page.url())})`);
      return emailInput;
    }

    // Jika ada banner cookie, terima dulu jika menghalangi
    const cookieBtn = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator('button, [role="button"]').filter({
        hasText: /^\s*(allow all cookies|izinkan semua cookie|accept all|terima semua)\s*$/i,
      })
    );
    if (cookieBtn) {
      await smartClick(cookieBtn.locator).catch(() => {});
      await page.waitForTimeout(1200);
      continue;
    }

    // Jika Muse menampilkan tombol landing page sebelum input email muncul
    if (!clickedEntryBtn && attempt >= 1) {
      const entryBtn = await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, a, [role="button"], [role="link"]').filter({
          hasText: /continue with email|lanjutkan dengan email|sign up|daftar|get started|mulai|log in|masuk|sign in/i,
        })
      );
      if (entryBtn) {
        clickedEntryBtn = true;
        const txt = (await entryBtn.locator.innerText().catch(() => 'Masuk/Daftar')).trim();
        ui.botSub(index, `Klik tombol awal "${txt}"...`);
        await smartClick(entryBtn.locator).catch(() => {});
        await page.waitForTimeout(2500);
        continue;
      }
    }

    await page.waitForTimeout(1200);
  }

  throw new Error('Timeout menunggu kolom input email di muse.ai');
}

// ============================================================================
// STEP 3: INPUT EMAIL & KLIK LANJUT -> TUNGGU POPUP OTP (STEP 4)
// ============================================================================
async function submitEmailAndWaitOtpPopup(session) {
  const { page, index, email } = session;

  const submitOnce = async () => {
    const emailFound = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator(EMAIL_INPUT_SELECTOR)
    );
    if (!emailFound) {
      throw new Error('Kolom input email tidak ditemukan lagi.');
    }

    const typedOk = await typeHuman(emailFound.locator, email, 35);
    if (!typedOk) {
      throw new Error('Gagal mengetik email ke kolom input (input tetap kosong).');
    }
    await page.waitForTimeout(350);

    const latestVal = await emailFound.locator.inputValue().catch(() => '');
    if (latestVal !== email) {
      await typeHuman(emailFound.locator, email, 35);
      await page.waitForTimeout(250);
    }

    const nextBtn =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, [role="button"], input[type="submit"]').filter({
          hasText: /^\s*(lanjut|lanjutkan|berikutnya|next|continue|kirim|submit)\s*$/i,
        })
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button[type="submit"], [role="button"]').filter({
          hasText: /lanjut|berikutnya|next|continue/i,
        })
      ));

    if (nextBtn) {
      await smartClick(nextBtn.locator);
    } else {
      await emailFound.locator.press('Enter');
    }
  };

  ui.botSub(index, `Mengisi email: ${email}`);
  await submitOnce();

  // Tunggu pop-up OTP ("Masukkan kode Anda untuk mendaftar") muncul
  const otpPromptRegex =
    /masukkan kode anda untuk mendaftar|enter your code to sign up|masukkan kode 6 digit|6-digit code|kirim ulang kode|resend code|periksa email|check your email/i;
  const otpInputSelector =
    'input[autocomplete="one-time-code"], input[inputmode="numeric"], input[maxlength="6"], input[maxlength="1"], input[placeholder*="kode" i], input[placeholder*="code" i], input[aria-label*="kode" i], input[aria-label*="code" i], input[type="tel"], input[type="number"]';

  for (let w = 0; w < 25; w++) {
    const hasPromptText = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(otpPromptRegex)
    );
    const hasOtpInput = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator(otpInputSelector)
    );
    if (hasPromptText || hasOtpInput) {
      ui.botOk(index, `Pop-up OTP muncul untuk ${email}`);
      return;
    }

    const emailErr = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(/email tidak valid|invalid email|format email|terlalu sering|too many requests|coba lagi nanti/i)
    );
    if (emailErr) {
      const errText = (await emailErr.locator.innerText().catch(() => 'Email ditolak')).trim();
      throw new Error(`Email ditolak: ${errText}`);
    }

    if (w === 4 || w === 10) {
      const stillOnEmail = await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator(EMAIL_INPUT_SELECTOR)
      );
      const hasSpinner = await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('[role="progressbar"]')
      );
      if (stillOnEmail && !hasSpinner) {
        ui.botSub(index, 'Form email belum berpindah, mengisi & klik Lanjut ulang...');
        await submitOnce().catch(() => {});
      }
    }

    await page.waitForTimeout(1000);
  }

  throw new Error('Timeout menunggu pop-up kode verifikasi OTP.');
}

// ============================================================================
// STEP 5: MASUKKAN KODE OTP & KLIK KONFIRMASI
// ============================================================================
async function submitOtpAndWaitProfileForm(session) {
  const { page, index, otp } = session;

  // Cek apakah menggunakan 6 kotak terpisah (maxlength=1) atau 1 kotak input OTP
  let filled = false;
  const scopes = [page, ...page.frames()];
  for (const scope of scopes) {
    const singleDigitBoxes = scope.locator('input[maxlength="1"]');
    const boxCount = await singleDigitBoxes.count().catch(() => 0);
    if (boxCount >= 6) {
      let visibleBoxes = 0;
      for (let i = 0; i < 6; i++) {
        if (await singleDigitBoxes.nth(i).isVisible().catch(() => false)) {
          visibleBoxes += 1;
        }
      }
      if (visibleBoxes >= 6) {
        ui.botSub(index, `Mengisi 6 kotak OTP (${otp})...`);
        for (let i = 0; i < 6; i++) {
          await singleDigitBoxes.nth(i).fill(otp[i]).catch(async () => {
            await singleDigitBoxes.nth(i).type(otp[i]);
          });
        }
        filled = true;
        break;
      }
    }
  }

  if (!filled) {
    const otpInputSelector =
      'input[autocomplete="one-time-code"], input[inputmode="numeric"], input[maxlength="6"], input[placeholder*="kode" i], input[placeholder*="code" i], input[aria-label*="kode" i], input[aria-label*="code" i], input[type="tel"], input[type="number"], input[type="text"]';
    const otpLoc = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator(otpInputSelector)
    );
    if (!otpLoc) {
      throw new Error('Kolom input OTP tidak ditemukan.');
    }
    ui.botSub(index, `Mengisi OTP: ${otp}`);
    await typeHuman(otpLoc.locator, otp, 55);
    filled = true;
  }

  await page.waitForTimeout(800);

  const profileFormRegex =
    /selesaikan pembuatan akun anda|finish creating your account|nama depan|first name|ulang tahun|birthday/i;
  const waitlistDirectRegex =
    /gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i;
  const submittingRegex =
    /mengonfirmasi|confirming|memverifikasi|verifying|memproses|processing/i;
  const otpErrRegex =
    /kode salah|wrong code|kode tidak valid|invalid code|kadaluarsa|expired|terlalu banyak percobaan|too many attempts/i;

  let clickedOrSubmitting = false;

  // Tunggu hingga 10 detik: cek apakah halaman auto-submit ("Mengonfirmasi..."),
  // sudah langsung pindah ke Step 6, atau tombol "Konfirmasi" aktif siap diklik.
  for (let check = 0; check < 20; check++) {
    const hasProfileNow = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(profileFormRegex)
    );
    if (hasProfileNow) {
      ui.botOk(index, 'Form pembuatan akun (Step 6) terbuka');
      return;
    }

    const hasWaitlistNow = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(waitlistDirectRegex)
    );
    if (hasWaitlistNow) {
      ui.botOk(index, 'Langsung masuk ke halaman Daftar Tunggu');
      return;
    }

    const otpErr = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(otpErrRegex)
    );
    if (otpErr) {
      const errMsg = (await otpErr.locator.innerText().catch(() => 'OTP salah')).trim();
      throw new Error(`Verifikasi OTP gagal: ${errMsg}`);
    }

    const isAutoSubmitting = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator('button, [role="button"], [role="progressbar"]').filter({
        hasText: submittingRegex,
      })
    );
    const hasSpinner = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator('[role="progressbar"]')
    );

    if (isAutoSubmitting || hasSpinner) {
      ui.botSub(index, 'OTP sedang diproses ("Mengonfirmasi..."), menunggu halaman berikutnya...');
      clickedOrSubmitting = true;
      break;
    }

    const confirmBtn =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, [role="button"], input[type="submit"]').filter({
          hasText: /^\s*(konfirmasi|confirm|verifikasi|verify|lanjut|continue)\s*$/i,
        })
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, [role="button"]').filter({
          hasText: /konfirmasi|confirm/i,
        })
      ));

    if (confirmBtn) {
      const isDisabled = await confirmBtn.locator
        .evaluate((el) => {
          return (
            el.hasAttribute('disabled') ||
            el.getAttribute('aria-disabled') === 'true'
          );
        })
        .catch(() => false);

      if (!isDisabled) {
        await smartClick(confirmBtn.locator);
        ui.botSub(index, 'Klik "Konfirmasi" OTP, menunggu form profil...');
        clickedOrSubmitting = true;
        break;
      }
    }

    await page.waitForTimeout(500);
  }

  if (!clickedOrSubmitting) {
    ui.botSub(index, 'Menunggu respons verifikasi OTP dari server...');
  }

  // Tunggu halaman Step 6 ("Selesaikan pembuatan akun Anda") hingga 45 detik (aman untuk VPN)
  for (let w = 0; w < 45; w++) {
    const hasProfileForm = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(profileFormRegex)
    );
    if (hasProfileForm) {
      ui.botOk(index, 'Form pembuatan akun (Step 6) terbuka');
      return;
    }

    const hasWaitlistNow = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(waitlistDirectRegex)
    );
    if (hasWaitlistNow) {
      ui.botOk(index, 'Langsung masuk ke halaman Daftar Tunggu');
      return;
    }

    const otpErr = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(otpErrRegex)
    );
    if (otpErr) {
      const errMsg = (await otpErr.locator.innerText().catch(() => 'OTP salah')).trim();
      throw new Error(`Verifikasi OTP gagal: ${errMsg}`);
    }

    await page.waitForTimeout(1000);
  }

  throw new Error('Timeout menunggu halaman "Selesaikan pembuatan akun Anda".');
}

// ============================================================================
// STEP 6 HELPER: ATUR DROPDOWN TOGGLE ULANG TAHUN (HARI, BULAN, TAHUN)
// ============================================================================
async function selectBirthdayField(page, fieldKind, targetValue) {
  const scopes = [page, ...page.frames()];
  const meta = fieldKind === 'month' ? MONTH_META[targetValue] : null;

  const optionPatterns =
    fieldKind === 'month'
      ? [
          `^0?${targetValue}$`,
          `^${meta.id}$`,
          `^${meta.en}$`,
          ...meta.short.map((s) => `^${s}$`),
        ]
      : fieldKind === 'day'
        ? [`^0?${targetValue}$`]
        : [`^${targetValue}$`];

  const optionMatchRegex = new RegExp(optionPatterns.join('|'), 'i');

  // 1. Cek jika menggunakan <select> native
  for (const scope of scopes) {
    const selects = scope.locator('select');
    const selCount = await selects.count().catch(() => 0);
    for (let i = 0; i < selCount; i++) {
      const sel = selects.nth(i);
      if (!(await sel.isVisible().catch(() => false))) continue;

      const matchedVal = await sel
        .evaluate(
          (el, { kind, val, patternList }) => {
            const opts = Array.from(el.options || []);
            const has2000 = opts.some((o) => /^2000$/.test((o.textContent || '').trim()));
            const has28 = opts.some((o) => /^28$/.test((o.textContent || '').trim()));
            const hasMonth = opts.some((o) =>
              /^(desember|december|januari|january|12)$/i.test((o.textContent || '').trim())
            );

            if (kind === 'year' && !has2000) return null;
            if (kind === 'day' && (!has28 || has2000)) return null;
            if (kind === 'month' && (!hasMonth || has28 || has2000)) return null;

            const regexes = patternList.map((p) => new RegExp(p, 'i'));
            const found = opts.find((o) => {
              const txt = (o.textContent || '').trim();
              const ov = String(o.value || '').trim();
              return regexes.some((re) => re.test(txt) || re.test(ov));
            });
            return found ? found.value : null;
          },
          { kind: fieldKind, val: targetValue, patternList: optionPatterns }
        )
        .catch(() => null);

      if (matchedVal !== null) {
        await sel.selectOption(matchedVal);
        return true;
      }
    }
  }

  // 2. Custom dropdown toggle (Meta Comet / ARIA combobox / button)
  const attrName = `data-muse-bday-${fieldKind}`;
  let taggedScope = null;

  for (const scope of scopes) {
    const foundTag = await scope
      .evaluate(
        ({ kind, attr }) => {
          document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));

          const candidates = Array.from(
            document.querySelectorAll(
              '[role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="menu"], [aria-haspopup="true"], button, [role="button"]'
            )
          ).filter((el) => {
            const r = el.getBoundingClientRect();
            if (r.width < 30 || r.height < 20) return false;
            const st = window.getComputedStyle(el);
            return st.display !== 'none' && st.visibility !== 'hidden';
          });

          const labelRegex =
            kind === 'day'
              ? /\bhari\b|\bday\b|\btanggal\b/i
              : kind === 'month'
                ? /\bbulan\b|\bmonth\b/i
                : /\btahun\b|\byear\b/i;

          const monthNamesRegex =
            /^(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|january|february|march|may|june|july|august|october|december|bulan|month)$/i;

          const valueRegex =
            kind === 'day'
              ? /^(?:[1-9]|[12]\d|3[01]|hari|day)$/i
              : kind === 'month'
                ? monthNamesRegex
                : /^(?:19\d\d|20\d\d|tahun|year)$/i;

          // Prioritas 1: Cek aria-label langsung atau container berlabel Hari/Bulan/Tahun
          for (const el of candidates) {
            const aria = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`.trim();
            if (labelRegex.test(aria)) {
              el.setAttribute(attr, '1');
              return true;
            }
          }

          // Prioritas 2: Cek wrapper terdekat yang memiliki label "Hari" / "Bulan" / "Tahun"
          for (const el of candidates) {
            let parent = el.parentElement;
            for (let depth = 0; depth < 3 && parent; depth++) {
              const pText = (parent.innerText || '').trim();
              const lines = pText.split(/\n+/).map((l) => l.trim()).filter(Boolean);
              if (lines.length <= 3 && lines.some((l) => labelRegex.test(l))) {
                el.setAttribute(attr, '1');
                return true;
              }
              parent = parent.parentElement;
            }
          }

          // Prioritas 3: Cek isi teks toggle saat ini (misal "4", "Desember", "2026")
          for (const el of candidates) {
            const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (valueRegex.test(txt)) {
              el.setAttribute(attr, '1');
              return true;
            }
          }

          return false;
        },
        { kind: fieldKind, attr: attrName }
      )
      .catch(() => false);

    if (foundTag) {
      taggedScope = scope;
      break;
    }
  }

  if (!taggedScope) {
    throw new Error(`Toggle dropdown "${fieldKind}" tidak ditemukan.`);
  }

  const trigger = taggedScope.locator(`[${attrName}="1"]`).first();
  await smartClick(trigger);
  await page.waitForTimeout(700);

  const optionSelector =
    '[role="option"], [role="menuitem"], [role="menuitemradio"], [role="listbox"] li, [role="listbox"] div[tabindex], [role="menu"] div[tabindex], li, button';

  // Cari opsi di seluruh frame; jika belum terlihat (mis. tahun 2000 di bawah), scroll listbox
  for (let scrollStep = 0; scrollStep < 12; scrollStep++) {
    const matchedOpt = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator(optionSelector).filter({ hasText: optionMatchRegex })
    );

    if (matchedOpt) {
      // Pastikan teks benar-benar cocok exact (menghindari "1" cocok dengan "11" atau "12")
      const exactMatch = await (async () => {
        const scopesNow = [page, ...page.frames()];
        for (const s of scopesNow) {
          const list = s.locator(optionSelector);
          const cnt = Math.min(await list.count().catch(() => 0), 120);
          for (let idx = 0; idx < cnt; idx++) {
            const item = list.nth(idx);
            if (!(await item.isVisible().catch(() => false))) continue;
            const txt = (await item.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
            if (optionMatchRegex.test(txt)) {
              return item;
            }
          }
        }
        return null;
      })();

      if (exactMatch) {
        await smartClick(exactMatch);
        await page.waitForTimeout(450);
        return true;
      }
    }

    // Scroll container listbox jika opsi belum terlihat (misalnya Tahun 2000)
    await page
      .evaluate(() => {
        const containers = document.querySelectorAll(
          '[role="listbox"], [role="menu"], [role="dialog"] [style*="overflow"]'
        );
        for (const c of containers) {
          c.scrollTop += 260;
        }
      })
      .catch(() => {});
    await page.waitForTimeout(300);
  }

  throw new Error(`Opsi "${targetValue}" pada dropdown ${fieldKind} tidak ditemukan.`);
}

// ============================================================================
// STEP 6, 7, 8: ISI PROFIL + KLIK KONFIRMASI + GABUNG DAFTAR TUNGGU + VERIFIKASI
// ============================================================================
async function completeProfileAndWaitlist(session) {
  const { page, index, email } = session;
  const profile = generateIndonesianProfile();
  session.profile = profile;

  const waitlistJoinBtnRegex = /gabung ke daftar tunggu|join the waitlist|join waitlist/i;
  const alreadyOnWaitlistRegex = /anda dalam daftar tunggu|you['’]?re on the waitlist|you are on the waitlist/i;

  const alreadyAtWaitlistScreen =
    (await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(alreadyOnWaitlistRegex)
    )) ||
    (await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator('button, a, [role="button"], [role="link"]').filter({
        hasText: waitlistJoinBtnRegex,
      })
    ));

  if (!alreadyAtWaitlistScreen) {
    // 1. Cek kolom Nama depan & Nama belakang (opsional — lewati jika form hanya meminta tanggal lahir)
    const nonDateNameInputSelector =
      'input[type="text"]:not([role="combobox"]):not([aria-haspopup]):not([readonly]):not([aria-label*="hari" i]):not([aria-label*="day" i]):not([aria-label*="bulan" i]):not([aria-label*="month" i]):not([aria-label*="tahun" i]):not([aria-label*="year" i]):not([aria-label*="tanggal" i]):not([aria-label*="date" i]), input:not([type]):not([role="combobox"]):not([aria-haspopup]):not([readonly]):not([aria-label*="hari" i]):not([aria-label*="day" i]):not([aria-label*="bulan" i]):not([aria-label*="month" i]):not([aria-label*="tahun" i]):not([aria-label*="year" i]):not([aria-label*="tanggal" i]):not([aria-label*="date" i])';

    const firstNameInput =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator(
          'input[aria-label*="nama depan" i], input[aria-label*="first name" i], input[placeholder*="nama depan" i], input[placeholder*="first name" i], input[name*="first" i]'
        )
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator(nonDateNameInputSelector).nth(0)
      ));

    const lastNameInput =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator(
          'input[aria-label*="nama belakang" i], input[aria-label*="last name" i], input[placeholder*="nama belakang" i], input[placeholder*="last name" i], input[name*="last" i]'
        )
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator(nonDateNameInputSelector).nth(1)
      ));

    if (firstNameInput && lastNameInput) {
      profile.nameFilled = true;
      ui.botSub(
        index,
        `Mengisi profil: ${profile.firstName} ${profile.lastName} | Tgl: ${profile.day}-${profile.month}-${profile.year}`
      );
      await typeHuman(firstNameInput.locator, profile.firstName, 45);
      await page.waitForTimeout(300);

      await typeHuman(lastNameInput.locator, profile.lastName, 45);
      await page.waitForTimeout(350);
    } else if (firstNameInput) {
      profile.nameFilled = true;
      ui.botSub(
        index,
        `Mengisi nama: ${profile.firstName} ${profile.lastName} | Tgl: ${profile.day}-${profile.month}-${profile.year}`
      );
      await typeHuman(firstNameInput.locator, `${profile.firstName} ${profile.lastName}`, 45);
      await page.waitForTimeout(350);
    } else {
      profile.nameFilled = false;
      ui.botSub(
        index,
        `Kolom nama tidak ada — langsung mengisi tanggal lahir: ${profile.day}-${profile.month}-${profile.year}`
      );
    }

    // 2. Atur Ulang tahun: Hari (1-28), Bulan (1-12), Tahun (2000)
    await selectBirthdayField(page, 'day', profile.day);
    await selectBirthdayField(page, 'month', profile.month);
    await selectBirthdayField(page, 'year', profile.year);
    await page.waitForTimeout(400);
    ui.botOk(
      index,
      profile.nameFilled
        ? `Data profil & ulang tahun (${profile.day}/${profile.month}/${profile.year}) terisi`
        : `Tanggal lahir (${profile.day}/${profile.month}/${profile.year}) terisi`
    );

    // 3. Klik Konfirmasi
    const confirmBtn =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, [role="button"], input[type="submit"]').filter({
          hasText: /^\s*(konfirmasi|confirm|simpan|save|daftar|sign up|lanjut|lanjutkan|berikutnya|next|kirim|submit|selesai|done|continue)\s*$/i,
        })
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, [role="button"]').filter({ hasText: /konfirmasi|confirm|lanjut|continue/i })
      ));

    if (!confirmBtn) {
      throw new Error('Tombol "Konfirmasi" pembuatan akun tidak ditemukan.');
    }

    await smartClick(confirmBtn.locator);
    ui.botSub(index, 'Klik "Konfirmasi", menunggu halaman Daftar Tunggu...');
  }

  // STEP 7: Tunggu halaman "Gabung ke daftar tunggu untuk Muse"
  let joinWaitlistBtn = null;
  let alreadyJoined = false;

  for (let w = 0; w < 45; w++) {
    const doneNow = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(alreadyOnWaitlistRegex)
    );
    if (doneNow) {
      alreadyJoined = true;
      break;
    }

    joinWaitlistBtn = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator('button, a, [role="button"], [role="link"]').filter({
        hasText: waitlistJoinBtnRegex,
      })
    );
    if (joinWaitlistBtn) break;

    await page.waitForTimeout(1000);
  }

  if (!alreadyJoined) {
    if (!joinWaitlistBtn) {
      throw new Error('Tombol "Gabung ke daftar tunggu" tidak muncul setelah konfirmasi akun.');
    }

    ui.botSub(index, 'Klik "Gabung ke daftar tunggu"...');
    await smartClick(joinWaitlistBtn.locator);

    // STEP 8: Tunggu halaman berubah menjadi "Anda dalam daftar tunggu"
    let confirmedWaitlist = false;
    for (let w = 0; w < 35; w++) {
      const hasSuccessText = await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.getByText(alreadyOnWaitlistRegex)
      );
      if (hasSuccessText) {
        confirmedWaitlist = true;
        break;
      }
      await page.waitForTimeout(1000);
    }

    if (!confirmedWaitlist) {
      throw new Error('Halaman belum berubah menjadi "Anda dalam daftar tunggu".');
    }
  }

  saveSuccessRecord(email, profile);
  session.status = 'done';
  ui.botOk(index, `BERHASIL! ${email} -> Anda dalam daftar tunggu`);
}

// ============================================================================
// MAIN ORCHESTRATOR (SINGLE & BULK PARALLEL PLAYWRIGHT)
// ============================================================================
async function main() {
  ui.banner();

  const argRaw = process.argv.slice(2).join(' ').trim();
  const initialInput =
    argRaw ||
    (await promptInput(
      `\n${C.brightCyan}👉 Jumlah bot Playwright paralel (contoh: 5) atau langsung email dipisah koma (Enter = 1): ${C.reset}`
    ));

  let botCount = 1;
  let prefilledEmails = [];

  if (initialInput) {
    if (/^\d+$/.test(initialInput)) {
      botCount = Math.max(1, Math.min(20, Number(initialInput)));
    } else if (initialInput.includes('@')) {
      prefilledEmails = initialInput
        .split(',')
        .map((e) => e.trim())
        .filter(Boolean);
      botCount = prefilledEmails.length;
    } else {
      throw new Error(`Input awal tidak valid: "${initialInput}". Masukkan angka (mis. 5) atau daftar email.`);
    }
  }

  const startedAt = Date.now();
  const executablePath = resolveChromiumExecutable();
  const device = resolveDeviceProfile(executablePath, {
    layout: process.env.DEVICE_LAYOUT || 'mobile',
    locale: BROWSER_LOCALE,
    log: ui,
  });

  const vpn = await initVpnSession(ui);

  ui.step('INIT', `Menyiapkan ${botCount} sesi Playwright secara paralel...`);

  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-zygote',
    '--disable-blink-features=AutomationControlled',
    '--disable-popup-blocking',
    `--lang=${device.locale}`,
    `--window-size=${device.viewport.width},${device.viewport.height}`,
  ];

  let sharedBrowser = null;
  const sessions = [];

  const createSession = async (idx) => {
    let ownBrowser = null;
    if (SEPARATE_BROWSER_PER_BOT) {
      ownBrowser = await chromium.launch(
        vpn.getLaunchOptions({ executablePath, headless: HEADLESS, args: launchArgs })
      );
    }
    const targetBrowser = ownBrowser || sharedBrowser;
    const context = await targetBrowser.newContext(device.getContextOptions());
    await device.applyStealth(context);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    return {
      index: idx,
      ownBrowser,
      context,
      page,
      email: prefilledEmails[idx] || '',
      otp: '',
      profile: null,
      status: 'active',
      error: '',
    };
  };

  if (!SEPARATE_BROWSER_PER_BOT) {
    sharedBrowser = await chromium.launch(
      vpn.getLaunchOptions({ executablePath, headless: HEADLESS, args: launchArgs })
    );
  }

  const cleanup = async () => {
    ui.stopSpin();
    for (const s of sessions) {
      await s.context?.close().catch(() => {});
      await s.ownBrowser?.close().catch(() => {});
    }
    await sharedBrowser?.close().catch(() => {});
    await vpn.close();
  };

  process.on('SIGINT', async () => {
    ui.warn('\nDihentikan oleh pengguna (SIGINT). Menutup semua browser...');
    await cleanup();
    process.exit(130);
  });

  try {
    const created = await Promise.all(
      Array.from({ length: botCount }, (_, idx) => createSession(idx))
    );
    sessions.push(...created);

    if (sessions.length > 0) {
      await vpn.verifyBrowserIp(sessions[0].context);
    }

    // ------------------------------------------------------------------------
    // STEP 1: Semua Playwright buka muse.ai sampai kolom input email siap
    // ------------------------------------------------------------------------
    ui.step('01', `Membuka ${MUSE_URL} di ${botCount} Playwright & verifikasi kolom email...`);
    await Promise.all(
      sessions.map(async (s) => {
        try {
          await openMuseUntilEmailInput(s);
        } catch (err) {
          s.status = 'failed';
          s.error = err.message;
          ui.botFail(s.index, err.message);
          await saveDiagnosticScreenshot(s.page, s.index, 'step1');
        }
      })
    );

    let activeSessions = sessions.filter((s) => s.status === 'active');
    if (activeSessions.length === 0) {
      throw new Error('Semua sesi gagal memuat kolom input email di muse.ai.');
    }

    // ------------------------------------------------------------------------
    // STEP 2: Minta user menginput email (format: akun1@gmail.com,akun2@gmail.com,...)
    // ------------------------------------------------------------------------
    if (prefilledEmails.length !== activeSessions.length) {
      ui.step('02', `Menunggu input ${activeSessions.length} email dari pengguna...`);
      while (true) {
        const hint =
          activeSessions.length === 1
            ? 'contoh: akun1@gmail.com'
            : `format: ${activeSessions.map((_, i) => `akun${i + 1}@gmail.com`).join(',')}`;
        const rawEmails = await promptInput(
          `\n${C.brightCyan}👉 Masukkan ${activeSessions.length} email (${hint}): ${C.reset}`
        );
        const list = rawEmails
          .split(',')
          .map((e) => e.trim())
          .filter(Boolean);

        if (list.length !== activeSessions.length) {
          ui.warn(
            `Jumlah email (${list.length}) harus sama dengan jumlah bot aktif (${activeSessions.length}). Coba lagi.`
          );
          continue;
        }
        if (list.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) {
          ui.warn('Ada format email yang tidak valid. Pastikan dipisah koma tanpa karakter aneh.');
          continue;
        }
        activeSessions.forEach((s, i) => {
          s.email = list[i];
        });
        break;
      }
    }

    // ------------------------------------------------------------------------
    // STEP 3 & 4: Isi semua email & klik Lanjut sampai popup OTP muncul
    // ------------------------------------------------------------------------
    ui.step('03', `Mengirim ${activeSessions.length} email & menunggu pop-up OTP...`);
    await Promise.all(
      activeSessions.map(async (s) => {
        try {
          await submitEmailAndWaitOtpPopup(s);
        } catch (err) {
          s.status = 'failed';
          s.error = err.message;
          ui.botFail(s.index, err.message);
          await saveDiagnosticScreenshot(s.page, s.index, 'step3-4');
        }
      })
    );

    activeSessions = sessions.filter((s) => s.status === 'active');
    if (activeSessions.length === 0) {
      throw new Error('Semua sesi gagal menuju tahap pop-up OTP.');
    }

    // ------------------------------------------------------------------------
    // STEP 4B: Minta user input OTP untuk masing-masing email
    // ------------------------------------------------------------------------
    ui.step('04', `Menunggu input kode OTP 6-digit untuk ${activeSessions.length} email...`);
    const otpFormatLabel = activeSessions.map((s) => `otp ${s.email}`).join(',');
    while (true) {
      const rawOtps = await promptInput(
        `\n${C.brightCyan}👉 Masukkan OTP (${otpFormatLabel}): ${C.reset}`
      );
      const otpList = rawOtps
        .split(',')
        .map((c) => c.replace(/\s+/g, '').trim())
        .filter(Boolean);

      if (otpList.length !== activeSessions.length) {
        ui.warn(
          `Jumlah OTP (${otpList.length}) harus sama dengan jumlah bot aktif (${activeSessions.length}). Coba lagi.`
        );
        continue;
      }
      if (otpList.some((c) => !/^\d{6}$/.test(c))) {
        ui.warn('Semua kode OTP harus tepat 6 digit angka (contoh: 746362,827272). Coba lagi.');
        continue;
      }
      activeSessions.forEach((s, i) => {
        s.otp = otpList[i];
      });
      break;
    }

    // ------------------------------------------------------------------------
    // STEP 5: Masukkan OTP & klik Konfirmasi di semua bot paralel
    // ------------------------------------------------------------------------
    ui.step('05', `Memverifikasi OTP & membuka form pembuatan akun...`);
    await Promise.all(
      activeSessions.map(async (s) => {
        try {
          await submitOtpAndWaitProfileForm(s);
        } catch (err) {
          s.status = 'failed';
          s.error = err.message;
          ui.botFail(s.index, err.message);
          await saveDiagnosticScreenshot(s.page, s.index, 'step5');
        }
      })
    );

    activeSessions = sessions.filter((s) => s.status === 'active');
    if (activeSessions.length === 0) {
      throw new Error('Semua sesi gagal pada tahap verifikasi OTP.');
    }

    // ------------------------------------------------------------------------
    // STEP 6, 7, 8: Isi Nama + Tgl Lahir, Konfirmasi, Gabung Daftar Tunggu
    // ------------------------------------------------------------------------
    ui.step('06-08', `Mengisi profil, konfirmasi & gabung daftar tunggu untuk ${activeSessions.length} akun...`);
    await Promise.all(
      activeSessions.map(async (s) => {
        try {
          await completeProfileAndWaitlist(s);
        } catch (err) {
          s.status = 'failed';
          s.error = err.message;
          ui.botFail(s.index, err.message);
          await saveDiagnosticScreenshot(s.page, s.index, 'step6-8');
        }
      })
    );

    ui.summary(sessions, Date.now() - startedAt);
  } finally {
    await cleanup();
  }
}

main().catch((err) => {
  ui.stopSpin();
  ui.fail(`Fatal error: ${err.message || err}`);
  process.exit(1);
});
