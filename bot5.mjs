/**
 * Muse.ai Bulk Session Cookie Exporter Bot (Termux & Desktop Playwright Core)
 * Mendukung 1 akun maupun bulk banyak akun sekaligus secara bersamaan (paralel).
 * Login ke https://muse.ai/ via Email + OTP, verifikasi cookie sesi
 * (hatch_sess / __Host-hatch_one_tap), lalu ekspor storageState Playwright
 * ke file session_<email>.json per akun.
 *
 * Jalankan: node bot5.mjs
 * Opsional langsung bulk via argumen: node bot5.mjs a@mail.com,b@mail.com
 * Opsional pakai file daftar email: node bot5.mjs emails.txt
 * Opsional override path Chromium: CHROMIUM_PATH=/path/to/chromium node bot5.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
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
const HEADLESS = process.env.HEADLESS === 'false' ? false : true;
const SEPARATE_BROWSER_PER_BOT = process.env.SEPARATE_BROWSER_PER_BOT === 'true';
const BROWSER_LOCALE = 'id-ID';
const SAVE_ERROR_TO_SDCARD = true;

// ============================================================================
// TERMINAL UI / LOGGER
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
  white: USE_COLOR ? '\x1b[97m' : '',
};

function getBoxWidth() {
  const cols = process.stdout.columns || 48;
  return Math.max(32, Math.min(cols - 2, 60));
}

function nowTime() {
  return new Date().toTimeString().slice(0, 8);
}

function formatDuration(ms) {
  const sec = Math.max(0, ms / 1000);
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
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

function clipAnsiLine(ansiStr, maxCols) {
  if (!IS_TTY || !maxCols || maxCols < 20) return ansiStr;
  let visible = 0;
  let out = '';
  let i = 0;
  let truncated = false;
  while (i < ansiStr.length) {
    if (ansiStr[i] === '\x1b' && ansiStr[i + 1] === '[') {
      const mIdx = ansiStr.indexOf('m', i);
      if (mIdx !== -1) {
        out += ansiStr.slice(i, mIdx + 1);
        i = mIdx + 1;
        continue;
      }
    }
    if (visible >= maxCols - 1) {
      truncated = true;
      break;
    }
    out += ansiStr[i];
    visible += 1;
    i += 1;
  }
  if (truncated) {
    return `${out}…${C.reset}`;
  }
  return out;
}

const ui = {
  _board: null,
  spin() {},
  stopSpin() {},

  _print(line) {
    process.stdout.write(`${line}\n`);
  },

  startLiveBoard(sessionList, initialMsg = 'Menunggu...') {
    this.finishLiveBoard();
    const rows = sessionList.map((s) => ({
      index: s.index,
      email: s.email,
      text: `${C.dim}${initialMsg}${C.reset}`,
    }));
    const indexMap = new Map(rows.map((r, pos) => [r.index, pos]));
    this._board = {
      rows,
      indexMap,
      renderedOnce: false,
      lastRenderedLines: rows.length,
    };

    if (IS_TTY) {
      process.stdout.write('\x1b[?25l');
      this._renderLiveBoard();
    }
  },

  _renderLiveBoard() {
    const board = this._board;
    if (!board || !IS_TTY) return;

    const cols = Math.max(32, (process.stdout.columns || 80) - 1);
    const totalLines = board.rows.length;
    if (totalLines === 0) return;

    let buf = '';
    if (board.renderedOnce) {
      buf += `\x1b[${board.lastRenderedLines}A\r`;
    }
    for (const row of board.rows) {
      const prefix = `${C.bold}${C.brightCyan}w${row.index + 1}${C.reset} ${C.dim}:${C.reset} `;
      const line = clipAnsiLine(`${prefix}${row.text}`, cols);
      buf += `\x1b[2K${line}\n`;
    }
    board.renderedOnce = true;
    board.lastRenderedLines = totalLines;
    process.stdout.write(buf);
  },

  finishLiveBoard() {
    const board = this._board;
    if (!board) return;
    if (IS_TTY) {
      this._renderLiveBoard();
      process.stdout.write('\x1b[?25h');
    }
    this._board = null;
  },

  _updateBoardRow(idx, formattedStatus, fallbackPrintLine) {
    const board = this._board;
    if (board && board.indexMap.has(idx)) {
      const pos = board.indexMap.get(idx);
      board.rows[pos].text = formattedStatus;
      if (IS_TTY) {
        this._renderLiveBoard();
      } else if (!/^\s*Menunggu/i.test(formattedStatus)) {
        this._print(fallbackPrintLine);
      }
      return true;
    }
    this._print(fallbackPrintLine);
    return false;
  },

  banner() {
    const line = `${C.brightCyan}${'─'.repeat(getBoxWidth())}${C.reset}`;
    console.log('');
    console.log(line);
    console.log(`${C.bold}${C.white}MUSE.AI BULK LOGIN & COOKIE EXPORTER (bot5)${C.reset}`);
    console.log(`${C.dim}Single: session_<email>.json | Batch: 1 file (======)${C.reset}`);
    console.log(line);
  },

  step(tag, msg) {
    this.finishLiveBoard();
    this._print(`${C.dim}[${nowTime()}]${C.reset} ${C.bold}${C.brightCyan}[${tag}]${C.reset} ${C.white}${msg}${C.reset}`);
  },

  ok(msg) {
    this._print(`   ${C.brightGreen}✓${C.reset} ${C.green}${msg}${C.reset}`);
  },

  sub(msg) {
    this._print(`   ${C.cyan}▸${C.reset} ${C.dim}${msg}${C.reset}`);
  },

  info(msg) {
    this._print(`   ${C.brightCyan}ℹ${C.reset} ${C.cyan}${msg}${C.reset}`);
  },

  warn(msg) {
    this._print(`   ${C.brightYellow}⚠${C.reset} ${C.yellow}${msg}${C.reset}`);
  },

  fail(msg) {
    this._print(`   ${C.brightRed}✖ ${msg}${C.reset}`);
  },

  botOk(idx, email, msg) {
    const clean = String(msg || '').replace(/[\r\n]+/g, ' ').trim();
    const status = `${C.brightGreen}✓ ${clean}${C.reset}`;
    const fallback = `   ${C.bold}${C.brightCyan}w${idx + 1}${C.reset} ${C.dim}:${C.reset} ${status}`;
    this._updateBoardRow(idx, status, fallback);
  },

  botSub(idx, email, msg) {
    const clean = String(msg || '').replace(/[\r\n]+/g, ' ').trim();
    const status = `${C.white}${clean}${C.reset}`;
    const fallback = `   ${C.bold}${C.brightCyan}w${idx + 1}${C.reset} ${C.dim}:${C.reset} ${status}`;
    this._updateBoardRow(idx, status, fallback);
  },

  botFail(idx, email, msg) {
    const clean = String(msg || '').replace(/[\r\n]+/g, ' ').trim();
    const status = `${C.brightRed}✖ ${clean}${C.reset}`;
    const fallback = `   ${C.bold}${C.brightCyan}w${idx + 1}${C.reset} ${C.dim}:${C.reset} ${status}`;
    this._updateBoardRow(idx, status, fallback);
  },

  summary(sessions, elapsedMs, batchOutPath = '') {
    this.finishLiveBoard();
    const okList = sessions.filter((s) => s.status === 'done');
    const divider = `${C.brightCyan}${'─'.repeat(getBoxWidth())}${C.reset}`;

    console.log('');
    console.log(divider);
    console.log(
      `${C.bold}${C.white}RINGKASAN (${okList.length}/${sessions.length} BERHASIL • ${formatDuration(elapsedMs)})${C.reset}`
    );
    console.log(divider);
    for (const s of sessions) {
      if (s.status === 'done') {
        const dest = s.outFilename ? ` -> ${C.green}${s.outFilename}${C.reset}` : '';
        console.log(
          `${C.brightGreen}✓${C.reset} [w${s.index + 1}] ${C.white}${s.email}${C.reset}${dest} (${s.cookieCount} cookie)`
        );
      } else {
        const shotNote = s.screenshot ? ` ${C.dim}(ss: ${s.screenshot})${C.reset}` : '';
        console.log(
          `${C.brightRed}✖${C.reset} [w${s.index + 1}] ${C.white}${s.email}${C.reset} -> ${C.red}${s.error || 'Gagal'}${C.reset}${shotNote}`
        );
      }
    }
    if (batchOutPath) {
      console.log(`${C.brightGreen}✓ File hasil batch:${C.reset} ${C.white}${batchOutPath}${C.reset}`);
    }
    console.log(divider);
  },
};

function promptInput(question) {
  ui.finishLiveBoard();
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
// EMAIL PARSING & HELPERS
// ============================================================================
function sanitizeFilenameEmail(email) {
  return String(email || 'user')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
}

function parseEmailList(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) return [];

  let sourceText = input;
  // Jika input adalah path file .txt yang ada di disk
  if (/\.txt$/i.test(input) || (!input.includes('@') && fs.existsSync(path.resolve(process.cwd(), input)))) {
    const filePath = path.resolve(process.cwd(), input);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new Error(`File daftar email tidak ditemukan: ${filePath}`);
    }
    sourceText = fs.readFileSync(filePath, 'utf8');
  }

  return sourceText
    .split(/[\s,;]+/)
    .map((e) => e.replace(/^[:;.\s'"]+|[:;.\s'"]+$/g, '').trim())
    .filter(Boolean);
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

// ============================================================================
// CHROMIUM & PAGE HELPERS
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
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    const pwPath = chromium.executablePath();
    if (pwPath && fs.existsSync(pwPath)) return pwPath;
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
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return dir;
    } catch {
      // Ignore
    }
  }
  return null;
}

function copyToDownloadDir(localPath, filename) {
  const dlDir = resolveDownloadDir();
  if (!dlDir) return null;
  try {
    const targetPath = path.join(dlDir, filename);
    fs.copyFileSync(localPath, targetPath);
    return targetPath;
  } catch {
    return null;
  }
}

async function captureErrorScreenshot(page, idx, email, tag) {
  if (!page) return null;
  const safeEmail = sanitizeFilenameEmail(email || 'unknown');
  const filename = `muse-login-err-${idx + 1}-${safeEmail}-${tag}-${Date.now()}.png`;
  const localPath = path.resolve(process.cwd(), filename);
  try {
    await page.waitForLoadState('domcontentloaded', { timeout: 2500 }).catch(() => {});
    await page.waitForTimeout(600).catch(() => {});
    await page.screenshot({ path: localPath, fullPage: true });
    if (SAVE_ERROR_TO_SDCARD) {
      const dlDir = resolveDownloadDir();
      if (dlDir) {
        fs.copyFileSync(localPath, path.join(dlDir, filename));
      }
    }
    return filename;
  } catch {
    return null;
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

async function typeHuman(locator, text, delayMs = 35) {
  const expected = String(text ?? '');
  const page = locator.page();

  for (let attempt = 1; attempt <= 3; attempt++) {
    await locator.scrollIntoViewIfNeeded().catch(() => {});
    await locator.click({ force: true }).catch(() => {});
    await page.waitForTimeout(150).catch(() => {});

    // 1. Gunakan fill() terlebih dahulu agar React/Bloks menangkap event input dengan stabil
    await locator.fill(expected).catch(() => {});
    let current = await locator.inputValue().catch(() => '');
    if (current === expected) return true;

    // 2. Fallback ketik karakter satu per satu
    await locator.click({ force: true }).catch(() => {});
    await locator.press('ControlOrMeta+A').catch(() => {});
    await locator.press('Backspace').catch(() => {});
    await locator.pressSequentially(expected, { delay: delayMs }).catch(() => {});
    current = await locator.inputValue().catch(() => '');
    if (current === expected) return true;

    // 3. Fallback native setter + reset React _valueTracker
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

// ============================================================================
// LOGIN FLOW STEPS (PER-ACCOUNT ISOLATED)
// ============================================================================
const EMAIL_INPUT_SELECTOR =
  'input[type="email"]:not([type="hidden"]):not([disabled]), input[name="email"]:not([type="hidden"]):not([disabled]), input[name="identifier"]:not([type="hidden"]):not([disabled]), input[autocomplete="email"]:not([type="hidden"]):not([disabled]), input[autocomplete="username"]:not([type="hidden"]):not([disabled]), input[placeholder*="email" i]:not([type="hidden"]):not([disabled]), input[placeholder*="surel" i]:not([type="hidden"]):not([disabled]), input[placeholder*="ponsel" i]:not([type="hidden"]):not([disabled]), input[aria-label*="email" i]:not([type="hidden"]):not([disabled]), input[aria-label*="ponsel" i]:not([type="hidden"]):not([disabled])';

async function openMuseReachFormAndSubmitEmail(session) {
  const { page, index, email } = session;

  ui.botSub(index, email, `Membuka ${MUSE_URL}...`);
  await page.goto(MUSE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForLoadState('load', { timeout: 12000 }).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(1000);

  let clickedSignIn = false;
  let emailFormReady = false;

  for (let attempt = 0; attempt < 25; attempt++) {
    const emailInput = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator(EMAIL_INPUT_SELECTOR)
    );
    if (emailInput) {
      emailFormReady = true;
      break;
    }

    const cookieBtn = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator('button, [role="button"]').filter({
        hasText: /^\s*(allow all cookies|izinkan semua cookie|accept all|terima semua)\s*$/i,
      })
    );
    if (cookieBtn) {
      await smartClick(cookieBtn.locator).catch(() => {});
      await page.waitForTimeout(900);
      continue;
    }

    if (!clickedSignIn || attempt % 4 === 2) {
      const signInBtn =
        (await findVisibleLocatorInAllFrames(page, (scope) =>
          scope.locator('button, a, [role="button"], [role="link"]').filter({
            hasText: /^\s*(sign in|masuk|log in|login|continue with email|lanjutkan dengan email)\s*$/i,
          })
        )) ||
        (await findVisibleLocatorInAllFrames(page, (scope) =>
          scope.locator('button, a, [role="button"], [role="link"]').filter({
            hasText: /sign in|masuk|log in|continue with email|lanjutkan dengan email|get started|mulai/i,
          })
        ));

      if (signInBtn) {
        clickedSignIn = true;
        const txt = (await signInBtn.locator.innerText().catch(() => 'Sign In')).trim();
        ui.botSub(index, email, `Klik "${txt}"...`);
        await smartClick(signInBtn.locator).catch(() => {});
        await page.waitForTimeout(1800);
        continue;
      }
    }

    await page.waitForTimeout(900);
  }

  if (!emailFormReady) {
    throw new Error('Form input email login di muse.ai tidak muncul.');
  }

  const submitEmailOnce = async () => {
    const emailFound = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator(EMAIL_INPUT_SELECTOR)
    );
    if (!emailFound) {
      throw new Error('Kolom input email tidak ditemukan.');
    }

    const typedOk = await typeHuman(emailFound.locator, email, 30);
    if (!typedOk) {
      throw new Error('Gagal mengetik email ke kolom input (input tetap kosong).');
    }
    await page.waitForTimeout(350);

    // Pastikan nilai tidak ter-reset oleh hydration React sebelum klik Lanjut
    const latestVal = await emailFound.locator.inputValue().catch(() => '');
    if (latestVal !== email) {
      await typeHuman(emailFound.locator, email, 30);
      await page.waitForTimeout(250);
    }

    const continueBtn =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, [role="button"], input[type="submit"]').filter({
          hasText: /^\s*(continue|lanjutkan|lanjut|berikutnya|next|kirim|submit)\s*$/i,
        })
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button[type="submit"], [role="button"]').filter({
          hasText: /continue|lanjut|next|berikutnya/i,
        })
      ));

    if (continueBtn) {
      await smartClick(continueBtn.locator);
    } else {
      await emailFound.locator.press('Enter');
    }
  };

  ui.botSub(index, email, 'Mengisi email & menekan Lanjut/Continue...');
  await submitEmailOnce();

  const otpPromptRegex =
    /masukkan kode|enter your code|verification code|kode verifikasi|6-digit|kode 6 digit|kirim ulang kode|resend code|periksa email|check your email|kami mengirim kode|we sent a code/i;
  const otpInputSelector =
    'input[autocomplete="one-time-code"], input[inputmode="numeric"], input[maxlength="6"], input[maxlength="1"], input[placeholder*="kode" i], input[placeholder*="code" i], input[aria-label*="kode" i], input[aria-label*="code" i], input[type="tel"], input[type="number"]';

  for (let w = 0; w < 35; w++) {
    const hasPrompt = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(otpPromptRegex)
    );
    const hasOtpInput = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator(otpInputSelector)
    );
    if (hasPrompt || hasOtpInput) {
      session.status = 'awaiting_otp';
      ui.botOk(index, email, 'Siap di halaman verifikasi kode OTP');
      return;
    }

    const emailErr = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(/email tidak valid|invalid email|format email|terlalu sering|too many requests|coba lagi nanti/i)
    );
    if (emailErr) {
      const msg = (await emailErr.locator.innerText().catch(() => 'Email ditolak')).trim();
      throw new Error(`Email ditolak: ${msg}`);
    }

    // Jika masih bertahan di form email setelah beberapa detik (mis. terlambat hydration), isi ulang & kirim lagi
    if (w === 4 || w === 10) {
      const stillOnEmail = await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator(EMAIL_INPUT_SELECTOR)
      );
      const hasSpinner = await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('[role="progressbar"]')
      );
      if (stillOnEmail && !hasSpinner) {
        ui.botSub(index, email, 'Form email belum berpindah, mengisi & klik Lanjut ulang...');
        await submitEmailOnce().catch(() => {});
      }
    }

    await page.waitForTimeout(850);
  }

  throw new Error('Timeout menunggu halaman verifikasi kode OTP.');
}

async function hasRequiredSessionCookies(context) {
  const museCookies = await context.cookies('https://muse.ai');
  const allCookies = museCookies.length > 0 ? museCookies : await context.cookies();
  const hasHatchSess = allCookies.some((c) => c.name === 'hatch_sess' && Boolean(c.value));
  const hasOneTap = allCookies.some((c) => c.name === '__Host-hatch_one_tap' && Boolean(c.value));
  return {
    valid: hasHatchSess || hasOneTap,
    hasHatchSess,
    hasOneTap,
    cookies: allCookies,
  };
}

async function fillOtpWaitDashboardAndExport(session, isBatch) {
  const { page, context, index, email, otp } = session;
  ui.botSub(index, email, `Mengisi OTP ${otp}...`);

  let filled = false;
  const scopes = [page, ...page.frames()];
  for (const scope of scopes) {
    const singleDigitBoxes = scope.locator('input[maxlength="1"]');
    const boxCount = await singleDigitBoxes.count().catch(() => 0);
    if (boxCount >= 6) {
      let visibleCount = 0;
      for (let i = 0; i < 6; i++) {
        if (await singleDigitBoxes.nth(i).isVisible().catch(() => false)) visibleCount += 1;
      }
      if (visibleCount >= 6) {
        for (let i = 0; i < 6; i++) {
          await singleDigitBoxes.nth(i).fill(otp[i]).catch(async () => {
            await singleDigitBoxes.nth(i).pressSequentially(otp[i], { delay: 45 });
          });
        }
        filled = true;
        break;
      }
    }
  }

  if (!filled) {
    const specificOtpSelector =
      'input[autocomplete="one-time-code"], input[inputmode="numeric"], input[maxlength="6"], input[placeholder*="kode" i], input[placeholder*="code" i], input[aria-label*="kode" i], input[aria-label*="code" i], input[type="tel"], input[type="number"]';
    const otpLoc =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator(specificOtpSelector)
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('input[type="text"]:not([readonly])')
      ));
    if (!otpLoc) {
      throw new Error('Kolom input kode OTP tidak ditemukan.');
    }
    await typeHuman(otpLoc.locator, otp, 45);
  }

  await page.waitForTimeout(750);

  const submittingRegex = /mengonfirmasi|confirming|memverifikasi|verifying|memproses|processing/i;
  const otpErrRegex = /kode salah|wrong code|kode tidak valid|invalid code|kadaluarsa|expired|terlalu banyak/i;

  for (let check = 0; check < 16; check++) {
    const cookieState = await hasRequiredSessionCookies(context);
    const onAuthPath = /\/(access|auth|login|consent|checkpoint)/i.test(page.url());
    if (cookieState.valid && /^https?:\/\/([^/]+\.)?muse\.ai(\/|$)/i.test(page.url()) && !onAuthPath) {
      break;
    }

    const otpErr = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(otpErrRegex)
    );
    if (otpErr) {
      const errText = (await otpErr.locator.innerText().catch(() => 'OTP salah')).trim();
      throw new Error(`Verifikasi OTP gagal: ${errText}`);
    }

    const stillOnOtp =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator(
          'input[maxlength="1"], input[autocomplete="one-time-code"], input[inputmode="numeric"], input[maxlength="6"], input[placeholder*="kode" i], input[placeholder*="code" i], input[aria-label*="kode" i], input[aria-label*="code" i], input[type="tel"], input[type="number"]'
        )
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.getByText(/masukkan kode|enter your code|kode verifikasi|verification code/i)
      ));
    if (!stillOnOtp) {
      break;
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
      ui.botSub(index, email, 'OTP diproses, menunggu redirect ke muse.ai...');
      break;
    }

    const confirmBtn =
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, [role="button"], input[type="submit"]').filter({
          hasText: /^\s*(konfirmasi|confirm|verifikasi|verify|continue|lanjutkan|lanjut|submit)\s*$/i,
        })
      )) ||
      (await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('button, [role="button"]').filter({
          hasText: /konfirmasi|confirm|verify|verifikasi/i,
        })
      ));

    if (confirmBtn) {
      const isDisabled = await confirmBtn.locator
        .evaluate((el) => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true')
        .catch(() => false);
      if (!isDisabled) {
        await smartClick(confirmBtn.locator);
        ui.botSub(index, email, 'Klik konfirmasi OTP, menunggu redirect...');
        break;
      }
    }

    await page.waitForTimeout(500);
  }

  const isMuseDomain = (url) => /^https?:\/\/([^/]+\.)?muse\.ai(\/|$)/i.test(url || '');
  const isMuseAccessUrl = (url) =>
    /^https?:\/\/([^/]+\.)?muse\.ai\/access(\/|$|\?)/i.test(url || '');
  const isAccessVerificationUrl = (url) =>
    /^https?:\/\/([^/]+\.)?muse\.ai\/access\/verification(\/|$|\?)/i.test(url || '');
  const isAccessDisclosureUrl = (url) =>
    /^https?:\/\/([^/]+\.)?muse\.ai\/access\/disclosure(\/|$|\?)/i.test(url || '');
  const isAuthOrConsentUrl = (url) =>
    /\/(access|auth|login|consent|checkpoint)(\/|$|\?)/i.test(url || '');
  const isMuseMainAppUrl = (url) =>
    isMuseDomain(url) && !isMuseAccessUrl(url) && !isAuthOrConsentUrl(url);

  const metaAccountScreenRegex =
    /lanjutkan dengan akun meta anda|continue with your meta account|kami menemukan akun meta yang terkait|we found a meta account|profil akan memiliki akses ke muse|profile will have access to muse/i;
  const disclaimerScreenRegex =
    /mulai menggunakan muse|start using muse|get started with muse|agen ai pribadi anda|your personal ai agent|anda memegang kendali|you['’]?re in control|dengan melanjutkan, anda menyetujui ketentuan muse/i;
  const waitlistScreenRegex =
    /anda dalam daftar tunggu|you['’]?re on the waitlist|you are on the waitlist|gabung ke daftar tunggu|join the waitlist|daftar tunggu untuk muse|waitlist for muse|not available in your country|tidak tersedia di negara anda/i;
  const continueBtnRegex =
    /^\s*(lanjut|lanjutkan|continue|setuju|agree|accept|terima|mulai|get started|allow|izinkan)\s*$/i;

  const scrollAllContainersToBottom = async () => {
    for (const scope of [page, ...page.frames()]) {
      await scope
        .evaluate(() => {
          const maxH = Math.max(
            document.documentElement?.scrollHeight || 0,
            document.body?.scrollHeight || 0,
            9999
          );
          window.scrollTo(0, maxH);
          if (document.documentElement) document.documentElement.scrollTop = maxH;
          if (document.body) document.body.scrollTop = maxH;
          document.querySelectorAll('*').forEach((el) => {
            if (el.scrollHeight > el.clientHeight + 4) {
              el.scrollTop = el.scrollHeight;
              el.dispatchEvent(new Event('scroll', { bubbles: true }));
            }
          });
          window.dispatchEvent(new Event('scroll'));
        })
        .catch(() => {});
    }
    await page.mouse.wheel(0, 800).catch(() => {});
  };

  const clickPostOtpContinue = async (requireScroll = false) => {
    if (requireScroll) {
      await scrollAllContainersToBottom();
      await page.waitForTimeout(300).catch(() => {});
    }

    const btnFound = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.locator('button, [role="button"], input[type="submit"], a').filter({
        hasText: continueBtnRegex,
      })
    );
    if (!btnFound) return false;

    await btnFound.locator.scrollIntoViewIfNeeded().catch(() => {});

    const isBtnDisabled = async () =>
      btnFound.locator
        .evaluate((el) => {
          const style = window.getComputedStyle(el);
          return (
            el.hasAttribute('disabled') ||
            el.getAttribute('aria-disabled') === 'true' ||
            style.pointerEvents === 'none'
          );
        })
        .catch(() => false);

    if (await isBtnDisabled()) {
      await scrollAllContainersToBottom();
      for (let t = 0; t < 12; t++) {
        await page.waitForTimeout(400).catch(() => {});
        if (!(await isBtnDisabled())) break;
      }
    }

    if (await isBtnDisabled()) return false;
    await smartClick(btnFound.locator);
    return true;
  };

  let reachedDashboard = false;
  let lastActionAt = 0;
  let loggedMetaScreen = false;
  let loggedDisclaimerScreen = false;

  for (let w = 0; w < 70; w++) {
    const otpErr = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(otpErrRegex)
    );
    if (otpErr) {
      const errText = (await otpErr.locator.innerText().catch(() => 'OTP salah')).trim();
      throw new Error(`Verifikasi OTP gagal: ${errText}`);
    }

    const currentUrl = page.url();
    const onAccessUrl = isMuseAccessUrl(currentUrl);
    const onVerificationUrl = isAccessVerificationUrl(currentUrl);
    const onDisclosureUrl = isAccessDisclosureUrl(currentUrl);
    const onAuthPath = isAuthOrConsentUrl(currentUrl);
    const onMuse = isMuseDomain(currentUrl);

    if (onVerificationUrl) {
      await page.waitForTimeout(1500).catch(() => {});
      if (isAccessVerificationUrl(page.url())) {
        throw new Error(
          'Akses gagal: diarahkan ke muse.ai/access/verification (verifikasi ditolak / masuk daftar verifikasi).'
        );
      }
      continue;
    }

    const hasMetaScreen = Boolean(
      await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.getByText(metaAccountScreenRegex)
      )
    );
    const hasDisclaimerScreen =
      onDisclosureUrl ||
      Boolean(
        await findVisibleLocatorInAllFrames(page, (scope) =>
          scope.getByText(disclaimerScreenRegex)
        )
      );
    const waitlistLoc = await findVisibleLocatorInAllFrames(page, (scope) =>
      scope.getByText(waitlistScreenRegex)
    );

    const hasSpinner = Boolean(
      await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.locator('[role="progressbar"]')
      )
    );

    if (waitlistLoc && !hasDisclaimerScreen && !hasMetaScreen && !hasSpinner) {
      await page.waitForTimeout(1500).catch(() => {});
      const stillWaitlist = await findVisibleLocatorInAllFrames(page, (scope) =>
        scope.getByText(waitlistScreenRegex)
      );
      if (stillWaitlist) {
        const snippet = (await stillWaitlist.locator.innerText().catch(() => 'Daftar tunggu'))
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 90);
        throw new Error(
          `Akun berada di halaman Daftar Tunggu Muse (${shortUrl(page.url())}): "${snippet}"`
        );
      }
    }

    if (hasMetaScreen && !hasSpinner && Date.now() - lastActionAt > 3000) {
      if (!loggedMetaScreen) {
        ui.botSub(index, email, 'Muncul "Lanjutkan dengan Akun Meta Anda", klik Lanjut...');
        loggedMetaScreen = true;
      }
      const clicked = await clickPostOtpContinue(false).catch(() => false);
      if (clicked) {
        lastActionAt = Date.now();
        await page.waitForTimeout(1400);
        continue;
      }
    }

    if (hasDisclaimerScreen && !hasSpinner && Date.now() - lastActionAt > 3000) {
      if (!loggedDisclaimerScreen) {
        ui.botSub(
          index,
          email,
          `Lolos ke ${shortUrl(currentUrl)} ("Mulai menggunakan Muse"), klik Lanjut...`
        );
        loggedDisclaimerScreen = true;
      }
      const clicked = await clickPostOtpContinue(true).catch(() => false);
      if (clicked) {
        lastActionAt = Date.now();
        await page.waitForTimeout(1500);
        continue;
      }
    }

    if (
      (!onMuse || onAccessUrl || onAuthPath) &&
      !hasMetaScreen &&
      !hasDisclaimerScreen &&
      !hasSpinner &&
      w >= 2 &&
      Date.now() - lastActionAt > 3200
    ) {
      const clickedFallback = await clickPostOtpContinue(onAccessUrl).catch(() => false);
      if (clickedFallback) {
        lastActionAt = Date.now();
        await page.waitForTimeout(1400);
        continue;
      }
    }

    const cookieState = await hasRequiredSessionCookies(context);
    if (
      isMuseMainAppUrl(currentUrl) &&
      cookieState.valid &&
      !hasMetaScreen &&
      !hasDisclaimerScreen &&
      !hasSpinner
    ) {
      // Pastikan muse.ai sudah selesai hydrate & tidak sedang client-side redirect ke /access
      await page.waitForLoadState('load', { timeout: 8000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(2200).catch(() => {});

      const settledUrl = page.url();
      const settledMeta = Boolean(
        await findVisibleLocatorInAllFrames(page, (scope) =>
          scope.getByText(metaAccountScreenRegex)
        )
      );
      const settledDisclaimer =
        isMuseAccessUrl(settledUrl) ||
        Boolean(
          await findVisibleLocatorInAllFrames(page, (scope) =>
            scope.getByText(disclaimerScreenRegex)
          )
        );
      const settledCookies = await hasRequiredSessionCookies(context);

      if (
        isMuseMainAppUrl(settledUrl) &&
        settledCookies.valid &&
        !settledMeta &&
        !settledDisclaimer
      ) {
        reachedDashboard = true;
        break;
      }
      continue;
    }

    await page.waitForTimeout(950);
  }

  if (isMuseMainAppUrl(page.url())) {
    await page.waitForLoadState('networkidle').catch(() => {});
  }

  const finalUrl = page.url();
  if (!reachedDashboard || !isMuseMainAppUrl(finalUrl)) {
    throw new Error(
      `Belum redirect ke halaman utama muse.ai (masih di ${shortUrl(finalUrl)}), cookie belum diambil.`
    );
  }

  // Step 7: Cek Validitas Cookie Login
  const cookieCheck = await hasRequiredSessionCookies(context);
  if (!cookieCheck.valid) {
    throw new Error(
      `Cookie sesi wajib (hatch_sess / __Host-hatch_one_tap) tidak ditemukan. Cookie: ${
        cookieCheck.cookies.map((c) => c.name).join(', ') || '(kosong)'
      }`
    );
  }

  const foundNames = [
    cookieCheck.hasHatchSess ? 'hatch_sess' : null,
    cookieCheck.hasOneTap ? '__Host-hatch_one_tap' : null,
  ]
    .filter(Boolean)
    .join(' & ');

  // Step 8: Ambil storageState; jika single tulis session_<email>.json, jika batch digabung jadi 1 file
  const storageState = await context.storageState();
  session.storageState = storageState;
  session.cookieCount = Array.isArray(storageState.cookies) ? storageState.cookies.length : 0;
  session.status = 'done';

  if (!isBatch) {
    const outFilename = `session_${sanitizeFilenameEmail(email)}.json`;
    const outPath = path.resolve(process.cwd(), outFilename);
    fs.writeFileSync(outPath, JSON.stringify(storageState, null, 2), 'utf8');
    const dlCopy = copyToDownloadDir(outPath, outFilename);
    session.outFilename = outFilename;
    session.outPath = outPath;
    session.downloadPath = dlCopy || '';
    ui.botOk(
      index,
      email,
      `Tersimpan -> ${outFilename}${dlCopy ? ` & ${dlCopy}` : ''} (${foundNames} • ${session.cookieCount} cookie)`
    );
  } else {
    ui.botOk(index, email, `Cookie valid (${foundNames} • ${session.cookieCount} cookie)`);
  }
}

// ============================================================================
// MAIN ORCHESTRATOR (SINGLE & BULK PARALLEL PLAYWRIGHT)
// ============================================================================
async function main() {
  ui.banner();

  // Minta input 1 email atau banyak email (pisah koma / file .txt)
  const cliArg = process.argv.slice(2).join(' ').trim();
  let emails = cliArg ? parseEmailList(cliArg) : [];

  while (emails.length === 0 || emails.some((e) => !isValidEmail(e))) {
    const raw = await promptInput(
      `\n${C.brightCyan}Masukkan email (1 akun atau pisah koma / file .txt untuk bulk): ${C.reset}`
    );
    try {
      const parsed = parseEmailList(raw);
      if (parsed.length === 0) {
        ui.warn('Masukkan minimal 1 alamat email yang valid.');
        continue;
      }
      const invalid = parsed.filter((e) => !isValidEmail(e));
      if (invalid.length > 0) {
        ui.warn(`Format email tidak valid: ${invalid.join(', ')}`);
        continue;
      }
      emails = parsed;
    } catch (err) {
      ui.warn(err.message);
    }
  }

  const startedAt = Date.now();
  const executablePath = resolveChromiumExecutable();
  const device = resolveDeviceProfile(executablePath, {
    layout: process.env.DEVICE_LAYOUT || 'desktop',
    locale: BROWSER_LOCALE,
    log: ui,
  });

  const vpn = await initVpnSession(ui, {
    mode: process.env.VPN_MODE || 'wireproxy',
    wgConfigPath: process.env.WG_CONF_PATH || 'proton-wg.conf',
    requireProtonOrVpn: true,
  });

  ui.step(
    '01',
    `Membuka ${emails.length} BrowserContext bersih secara bersamaan (incognito + anti-deteksi)...`
  );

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
  let vpnTimezoneId = process.env.DEVICE_TIMEZONE || '';
  const sessions = [];

  const createSession = async (email, idx) => {
    let ownBrowser = null;
    if (SEPARATE_BROWSER_PER_BOT) {
      ownBrowser = await chromium.launch(
        vpn.getLaunchOptions({ executablePath, headless: HEADLESS, args: launchArgs })
      );
    }
    const targetBrowser = ownBrowser || sharedBrowser;
    const context = await targetBrowser.newContext(
      device.getContextOptions(vpnTimezoneId ? { timezoneId: vpnTimezoneId } : {})
    );
    await device.applyStealth(context);
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    return {
      index: idx,
      email,
      ownBrowser,
      context,
      page,
      otp: '',
      status: 'active',
      error: '',
      outFilename: '',
      outPath: '',
      storageState: null,
      cookieCount: 0,
    };
  };

  if (!SEPARATE_BROWSER_PER_BOT) {
    sharedBrowser = await chromium.launch(
      vpn.getLaunchOptions({ executablePath, headless: HEADLESS, args: launchArgs })
    );
  }

  const closeSessionBrowser = async (s) => {
    await s.context?.close().catch(() => {});
    await s.ownBrowser?.close().catch(() => {});
  };

  const cleanupAll = async () => {
    ui.finishLiveBoard();
    ui.stopSpin();
    for (const s of sessions) {
      await closeSessionBrowser(s);
    }
    await sharedBrowser?.close().catch(() => {});
    await vpn.close().catch(() => {});
  };

  process.on('SIGINT', async () => {
    ui.warn('\nDihentikan oleh pengguna (SIGINT). Menutup semua browser...');
    await cleanupAll();
    process.exit(130);
  });

  try {
    // Cek IP & zona waktu VPN sebelum membuka session agar timezoneId cocok dengan negara VPN
    let probeBrowser = null;
    let probeContext = null;
    try {
      const targetProbeBrowser =
        sharedBrowser ||
        (probeBrowser = await chromium.launch(
          vpn.getLaunchOptions({ executablePath, headless: HEADLESS, args: launchArgs })
        ));
      probeContext = await targetProbeBrowser.newContext(device.getContextOptions());
      const vpnGeo = await vpn.verifyBrowserIp(probeContext);
      if (!vpnTimezoneId && vpnGeo?.timezone?.id) {
        vpnTimezoneId = vpnGeo.timezone.id;
        ui.info(`Timezone browser disinkronkan ke VPN: ${vpnTimezoneId}`);
      }
    } finally {
      await probeContext?.close().catch(() => {});
      await probeBrowser?.close().catch(() => {});
    }

    const created = await Promise.all(emails.map((email, idx) => createSession(email, idx)));
    sessions.push(...created);

    // FASE 1 (PARALEL): Buka https://muse.ai/ -> Sign In -> Isi Email -> Submit -> Layar OTP
    ui.step(
      '02-04',
      `Menjalankan ${sessions.length} akun secara bersamaan hingga layar kode OTP...`
    );
    ui.startLiveBoard(sessions, 'Menyiapkan browser...');
    try {
      await Promise.all(
        sessions.map(async (s) => {
          try {
            await openMuseReachFormAndSubmitEmail(s);
          } catch (err) {
            s.status = 'failed';
            s.error = err.message;
            ui.botFail(s.index, s.email, err.message);
            s.screenshot = await captureErrorScreenshot(s.page, s.index, s.email, 'email');
            await closeSessionBrowser(s);
          }
        })
      );
    } finally {
      ui.finishLiveBoard();
    }

    const otpReadySessions = sessions.filter((s) => s.status === 'awaiting_otp');
    if (otpReadySessions.length === 0) {
      throw new Error('Semua akun gagal mencapai halaman kode OTP.');
    }

    // FASE 2: Minta Input Kode OTP untuk semua akun aktif
    ui.stopSpin();
    if (otpReadySessions.length === 1) {
      const target = otpReadySessions[0];
      let otp = '';
      while (!/^\d{6}$/.test(otp)) {
        otp = await promptInput(
          `\n${C.brightYellow}Masukkan kode OTP (${target.email}): ${C.reset}`
        );
        otp = otp.replace(/\s+/g, '').trim();
        if (!/^\d{6}$/.test(otp)) {
          ui.warn('Kode OTP harus 6 digit angka.');
        }
      }
      target.otp = otp;
    } else {
      console.log('');
      console.log(`${C.brightCyan}otp :${C.reset}`);
      otpReadySessions.forEach((s, i) => {
        console.log(`${C.brightCyan}${i + 1}.${C.reset} ${C.white}${s.email}${C.reset} ${C.dim}:${C.reset}`);
      });

      while (true) {
        const rawOtps = await promptInput(
          `\n${C.brightYellow}Masukkan ${otpReadySessions.length} kode OTP (pisah dengan koma ','): ${C.reset}`
        );
        const otpList = rawOtps
          .split(/[\s,;]+/)
          .map((c) => c.replace(/\D/g, '').trim())
          .filter(Boolean);

        if (otpList.length !== otpReadySessions.length) {
          ui.warn(
            `Jumlah OTP (${otpList.length}) harus sama dengan jumlah akun siap (${otpReadySessions.length}).`
          );
          continue;
        }
        if (otpList.some((c) => !/^\d{6}$/.test(c))) {
          ui.warn('Semua kode OTP harus tepat 6 digit angka (contoh: 123456,654321).');
          continue;
        }
        otpReadySessions.forEach((s, i) => {
          s.otp = otpList[i];
        });
        break;
      }
    }

    const isBatch = emails.length > 1;

    // FASE 3 (PARALEL): Isi OTP -> Redirect Dashboard -> Cek Cookie -> Simpan
    ui.step(
      '06-08',
      `Verifikasi OTP & cek cookie untuk ${otpReadySessions.length} akun secara bersamaan...`
    );
    ui.startLiveBoard(otpReadySessions, 'Menunggu verifikasi OTP...');
    try {
      await Promise.all(
        otpReadySessions.map(async (s) => {
          try {
            await fillOtpWaitDashboardAndExport(s, isBatch);
          } catch (err) {
            s.status = 'failed';
            s.error = err.message;
            ui.botFail(s.index, s.email, err.message);
            s.screenshot = await captureErrorScreenshot(s.page, s.index, s.email, 'otp');
          } finally {
            await closeSessionBrowser(s);
          }
        })
      );
    } finally {
      ui.finishLiveBoard();
    }

    let batchOutPath = '';
    if (isBatch) {
      const doneSessions = sessions.filter((s) => s.status === 'done' && s.storageState);
      if (doneSessions.length > 0) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const batchFilename = `sessions_batch_${stamp}.txt`;
        batchOutPath = path.resolve(process.cwd(), batchFilename);
        const combinedContent = doneSessions
          .map((s) => JSON.stringify(s.storageState, null, 2))
          .join('\n==============\n');
        fs.writeFileSync(batchOutPath, combinedContent + '\n', 'utf8');
        const dlBatchCopy = copyToDownloadDir(batchOutPath, batchFilename);
        ui.ok(`Hasil batch (${doneSessions.length} akun) disimpan ke: ${batchFilename}`);
        if (dlBatchCopy) {
          ui.ok(`Tersalin ke Download HP: ${dlBatchCopy}`);
          batchOutPath = `${batchOutPath} & ${dlBatchCopy}`;
        }
      }
    } else {
      const singleDone = sessions.find((s) => s.status === 'done' && s.downloadPath);
      if (singleDone?.downloadPath) {
        ui.ok(`Tersalin ke Download HP: ${singleDone.downloadPath}`);
      }
    }

    ui.summary(sessions, Date.now() - startedAt, batchOutPath);
  } finally {
    await cleanupAll();
  }
}

main().catch((err) => {
  ui.fail(err.message);
  process.exitCode = 1;
});
