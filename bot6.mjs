/**
 * Google Lens Comic OCR Bot (Termux Headless Desktop & Desktop Playwright Core)
 *
 * Fitur:
 * - Emulasi Browser Desktop (Linux x86_64, 1280x800, isMobile: false) via device-profile.mjs
 * - Login tanpa GUI via ./cookies.json (headless: true + context.addCookies) & --import-cookies
 * - Persistent session di ./profiles/lens-session
 * - Natural sort gambar di ./input-komik (gambar-1.jpg .. gambar 50.jpg)
 * - Alur upload Google Lens desktop: input[type="file"] + fallback filechooser ("Upload a file" / "Unggah file")
 * - Ekstraksi teks langsung dari DOM (tanpa navigator.clipboard) + pembersihan UI Lens
 * - Simpan per halaman ke ./output-komik/halaman-01.txt, gabungan ke ./output-komik/semua-teks.txt,
 *   dan checkpoint resume otomatis di ./output-komik/progress.json
 * - Retry maksimal 2x per gambar, screenshot error ke ./last-error-lens.png sebelum retry, jeda acak 3-6 detik
 *
 * Jalankan:
 *   Import cookie Google (opsional): node bot6.mjs --import-cookies
 *   Ekstrak OCR komik               : node bot6.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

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
import { resolveDeviceProfile } from './device-profile.mjs';

const LENS_URL = 'https://lens.google.com/';
const LENS_FALLBACK_URL = 'https://www.google.com/?olud';
const SUPPORTED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_RETRIES = 2; // 1 percobaan awal + maksimal 2x retry
const DESKTOP_VIEWPORT = { width: 1280, height: 800 };

// ============================================================================
// LOGGER & TERMINAL HELPERS
// ============================================================================
const USE_COLOR = !process.env.NO_COLOR;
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

function nowTime() {
  return new Date().toTimeString().slice(0, 8);
}

const ui = {
  banner() {
    const line = `${C.brightCyan}${'─'.repeat(48)}${C.reset}`;
    console.log('');
    console.log(line);
    console.log(`${C.bold}${C.white}GOOGLE LENS COMIC OCR BOT (bot6.mjs • DESKTOP)${C.reset}`);
    console.log(`${C.dim}Input: ./input-komik | Output: ./output-komik${C.reset}`);
    console.log(line);
  },
  step(tag, msg) {
    console.log(`${C.dim}[${nowTime()}]${C.reset} ${C.bold}${C.brightCyan}[${tag}]${C.reset} ${C.white}${msg}${C.reset}`);
  },
  ok(msg) {
    console.log(`   ${C.brightGreen}✓${C.reset} ${C.green}${msg}${C.reset}`);
  },
  sub(msg) {
    console.log(`   ${C.cyan}▸${C.reset} ${C.dim}${msg}${C.reset}`);
  },
  info(msg) {
    console.log(`   ${C.brightCyan}ℹ${C.reset} ${C.cyan}${msg}${C.reset}`);
  },
  warn(msg) {
    console.log(`   ${C.brightYellow}⚠${C.reset} ${C.yellow}${msg}${C.reset}`);
  },
  fail(msg) {
    console.log(`   ${C.brightRed}✖ ${msg}${C.reset}`);
  },
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelayMs(minMs = 3000, maxMs = 6000) {
  return crypto.randomInt(minMs, maxMs + 1);
}

// ============================================================================
// CHROMIUM, DESKTOP OVERRIDE, & COOKIES LOADER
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

function buildDesktopContextConfig(executablePath, options = {}) {
  const device = resolveDeviceProfile(executablePath, {
    layout: 'desktop',
    locale: options.locale || 'id-ID',
    log: null,
  });

  const desktopUserAgent = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${device.chromeMajor}.0.0.0 Safari/537.36`;

  ui.info(
    `Profil Browser (Override Desktop): Linux x86_64 • Chrome ${device.chromeMajor} • ${DESKTOP_VIEWPORT.width}x${DESKTOP_VIEWPORT.height}`
  );

  const contextOptions = device.getContextOptions({
    userAgent: desktopUserAgent,
    viewport: DESKTOP_VIEWPORT,
    screen: DESKTOP_VIEWPORT,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    extraHTTPHeaders: {
      ...device.extraHTTPHeaders,
      'Sec-CH-UA-Mobile': '?0',
      'Sec-CH-UA-Platform': '"Linux"',
    },
  });

  return { device, desktopUserAgent, contextOptions };
}

function normalizeSameSite(raw) {
  const val = String(raw || '').toLowerCase();
  if (val === 'strict') return 'Strict';
  if (val === 'no_restriction' || val === 'none') return 'None';
  return 'Lax';
}

function loadAndNormalizeCookies(cookiesPath) {
  if (!fs.existsSync(cookiesPath)) return null;

  const raw = JSON.parse(fs.readFileSync(cookiesPath, 'utf8'));
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.cookies) ? raw.cookies : [];

  const normalized = [];
  for (const c of list) {
    if (!c || !c.name || typeof c.value === 'undefined') continue;

    const item = {
      name: String(c.name),
      value: String(c.value),
      path: String(c.path || '/'),
      httpOnly: Boolean(c.httpOnly),
      secure: Boolean(c.secure),
      sameSite: normalizeSameSite(c.sameSite),
    };

    if (c.url) {
      item.url = String(c.url);
    } else if (c.domain) {
      item.domain = String(c.domain);
    } else {
      item.domain = '.google.com';
    }

    // Cookie dengan sameSite=None wajib secure=true di Playwright/Chromium
    if (item.sameSite === 'None') {
      item.secure = true;
    }

    const exp = Number(c.expires ?? c.expirationDate);
    if (Number.isFinite(exp) && exp > 0) {
      item.expires = Math.floor(exp);
    }

    normalized.push(item);
  }

  return normalized;
}

async function applyCookiesIfExists(context, cookiesPath) {
  if (!fs.existsSync(cookiesPath)) {
    ui.sub('File ./cookies.json tidak ditemukan — lanjut dalam mode headless tanpa cookie tambahan.');
    return 0;
  }

  try {
    const cookies = loadAndNormalizeCookies(cookiesPath);
    if (!cookies || cookies.length === 0) {
      ui.warn('File ./cookies.json kosong atau tidak memiliki cookie valid.');
      return 0;
    }

    await context.addCookies(cookies);
    ui.ok(`Memuat ${cookies.length} cookie dari ${path.basename(cookiesPath)} ke profil browser.`);
    return cookies.length;
  } catch (err) {
    ui.warn(`Gagal membaca/memuat ${path.basename(cookiesPath)}: ${err.message}`);
    return 0;
  }
}

// ============================================================================
// FOLDER MANAGEMENT & NATURAL SORT
// ============================================================================
export function naturalSortFiles(files) {
  return [...files].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
}

function ensureDirectories(inputDir, outputDir, profileDir) {
  fs.mkdirSync(inputDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(profileDir, { recursive: true });
}

function listInputImages(inputDir) {
  const entries = fs.readdirSync(inputDir, { withFileTypes: true });
  const images = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => SUPPORTED_EXTENSIONS.has(path.extname(name).toLowerCase()));
  return naturalSortFiles(images);
}

function formatPageFilename(pageNumber, totalPages) {
  const padWidth = Math.max(2, String(totalPages).length);
  return `halaman-${String(pageNumber).padStart(padWidth, '0')}.txt`;
}

// ============================================================================
// PROGRESS CHECKPOINT & MERGED OUTPUT
// ============================================================================
function loadProgress(progressPath) {
  if (!fs.existsSync(progressPath)) {
    return { updatedAt: null, total: 0, completed: {}, failed: {} };
  }
  try {
    const data = JSON.parse(fs.readFileSync(progressPath, 'utf8'));
    return {
      updatedAt: data.updatedAt || null,
      total: Number(data.total || 0),
      completed: data.completed && typeof data.completed === 'object' ? data.completed : {},
      failed: data.failed && typeof data.failed === 'object' ? data.failed : {},
    };
  } catch {
    return { updatedAt: null, total: 0, completed: {}, failed: {} };
  }
}

function saveProgress(progressPath, progress) {
  progress.updatedAt = new Date().toISOString();
  fs.writeFileSync(progressPath, JSON.stringify(progress, null, 2), 'utf8');
}

function rebuildMergedOutput(outputDir, mergedPath, imageFiles, progress) {
  const blocks = [];
  for (let i = 0; i < imageFiles.length; i++) {
    const imageName = imageFiles[i];
    const pageNumber = i + 1;
    const record = progress.completed[imageName];
    const candidatePageFile = record?.pageFile || formatPageFilename(pageNumber, imageFiles.length);
    const pageFilePath = path.join(outputDir, candidatePageFile);

    if (!fs.existsSync(pageFilePath)) continue;
    const content = fs.readFileSync(pageFilePath, 'utf8').trim();
    blocks.push(`=== HALAMAN ${pageNumber} (${imageName}) ===\n${content}`);
  }

  fs.writeFileSync(mergedPath, blocks.join('\n\n') + (blocks.length > 0 ? '\n' : ''), 'utf8');
  return blocks.length;
}

// ============================================================================
// TEXT CLEANING (HAPUS UI BAWAAN GOOGLE LENS)
// ============================================================================
const LENS_UI_EXACT_LINES = new Set([
  'select all',
  'listen',
  'translate',
  'search',
  'pilih semua',
  'dengarkan',
  'terjemahkan',
  'telusuri',
  'copy text',
  'copy',
  'salin teks',
  'salin',
  'text',
  'teks',
  'homework',
  'visual matches',
  'about this image',
  'send feedback',
  'kirim masukan',
  'google lens',
  'sign in',
  'masuk',
]);

export function cleanLensText(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const cleaned = [];

  for (const line of lines) {
    let trimmed = line.trim();
    if (!trimmed) {
      if (cleaned.length > 0 && cleaned[cleaned.length - 1] !== '') {
        cleaned.push('');
      }
      continue;
    }

    // Hapus baris yang persis merupakan label UI bawaan Google Lens
    if (LENS_UI_EXACT_LINES.has(trimmed.toLowerCase())) {
      continue;
    }

    // Hapus gabungan tombol aksi Lens dalam 1 baris
    if (
      /^(?:(?:select all|listen|translate|search|copy text|copy|pilih semua|dengarkan|terjemahkan|telusuri)\s*){2,}$/i.test(
        trimmed
      )
    ) {
      continue;
    }

    // Bersihkan kemunculan tombol UI di awal/akhir baris jika menempel
    trimmed = trimmed
      .replace(/^(?:Select all|Listen|Translate|Search)\s+(?=[A-Za-z0-9"'(])/gi, '')
      .replace(/\s+(?:Select all|Listen|Translate|Search)$/gi, '')
      .trim();

    if (!trimmed || LENS_UI_EXACT_LINES.has(trimmed.toLowerCase())) {
      continue;
    }

    // Hindari duplikasi persis berurutan
    if (cleaned.length > 0 && cleaned[cleaned.length - 1] === trimmed) {
      continue;
    }

    cleaned.push(trimmed);
  }

  return cleaned.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ============================================================================
// PLAYWRIGHT / GOOGLE LENS DESKTOP DOM AUTOMATION
// ============================================================================
async function findVisibleInFrames(page, locatorFactory) {
  const scopes = [page, ...page.frames()];
  for (const scope of scopes) {
    try {
      const list = locatorFactory(scope);
      const count = Math.min(await list.count(), 25);
      for (let i = 0; i < count; i++) {
        const loc = list.nth(i);
        if (await loc.isVisible().catch(() => false)) {
          return { scope, locator: loc };
        }
      }
    } catch {
      // Ignore detached frames during navigation
    }
  }
  return null;
}

async function findAttachedFileInput(page) {
  const scopes = [page, ...page.frames()];
  for (const scope of scopes) {
    try {
      const fileInputs = scope.locator('input[type="file"]');
      const count = await fileInputs.count().catch(() => 0);
      if (count > 0) {
        return fileInputs.first();
      }
    } catch {
      // Ignore frame during navigation
    }
  }
  return null;
}

async function dismissGoogleConsentIfPresent(page) {
  const consentBtn = await findVisibleInFrames(page, (scope) =>
    scope.locator('button, [role="button"]').filter({
      hasText: /^\s*(accept all|reject all|i agree|terima semua|tolak semua|saya setuju)\s*$/i,
    })
  );
  if (consentBtn) {
    await consentBtn.locator.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1000);
  }
}

async function submitAttachedImageAndWaitSearch(page) {
  // Jika upload langsung me-redirect ke /search, langsung lanjut
  if (/\/search\b/i.test(page.url())) {
    return;
  }

  // 1. Tunggu sebentar (1 - 1.5s+) hingga chip lampiran gambar muncul
  const chipLocatorFactory = (scope) =>
    scope.getByText(/hapus lampiran file|remove file attachment|gambar ditambahkan|image added/i);

  await page.waitForTimeout(1200);
  for (let i = 0; i < 6; i++) {
    if (/\/search\b/i.test(page.url())) return;
    const chip = await findVisibleInFrames(page, chipLocatorFactory);
    if (chip) {
      ui.sub('Lampiran gambar terdeteksi di kotak pencarian, mengirim pencarian...');
      break;
    }
    await page.waitForTimeout(300);
  }

  // 2. Kirim pencarian secara eksplisit: klik tombol kirim/telusuri aktif & tekan Enter
  const submitBtn = await findVisibleInFrames(page, (scope) =>
    scope
      .locator(
        'button[type="submit"], [aria-label*="Telusuri" i], [aria-label*="Search" i], [aria-label*="Kirim" i], [aria-label*="Submit" i]'
      )
      .filter({
        hasNotText: /berdasarkan gambar|by image|suara|voice|hapus|remove|tutup|close/i,
      })
  );

  let clickedSubmit = false;
  if (submitBtn) {
    const meta = await submitBtn.locator
      .evaluate((el) => ({
        label: `${el.getAttribute('aria-label') || ''} ${el.textContent || ''}`.trim(),
        disabled: el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true',
      }))
      .catch(() => ({ label: '', disabled: true }));

    if (
      !meta.disabled &&
      !/berdasarkan gambar|by image|suara|voice|hapus|remove|tutup|close/i.test(meta.label)
    ) {
      await submitBtn.locator.click({ timeout: 5000 }).catch(() => {});
      clickedSubmit = true;
    }
  }

  await page.waitForTimeout(500);

  // Jika belum mulai navigasi ke /search, tekan Enter secara eksplisit
  if (!/\/search\b/i.test(page.url())) {
    const inputBox = await findVisibleInFrames(page, (scope) =>
      scope.locator('textarea, input[type="text"], [role="combobox"], [contenteditable="true"]')
    );
    if (inputBox) {
      await inputBox.locator.focus().catch(() => {});
      await inputBox.locator.press('Enter').catch(async () => {
        await page.keyboard.press('Enter').catch(() => {});
      });
    } else if (!clickedSubmit) {
      await page.keyboard.press('Enter').catch(() => {});
    }
  }

  // 3. Tunggu maksimal 15 detik hingga URL berpindah ke halaman hasil pencarian (/search)
  const deadline = Date.now() + 15000;
  let retriedEnter = false;

  while (Date.now() < deadline) {
    if (/\/search\b/i.test(page.url())) {
      ui.sub(`Berhasil masuk ke halaman hasil pencarian: ${page.url().slice(0, 72)}`);
      return;
    }

    const blocked = await page
      .getByText(/unusual traffic|captcha|not a robot|bukan robot/i)
      .first()
      .isVisible()
      .catch(() => false);
    if (blocked) {
      throw new Error('Google menampilkan verifikasi CAPTCHA / unusual traffic.');
    }

    if (!retriedEnter && deadline - Date.now() < 9000) {
      retriedEnter = true;
      await page.keyboard.press('Enter').catch(() => {});
    }

    await page.waitForTimeout(500);
  }

  throw new Error(
    `Halaman tidak berpindah ke hasil pencarian Lens (/search) dalam 15 detik (URL saat ini: ${page.url()}).`
  );
}

async function openLensDesktopAndUpload(page, filePath) {
  // 1. Buka https://lens.google.com/ (biasanya otomatis redirect ke https://www.google.com/?olud)
  await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1500);
  await dismissGoogleConsentIfPresent(page);

  const hasAnyUploadNow =
    (await findAttachedFileInput(page)) ||
    (await findVisibleInFrames(page, (scope) =>
      scope.locator('text=/upload a file|unggah file/i')
    ));

  if (!hasAnyUploadNow) {
    const lensIconBtn = await findVisibleInFrames(page, (scope) =>
      scope.locator(
        '[aria-label*="Search by image" i], [aria-label*="Telusuri berdasarkan gambar" i], [aria-label*="Google Lens" i], [data-tooltip*="image" i]'
      )
    );
    if (lensIconBtn) {
      await lensIconBtn.locator.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(1200);
    } else if (!/olud/i.test(page.url())) {
      await page.goto(LENS_FALLBACK_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(1500);
      await dismissGoogleConsentIfPresent(page);
    }
  }

  let uploaded = false;

  // 2. Cek apakah input[type="file"] sudah langsung terpasang di DOM
  for (let w = 0; w < 6; w++) {
    const directInput = await findAttachedFileInput(page);
    if (directInput) {
      await directInput.setInputFiles(filePath);
      uploaded = true;
      break;
    }
    await page.waitForTimeout(400);
  }

  // 3. Jika input[type="file"] belum terpasang, klik "Upload a file" / "Unggah file" + waitForEvent('filechooser')
  if (!uploaded) {
    const uploadBtn = await findVisibleInFrames(page, (scope) =>
      scope.locator('text=/upload a file|unggah file/i')
    );

    if (uploadBtn) {
      const fileChooserPromise = page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null);
      await uploadBtn.locator.click({ timeout: 5000 }).catch(async () => {
        await uploadBtn.locator.evaluate((el) => el.click());
      });

      const fileChooser = await fileChooserPromise;
      if (fileChooser) {
        await fileChooser.setFiles(filePath);
        uploaded = true;
      } else {
        const mountedInput = await findAttachedFileInput(page);
        if (mountedInput) {
          await mountedInput.setInputFiles(filePath);
          uploaded = true;
        }
      }
    }
  }

  // 4. Upaya terakhir: klik ikon kamera Lens lalu tangkap filechooser / input[type="file"]
  if (!uploaded) {
    const lensCameraBtn = await findVisibleInFrames(page, (scope) =>
      scope.locator(
        '[aria-label*="Search by image" i], [aria-label*="Telusuri berdasarkan gambar" i], [aria-label*="Google Lens" i]'
      )
    );
    if (lensCameraBtn) {
      await lensCameraBtn.locator.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(1000);

      const retryUploadBtn = await findVisibleInFrames(page, (scope) =>
        scope.locator('text=/upload a file|unggah file/i')
      );
      if (retryUploadBtn) {
        const fileChooserPromise = page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null);
        await retryUploadBtn.locator.click({ timeout: 5000 }).catch(() => {});
        const fileChooser = await fileChooserPromise;
        if (fileChooser) {
          await fileChooser.setFiles(filePath);
          uploaded = true;
        }
      }
    }
  }

  if (!uploaded) {
    await page.setInputFiles('input[type="file"]', filePath, { timeout: 10000 });
  }

  // 5. Submit eksplisit setelah upload & pastikan URL pindah ke /search
  await submitAttachedImageAndWaitSearch(page);
}

async function activateTextModeAndExtractDom(page) {
  if (!/\/search\b/i.test(page.url())) {
    throw new Error(`Bukan halaman hasil pencarian Lens (${page.url()}).`);
  }

  // 1. Tunggu tab "Text" / "Teks" muncul pada halaman hasil Lens (/search)
  let textTabFound = null;
  for (let w = 0; w < 25; w++) {
    const blocked = await page
      .getByText(/unusual traffic|captcha|not a robot|bukan robot/i)
      .first()
      .isVisible()
      .catch(() => false);
    if (blocked) {
      throw new Error('Google menampilkan verifikasi CAPTCHA / unusual traffic.');
    }

    textTabFound = await findVisibleInFrames(page, (scope) =>
      scope.locator('[role="tab"], button, a, [role="button"], [role="radio"]').filter({
        hasText: /^\s*(text|teks)\s*$/i,
      })
    );
    if (textTabFound) break;

    await page.waitForTimeout(800);
  }

  if (!textTabFound) {
    throw new Error('Tab "Text / Teks" tidak ditemukan di halaman hasil Google Lens.');
  }

  // 2. Pastikan tab Text / Teks benar-benar diklik dan aktif
  for (let attempt = 0; attempt < 5; attempt++) {
    const selected = await textTabFound.locator
      .evaluate(
        (el) =>
          el.getAttribute('aria-selected') === 'true' ||
          el.getAttribute('aria-pressed') === 'true' ||
          el.getAttribute('aria-checked') === 'true'
      )
      .catch(() => false);

    if (selected) break;

    await textTabFound.locator.click({ timeout: 5000 }).catch(async () => {
      await textTabFound.locator.evaluate((el) => el.click());
    });
    await page.waitForTimeout(1500);
  }

  // Tunggu panel/tombol mode Text ("Select all" / "Pilih semua" / "Listen" / "Translate") muncul
  for (let w = 0; w < 15; w++) {
    const hasActionBtn = await findVisibleInFrames(page, (scope) =>
      scope.locator('button, [role="button"]').filter({
        hasText: /^\s*(select all|pilih semua|listen|dengarkan|translate|terjemahkan)\s*$/i,
      })
    );
    if (hasActionBtn) {
      await page.waitForTimeout(700);
      break;
    }
    await page.waitForTimeout(600);
  }

  // 3. Klik tombol "Select all" / "Pilih semua" agar Google Lens membuka side panel berisi teks OCR terseleksi
  const selectAllBtn = await findVisibleInFrames(page, (scope) =>
    scope.locator('button, [role="button"]').filter({
      hasText: /^\s*(select all|pilih semua)\s*$/i,
    })
  );
  if (selectAllBtn) {
    await selectAllBtn.locator.click({ timeout: 5000 }).catch(async () => {
      await selectAllBtn.locator.evaluate((el) => el.click());
    });
    await page.waitForTimeout(1600);
  }

  // 4. Ekstraksi teks khusus dari panel hasil OCR (tanpa fallback document.body.innerText)
  const scopes = [page, ...page.frames()];
  const collected = [];

  for (const scope of scopes) {
    try {
      const text = await scope.evaluate(() => {
        const isHidden = (el) => {
          if (!el) return true;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return true;
          }
          const rect = el.getBoundingClientRect();
          return rect.width === 0 && rect.height === 0;
        };

        const uiNoiseExact = new Set([
          'select all',
          'listen',
          'translate',
          'search',
          'pilih semua',
          'dengarkan',
          'terjemahkan',
          'telusuri',
          'copy text',
          'copy',
          'salin teks',
          'salin',
          'text',
          'teks',
          'homework',
          'sign in',
          'masuk',
        ]);

        const excludedAncestors =
          'header, nav, footer, form, [role="search"], [role="combobox"], [role="tablist"], button, [role="button"]';

        // Prioritas A: Side panel OCR yang terbuka setelah klik "Select all" / "Pilih semua"
        // (biasanya berada di [role="complementary"], [role="dialog"], atau panel dengan tombol Copy/Salin)
        const sidePanels = Array.from(
          document.querySelectorAll('[role="complementary"], [role="dialog"], [aria-label*="text" i], [aria-label*="teks" i]')
        ).filter((panel) => !isHidden(panel) && !panel.closest(excludedAncestors));

        for (const panel of sidePanels) {
          const nodes = Array.from(
            panel.querySelectorAll('[data-text], [dir="auto"], p, div, span')
          ).filter((el) => {
            if (isHidden(el) || el.closest(excludedAncestors)) return false;
            const t = (el.getAttribute('data-text') || el.innerText || '').trim();
            return Boolean(t) && !uiNoiseExact.has(t.toLowerCase());
          });

          const leafNodes = nodes.filter((el) => !nodes.some((other) => other !== el && el.contains(other)));
          if (leafNodes.length > 0) {
            const panelText = leafNodes
              .map((el) => (el.getAttribute('data-text') || el.innerText || '').trim())
              .filter(Boolean)
              .join('\n');
            if (panelText.trim()) return panelText;
          }
        }

        // Prioritas B: Node teks OCR Google Lens di dalam area hasil ([role="main"] / overlay teks)
        const ocrNodes = Array.from(
          document.querySelectorAll(
            '[data-text], [role="main"] [dir="auto"], [data-ved] [dir="auto"], [role="region"] [dir="auto"], [aria-label][role="textbox"], [contenteditable="true"]'
          )
        ).filter((el) => {
          if (isHidden(el)) return false;
          if (el.closest(excludedAncestors)) return false;
          // Abaikan kartu link hasil "Visual matches"
          if (el.closest('a[href]')) return false;
          const t = (el.getAttribute('data-text') || el.innerText || '').trim();
          if (!t) return false;
          return !uiNoiseExact.has(t.toLowerCase());
        });

        const leafOcrNodes = ocrNodes.filter(
          (el) => !ocrNodes.some((other) => other !== el && el.contains(other))
        );

        if (leafOcrNodes.length > 0) {
          return leafOcrNodes
            .map((el) => (el.getAttribute('data-text') || el.innerText || '').trim())
            .filter(Boolean)
            .join('\n');
        }

        return '';
      });

      if (text && text.trim()) {
        collected.push(text.trim());
      }
    } catch {
      // Ignore cross-origin or navigating frame
    }
  }

  return cleanLensText(collected.join('\n'));
}

async function processSingleImage(page, filePath) {
  await openLensDesktopAndUpload(page, filePath);
  return await activateTextModeAndExtractDom(page);
}

// ============================================================================
// EXPORTABLE MAIN ENTRYPOINT
// ============================================================================
export async function runLensOcr(options = {}) {
  const importCookiesOnly = Boolean(options.importCookies);
  const headless = typeof options.headless === 'boolean' ? options.headless : true;

  const rootDir = process.cwd();
  const inputDir = path.resolve(rootDir, options.inputDir || 'input-komik');
  const outputDir = path.resolve(rootDir, options.outputDir || 'output-komik');
  const profileDir = path.resolve(rootDir, options.profileDir || path.join('profiles', 'lens-session'));
  const cookiesPath = path.resolve(rootDir, options.cookiesPath || 'cookies.json');
  const errorScreenshotPath = path.resolve(rootDir, options.errorScreenshotPath || 'last-error-lens.png');
  const progressPath = path.join(outputDir, 'progress.json');
  const mergedPath = path.join(outputDir, 'semua-teks.txt');

  ui.banner();
  ensureDirectories(inputDir, outputDir, profileDir);

  const executablePath = resolveChromiumExecutable();
  const { device, contextOptions } = buildDesktopContextConfig(executablePath, {
    locale: options.locale || 'id-ID',
  });

  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-zygote',
    '--disable-blink-features=AutomationControlled',
    '--disable-popup-blocking',
    `--lang=${device.locale}`,
    `--window-size=${DESKTOP_VIEWPORT.width},${DESKTOP_VIEWPORT.height}`,
  ];

  // Mode --import-cookies: impor ./cookies.json ke persistent context dalam mode headless (tanpa XServer/GUI)
  if (importCookiesOnly) {
    if (!fs.existsSync(cookiesPath)) {
      ui.warn(`File ${cookiesPath} tidak ditemukan. Letakkan file cookies.json di folder proyek terlebih dahulu.`);
      return { imported: 0, cookiesPath, profileDir };
    }

    ui.step('COOKIES', `Mengimpor cookie dari ${path.basename(cookiesPath)} secara headless...`);
    const context = await chromium.launchPersistentContext(profileDir, {
      executablePath,
      headless: true,
      args: launchArgs,
      ...contextOptions,
    });
    await device.applyStealth(context);

    try {
      const count = await applyCookiesIfExists(context, cookiesPath);
      const page = context.pages()[0] || (await context.newPage());
      page.setDefaultTimeout(30000);
      await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      ui.ok(`Berhasil mengimpor ${count} cookie ke profil persisten ./profiles/lens-session.`);
      return { imported: count, cookiesPath, profileDir };
    } finally {
      await context.close().catch(() => {});
    }
  }

  // Mode OCR Komik
  const imageFiles = listInputImages(inputDir);
  if (imageFiles.length === 0) {
    ui.warn(`Tidak ada gambar (.jpg/.jpeg/.png/.webp) di ${inputDir}.`);
    return {
      total: 0,
      processed: 0,
      skipped: 0,
      failed: 0,
      outputDir,
      mergedPath,
    };
  }

  const progress = loadProgress(progressPath);
  progress.total = imageFiles.length;
  saveProgress(progressPath, progress);

  const pendingFiles = imageFiles.filter((fileName, idx) => {
    const rec = progress.completed[fileName];
    const pageFile = rec?.pageFile || formatPageFilename(idx + 1, imageFiles.length);
    return !(rec && fs.existsSync(path.join(outputDir, pageFile)));
  });

  ui.step(
    'INIT',
    `Ditemukan ${imageFiles.length} gambar di ./input-komik (${imageFiles.length - pendingFiles.length} sudah selesai / resume, ${pendingFiles.length} diproses).`
  );

  if (pendingFiles.length === 0) {
    const mergedCount = rebuildMergedOutput(outputDir, mergedPath, imageFiles, progress);
    ui.ok(`Semua ${mergedCount} halaman sudah selesai sebelumnya. Gabungan diperbarui: ${mergedPath}`);
    return {
      total: imageFiles.length,
      processed: 0,
      skipped: imageFiles.length,
      failed: 0,
      outputDir,
      mergedPath,
    };
  }

  const context = await chromium.launchPersistentContext(profileDir, {
    executablePath,
    headless,
    args: launchArgs,
    ...contextOptions,
  });
  await device.applyStealth(context);

  const cleanup = async () => {
    await context.close().catch(() => {});
  };

  const sigintHandler = async () => {
    ui.warn('\nDihentikan oleh pengguna (SIGINT). Menyimpan progres & menutup browser...');
    saveProgress(progressPath, progress);
    await cleanup();
    process.exit(130);
  };
  process.once('SIGINT', sigintHandler);

  let processed = 0;
  let skipped = 0;
  let failed = 0;

  try {
    // Muat ./cookies.json ke context.addCookies() sebelum membuka https://lens.google.com/ (jika ada)
    await applyCookiesIfExists(context, cookiesPath);

    const page = context.pages()[0] || (await context.newPage());
    page.setDefaultTimeout(30000);

    let processedInRun = 0;

    for (let i = 0; i < imageFiles.length; i++) {
      const fileName = imageFiles[i];
      const pageNumber = i + 1;
      const pageFile = formatPageFilename(pageNumber, imageFiles.length);
      const pageOutPath = path.join(outputDir, pageFile);
      const imagePath = path.join(inputDir, fileName);

      // Cek checkpoint resume
      const existing = progress.completed[fileName];
      if (existing && fs.existsSync(path.join(outputDir, existing.pageFile || pageFile))) {
        skipped += 1;
        ui.sub(`[${pageNumber}/${imageFiles.length}] Skip (resume): ${fileName}`);
        continue;
      }

      if (processedInRun > 0) {
        const delayMs = randomDelayMs(3000, 6000);
        ui.sub(`Jeda ${(delayMs / 1000).toFixed(1)}s sebelum halaman berikutnya...`);
        await sleep(delayMs);
      }
      processedInRun += 1;

      ui.step(`${pageNumber}/${imageFiles.length}`, `Memproses ${fileName} via Google Lens (Desktop)...`);

      let lastErr = null;
      let extractedText = null;

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        try {
          if (attempt > 0) {
            ui.warn(`Retry ${attempt}/${MAX_RETRIES} untuk ${fileName}...`);
            await sleep(2000);
          }
          extractedText = await processSingleImage(page, imagePath);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          ui.warn(`Percobaan ${attempt + 1} gagal (${fileName}): ${err.message}`);
          // Simpan screenshot sebelum retry agar penyebab kegagalan langsung terlihat
          try {
            await page.screenshot({ path: errorScreenshotPath, fullPage: true });
            ui.sub(`Screenshot error disimpan: ${path.basename(errorScreenshotPath)}`);
          } catch {
            // Ignore screenshot failure
          }
        }
      }

      if (lastErr) {
        failed += 1;
        progress.failed[fileName] = {
          pageNumber,
          error: lastErr.message,
          failedAt: new Date().toISOString(),
        };
        saveProgress(progressPath, progress);
        ui.fail(`Gagal (${fileName}): ${lastErr.message} | Screenshot: ${path.basename(errorScreenshotPath)}`);
        continue;
      }

      fs.writeFileSync(pageOutPath, `${extractedText || ''}\n`, 'utf8');
      delete progress.failed[fileName];
      progress.completed[fileName] = {
        pageNumber,
        pageFile,
        length: (extractedText || '').length,
        completedAt: new Date().toISOString(),
      };
      saveProgress(progressPath, progress);
      rebuildMergedOutput(outputDir, mergedPath, imageFiles, progress);

      processed += 1;
      ui.ok(`Selesai -> ${pageFile} (${(extractedText || '').length} karakter)`);
    }

    const mergedCount = rebuildMergedOutput(outputDir, mergedPath, imageFiles, progress);
    ui.ok(`Selesai: ${processed} diproses, ${skipped} resume-skip, ${failed} gagal. Total di semua-teks.txt: ${mergedCount} halaman.`);

    return {
      total: imageFiles.length,
      processed,
      skipped,
      failed,
      outputDir,
      mergedPath,
    };
  } finally {
    process.removeListener('SIGINT', sigintHandler);
    await cleanup();
  }
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const args = process.argv.slice(2);
  const hasImportFlag = args.some((a) => a === '--import-cookies' || a.startsWith('--import-cookies='));
  const customCookieArg = args.find((a) => a.startsWith('--import-cookies='))?.split('=')[1];
  const hasLegacyLoginFlag = args.includes('--login');

  runLensOcr({
    importCookies: hasImportFlag || hasLegacyLoginFlag,
    ...(customCookieArg ? { cookiesPath: customCookieArg } : {}),
  }).catch((err) => {
    ui.fail(err.message);
    process.exitCode = 1;
  });
}
