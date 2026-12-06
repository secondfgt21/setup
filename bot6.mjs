/**
 * Google Lens Comic OCR Bot (Termux Headless Desktop & Desktop Playwright Core)
 *
 * Fitur:
 * - Emulasi Browser Desktop (Linux x86_64, 1280x800, isMobile: false) via device-profile.mjs
 * - Login tanpa GUI via ./cookies.json (headless: true + context.addCookies) & --import-cookies
 * - Persistent session di ./profiles/lens-session
 * - Natural sort gambar di ./input-komik (gambar-1.jpg .. gambar 50.jpg)
 * - Alur upload Google Lens desktop: input[type="file"] + fallback filechooser ("Upload a file" / "Unggah file")
 * - Ekstraksi teks OCR dari DOM & clipboard context (tombol Pilih teks / Salin teks) + pembersihan UI Lens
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

const LENS_URL = 'https://www.google.com/?olud';
const LENS_FALLBACK_URL = 'https://www.google.com/imghp?hl=id';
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
  'select text',
  'listen',
  'translate',
  'search',
  'all',
  'images',
  'videos',
  'video',
  'shopping',
  'news',
  'more',
  'pilih semua',
  'pilih teks',
  'dengarkan',
  'terjemahkan',
  'telusuri',
  'semua',
  'gambar',
  'belanja',
  'berita',
  'lainnya',
  'copy text',
  'copy',
  'salin teks',
  'salin',
  'text',
  'teks',
  'homework',
  'ai overview',
  'ringkasan ai',
  'visual matches',
  'kecocokan visual',
  'about this image',
  'tentang gambar ini',
  'add to your search',
  'tambahkan ke pencarian anda',
  'related searches',
  'penelusuran terkait',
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
function isBlockedGoogleFrame(scope) {
  try {
    if (!scope || typeof scope.url !== 'function') return false;
    const url = String(scope.url() || '').toLowerCase();
    return (
      url.includes('ogs.google.com') ||
      url.includes('accounts.google.com') ||
      url.includes('consent.google.com')
    );
  } catch {
    return false;
  }
}

function getOcrScopes(page) {
  return [page, ...page.frames().filter((frame) => !isBlockedGoogleFrame(frame))];
}

async function findVisibleInFrames(page, locatorFactory, { includeBlocked = false } = {}) {
  const scopes = includeBlocked ? [page, ...page.frames()] : getOcrScopes(page);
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

async function dismissGoogleConsentIfPresent(page) {
  const consentBtn = await findVisibleInFrames(
    page,
    (scope) =>
      scope.locator('button, [role="button"]').filter({
        hasText: /^\s*(accept all|reject all|i agree|terima semua|tolak semua|saya setuju)\s*$/i,
      }),
    { includeBlocked: true }
  );
  if (consentBtn) {
    await consentBtn.locator.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1000);
  }
}

const LENS_PANEL_TITLE_RE =
  /telusuri gambar apa pun dengan google lens|search any image with google lens/i;
const LENS_UPLOAD_BTN_RE = /upload a file|upload file|unggah file/i;

async function isLensPanelVisible(page) {
  const titleVisible = await findVisibleInFrames(page, (scope) =>
    scope.getByText(LENS_PANEL_TITLE_RE)
  );
  if (titleVisible) return true;

  const uploadVisible = await findVisibleInFrames(page, (scope) =>
    scope.getByText(LENS_UPLOAD_BTN_RE)
  );
  return Boolean(uploadVisible);
}

async function findAttachedLensFileInput(page) {
  // Elemen <input type="file"> Google Lens disembunyikan secara CSS, cukup cek attached (count > 0) tanpa isVisible()
  const scopes = [page, ...page.frames()];
  for (const scope of scopes) {
    try {
      const encoded = scope.locator('input[type="file"][name="encoded_image"]');
      if ((await encoded.count().catch(() => 0)) > 0) {
        return encoded.last();
      }
    } catch {
      // Ignore frame during navigation
    }
  }
  for (const scope of scopes) {
    try {
      const generic = scope.locator('input[type="file"]');
      if ((await generic.count().catch(() => 0)) > 0) {
        return generic.last();
      }
    } catch {
      // Ignore frame during navigation
    }
  }
  return null;
}

async function clickLensCameraIcon(page) {
  // Prioritas 1: Selector aria-label / data-tooltip sesuai Google Indonesia & Inggris
  const primaryCam = await findVisibleInFrames(page, (scope) =>
    scope.locator(
      '[aria-label*="dengan gambar" i], [aria-label*="by image" i], [aria-label*="Google Lens" i], [data-tooltip*="gambar" i], [data-tooltip*="image" i]'
    )
  );
  if (primaryCam) {
    await primaryCam.locator.click({ timeout: 5000 }).catch(async () => {
      await primaryCam.locator.evaluate((el) => el.click());
    });
    return true;
  }

  // Prioritas 2: Cari ikon mikrofon, lalu klik tombol [role="button"] tepat di sebelahnya
  const micIcon = await findVisibleInFrames(page, (scope) =>
    scope.locator('[aria-label*="suara" i], [aria-label*="voice" i]')
  );
  if (micIcon) {
    const nextBtn = micIcon.scope
      .locator('[aria-label*="suara" i], [aria-label*="voice" i]')
      .first()
      .locator('xpath=following-sibling::*[@role="button"][1] | following::*[@role="button"][1]');
    if ((await nextBtn.count().catch(() => 0)) > 0 && (await nextBtn.first().isVisible().catch(() => false))) {
      await nextBtn.first().click({ timeout: 5000 }).catch(async () => {
        await nextBtn.first().evaluate((el) => el.click());
      });
      return true;
    }

    const micBox = await micIcon.locator.boundingBox().catch(() => null);
    if (micBox) {
      await page.mouse.click(micBox.x + micBox.width + 20, micBox.y + micBox.height / 2);
      return true;
    }
  }

  // Prioritas 3: Ambil bounding box kotak pencarian dan klik koordinat ikon kamera di sisi paling kanan
  const searchBox = await findVisibleInFrames(page, (scope) =>
    scope.locator('textarea[name="q"], input[name="q"]')
  );
  if (searchBox) {
    const box = await searchBox.locator.boundingBox().catch(() => null);
    if (box && box.width > 40 && box.height > 10) {
      await page.mouse.click(box.x + box.width - 24, box.y + box.height / 2);
      return true;
    }
  }

  return false;
}

async function findLensUploadButton(page) {
  // Cari tombol/link upload yang benar-benar terlihat di panel Lens
  const exactBtn = await findVisibleInFrames(page, (scope) =>
    scope.locator('span, a, button, [role="button"]').filter({
      hasText: /^\s*(?:upload a file|upload file|unggah file)\s*$/i,
    })
  );
  if (exactBtn) return exactBtn;

  return await findVisibleInFrames(page, (scope) =>
    scope.getByText(LENS_UPLOAD_BTN_RE)
  );
}

async function openLensDesktopAndUpload(page, filePath) {
  // 1. Buka https://www.google.com/?olud sebagai URL utama (langsung membuka dropzone Google Lens Desktop)
  await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1500);
  await dismissGoogleConsentIfPresent(page);

  let panelOpen = await isLensPanelVisible(page);
  let attachedInput = await findAttachedLensFileInput(page);

  // Tunggu sebentar jika panel ?olud masih hidrasi
  if (!panelOpen && !attachedInput) {
    for (let w = 0; w < 5; w++) {
      panelOpen = await isLensPanelVisible(page);
      attachedInput = await findAttachedLensFileInput(page);
      if (panelOpen || attachedInput) break;
      await page.waitForTimeout(400);
    }
  }

  // 2. Fallback: jika setelah ?olud panel upload belum muncul, coba klik ikon kamera atau buka imghp?hl=id lalu klik ikon kamera
  if (!panelOpen) {
    ui.sub('Panel ?olud belum terlihat, mencoba klik ikon kamera Google Lens...');
    await clickLensCameraIcon(page);
    for (let w = 0; w < 8; w++) {
      if (await isLensPanelVisible(page)) {
        panelOpen = true;
        break;
      }
      await page.waitForTimeout(400);
    }
  }

  if (!panelOpen && !(await findAttachedLensFileInput(page))) {
    ui.sub(`Fallback ke ${LENS_FALLBACK_URL} & membuka panel Google Lens...`);
    await page.goto(LENS_FALLBACK_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(1500);
    await dismissGoogleConsentIfPresent(page);

    panelOpen = await isLensPanelVisible(page);
    if (!panelOpen) {
      for (let attempt = 0; attempt < 2; attempt++) {
        await clickLensCameraIcon(page);
        for (let w = 0; w < 10; w++) {
          if (await isLensPanelVisible(page)) {
            panelOpen = true;
            break;
          }
          await page.waitForTimeout(400);
        }
        if (panelOpen) break;
      }
    }
  }

  // 3. Begitu panel terbuka / input[type="file"] terpasang di DOM (meskipun tersembunyi CSS), langsung setInputFiles
  let uploaded = false;
  attachedInput = await findAttachedLensFileInput(page);

  if (attachedInput) {
    ui.sub('Mengunggah gambar langsung ke elemen input[type="file"] Google Lens...');
    await attachedInput.setInputFiles(filePath);
    uploaded = true;
  } else {
    const uploadBtn = await findLensUploadButton(page);
    if (!panelOpen && !uploadBtn) {
      throw new Error(
        'Panel upload Google Lens ("Telusuri gambar apa pun dengan Google Lens") tidak terbuka.'
      );
    }

    if (uploadBtn) {
      ui.sub('Mengunggah gambar via filechooser tombol upload Google Lens...');
      const [fileChooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout: 10000 }).catch(() => null),
        uploadBtn.locator.click({ timeout: 5000 }).catch(async () => {
          await uploadBtn.locator.evaluate((el) => el.click());
        }),
      ]);

      if (fileChooser) {
        await fileChooser.setFiles(filePath);
        uploaded = true;
      } else {
        for (let w = 0; w < 8; w++) {
          const mountedInput = await findAttachedLensFileInput(page);
          if (mountedInput) {
            await mountedInput.setInputFiles(filePath);
            uploaded = true;
            break;
          }
          await page.waitForTimeout(350);
        }
      }
    }
  }

  if (!uploaded) {
    throw new Error('Gagal menemukan input[type="file"] atau memicu filechooser pada panel Google Lens.');
  }

  // 4. Tunggu maksimal 20 detik hingga Google otomatis mengunggah & mengarahkan URL ke /search
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (/\/search\b/i.test(page.url())) {
      ui.sub(`Berhasil masuk ke halaman hasil Lens: ${page.url().slice(0, 72)}`);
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

    await page.waitForTimeout(500);
  }

  throw new Error(
    `URL tidak berpindah ke halaman hasil Lens (/search) dalam 20 detik setelah upload (URL saat ini: ${page.url()}).`
  );
}

async function clickPreviewTextActionButton(page) {
  // Prioritas 1: Selector label tombol aksi teks ("Pilih teks" / "Select text" lalu fallback "teks" / "text")
  // di dalam area atas halaman / kotak pratinjau gambar (melewati iframe ogs/accounts/consent)
  const labelSelectors = [
    '[aria-label*="Pilih teks" i], [aria-label*="Select text" i], [data-tooltip*="Pilih teks" i], [data-tooltip*="Select text" i]',
    '[aria-label*="teks" i], [aria-label*="text" i], [data-tooltip*="teks" i], [data-tooltip*="text" i]',
  ];

  const scopes = getOcrScopes(page);
  for (const selector of labelSelectors) {
    for (const scope of scopes) {
      try {
        const list = scope.locator(selector);
        const count = Math.min(await list.count(), 30);
        for (let i = 0; i < count; i++) {
          const loc = list.nth(i);
          const visible = await loc.isVisible().catch(() => false);
          if (!visible) continue;

          const ok = await loc
            .evaluate((el) => {
              const tag = el.tagName.toLowerCase();
              if (tag === 'input' || tag === 'textarea') return false;
              const role = (el.getAttribute('role') || '').toLowerCase();
              if (role === 'textbox' || role === 'combobox' || role === 'tab') return false;
              if (tag !== 'button' && role !== 'button') return false;
              if (el.closest('header, nav, form[role="search"], [role="search"], [role="menu"]')) {
                return false;
              }
              const rect = el.getBoundingClientRect();
              if (rect.top < 40 || rect.top >= 340 || rect.width < 14 || rect.height < 14) {
                return false;
              }
              const label = (
                el.getAttribute('aria-label') ||
                el.getAttribute('data-tooltip') ||
                el.innerText ||
                ''
              ).toLowerCase();
              if (
                /terjemahkan|translate|suara|voice|dengan gambar|by image|kirim masukan|feedback|telusuri|search|google apps|aplikasi google|alt text|clear|hapus|edit|ubah/.test(
                  label
                )
              ) {
                return false;
              }
              return true;
            })
            .catch(() => false);
          if (!ok) continue;

          await loc.click({ timeout: 5000 }).catch(async () => {
            await loc.evaluate((el) => el.click());
          });
          ui.sub('Tombol "Pilih teks / Select text" pada pratinjau gambar diklik via aria-label.');
          return true;
        }
      } catch {
        // Ignore detached frames
      }
    }
  }

  // Prioritas 2: Cari elemen gambar pratinjau utama di bagian atas halaman (width/height > 80px, top < 350),
  // lalu cari tombol ikon di dekat sudut kanan bawah atau di dalam wrapper/parent gambar tersebut.
  const previewPoint = await page
    .evaluate(() => {
      const isVisible = (el) => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width >= 10 && rect.height >= 10;
      };

      // 1. Cari gambar pratinjau utama di area atas (width > 80, height > 80, top < 350)
      const topImages = Array.from(document.querySelectorAll('img'))
        .filter((img) => {
          if (!isVisible(img)) return false;
          const r = img.getBoundingClientRect();
          return (
            r.top < 350 &&
            r.width > 80 &&
            r.height > 80 &&
            !img.closest('header, nav, [role="menu"]')
          );
        })
        .sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return rb.width * rb.height - ra.width * ra.height;
        });

      const previewImg = topImages[0] || null;
      const previewRect = previewImg ? previewImg.getBoundingClientRect() : null;
      const imgBox = previewRect
        ? {
            x: previewRect.left,
            y: previewRect.top,
            width: previewRect.width,
            height: previewRect.height,
            left: previewRect.left,
            top: previewRect.top,
            right: previewRect.right,
            bottom: previewRect.bottom,
          }
        : null;

      // Kumpulkan wrapper/parent dari previewImg (maks 5 level yang tidak selebar seluruh layar)
      const imgWrappers = [];
      if (previewImg) {
        let cur = previewImg.parentElement;
        for (let depth = 0; depth < 5 && cur && cur !== document.body; depth++) {
          const wr = cur.getBoundingClientRect();
          if (wr.width < window.innerWidth * 0.9 && wr.height < window.innerHeight * 0.85) {
            imgWrappers.push(cur);
          }
          cur = cur.parentElement;
        }
      }

      const excludedLabelRe =
        /^(semua|all|gambar|images|video|videos|belanja|shopping|berita|news|lainnya|more|sign in|masuk|telusuri|search|close|tutup|menu|google apps|aplikasi google)$/i;

      // 2. Cari semua elemen interaktif berukuran ikon (width <= 64, height <= 64) di area atas (top < 360)
      const iconButtons = Array.from(
        document.querySelectorAll('button, [role="button"], a[role="button"]')
      ).filter((el) => {
        if (!isVisible(el)) return false;
        if ((el.getAttribute('role') || '').toLowerCase() === 'tab') return false;
        if (el.closest('header, nav, form[role="search"], [role="search"], [role="menu"]')) {
          return false;
        }
        const r = el.getBoundingClientRect();
        if (!(r.top < 360 && r.width <= 64 && r.height <= 64)) return false;

        const label = (
          el.getAttribute('aria-label') ||
          el.getAttribute('title') ||
          el.getAttribute('data-tooltip') ||
          el.innerText ||
          ''
        )
          .trim()
          .toLowerCase();
        if (label && excludedLabelRe.test(label)) return false;
        return true;
      });

      if (imgBox) {
        // Kandidat di dekat pojok kanan bawah kotak gambar pratinjau atau di dalam wrapper/parent gambar
        const cornerCandidates = iconButtons
          .filter((el) => {
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const nearBottomRight =
              cx >= imgBox.left + imgBox.width * 0.3 &&
              cx <= imgBox.right + 48 &&
              cy >= imgBox.top + imgBox.height * 0.4 &&
              cy <= imgBox.bottom + 48;
            const inWrapper = imgWrappers.some((w) => w.contains(el));
            return nearBottomRight || (inWrapper && cy >= imgBox.top + imgBox.height * 0.35);
          })
          .map((el) => {
            const r = el.getBoundingClientRect();
            return {
              x: r.left + r.width / 2,
              y: r.top + r.height / 2,
              label: (
                el.getAttribute('aria-label') ||
                el.getAttribute('title') ||
                el.getAttribute('data-tooltip') ||
                el.innerText ||
                ''
              ).trim(),
            };
          })
          // Urutkan dari kiri ke kanan (a.x - b.x): ikon kiri = Pilih teks / OCR, ikon kanan = Terjemahkan
          .sort((a, b) => a.x - b.x);

        if (cornerCandidates.length > 0) {
          // Jika ada 2+ ikon sejajar, ambil yang paling kiri (atau tepat di kiri tombol Terjemahkan)
          const translateIdx = cornerCandidates.findIndex((c) =>
            /terjemahkan|translate/i.test(c.label)
          );
          const target =
            translateIdx > 0 ? cornerCandidates[translateIdx - 1] : cornerCandidates[0];
          return { x: target.x, y: target.y, source: 'corner-icon', label: target.label };
        }

        // Fallback koordinat langsung pada pojok kanan bawah area pratinjau gambar
        return {
          x: imgBox.x + imgBox.width - 52,
          y: imgBox.y + imgBox.height - 20,
          source: 'imgBox-fallback',
          label: '',
        };
      }

      // Prioritas 3: Jika imgBox tidak terdeteksi, cari tombol ikon di sebelah kiri tombol Terjemahkan pada y < 360
      const translateBtn = iconButtons.find((el) =>
        /terjemahkan|translate/i.test(
          el.getAttribute('aria-label') ||
            el.getAttribute('title') ||
            el.getAttribute('data-tooltip') ||
            el.innerText ||
            ''
        )
      );
      if (translateBtn) {
        const trRect = translateBtn.getBoundingClientRect();
        const leftOfTranslate = iconButtons
          .filter((el) => {
            if (el === translateBtn) return false;
            const r = el.getBoundingClientRect();
            return r.right <= trRect.left + 16 && Math.abs(r.top - trRect.top) <= 60;
          })
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          })
          .sort((a, b) => a.x - b.x);

        if (leftOfTranslate.length > 0) {
          const target = leftOfTranslate[0];
          return { x: target.x, y: target.y, source: 'left-of-translate', label: '' };
        }
      }

      return null;
    })
    .catch(() => null);

  if (previewPoint) {
    await page.mouse.click(previewPoint.x, previewPoint.y);
    ui.sub(
      `Tombol Select text di pojok kotak pratinjau diklik (${Math.round(previewPoint.x)}, ${Math.round(previewPoint.y)}) [${previewPoint.source}${previewPoint.label ? `: ${previewPoint.label}` : ''}].`
    );
    return true;
  }

  ui.warn('Tombol Select text di pojok kanan bawah pratinjau gambar tidak ditemukan.');
  return false;
}

async function readClipboardSafely(page) {
  try {
    const clip = await page.evaluate(async () => {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
        return '';
      }
      return await navigator.clipboard.readText();
    });
    return String(clip || '').trim();
  } catch {
    return '';
  }
}

async function activateTextModeAndExtractDom(page) {
  if (!/\/search\b/i.test(page.url())) {
    throw new Error(`Bukan halaman hasil pencarian Lens (${page.url()}).`);
  }

  // 1. Tunggu pratinjau gambar atas atau tab "Semua" / "All" muncul pada halaman hasil Lens (/search)
  for (let w = 0; w < 20; w++) {
    const blocked = await page
      .getByText(/unusual traffic|captcha|not a robot|bukan robot/i)
      .first()
      .isVisible()
      .catch(() => false);
    if (blocked) {
      throw new Error('Google menampilkan verifikasi CAPTCHA / unusual traffic.');
    }

    const ready = await page
      .evaluate(() => {
        const tabsOrActions = Array.from(
          document.querySelectorAll('[role="tab"], button, [role="button"], a')
        ).some((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return false;
          const txt = (el.innerText || el.getAttribute('aria-label') || '').trim();
          return /^(semua|all|gambar|images|terjemahkan|translate|pilih teks|select text)$/i.test(txt);
        });
        const previewImg = Array.from(document.querySelectorAll('img')).some((img) => {
          const rect = img.getBoundingClientRect();
          return img.complete && rect.width >= 60 && rect.height >= 60 && rect.top < 320;
        });
        return tabsOrActions || previewImg;
      })
      .catch(() => false);

    if (ready) break;
    await page.waitForTimeout(700);
  }

  // Tunggu 2.5 detik agar pratinjau gambar & 2 tombol pojok kanan bawah selesai dirender
  await page.waitForTimeout(2500);

  // Opsional: jika UI lama masih menampilkan tab "Text" / "Teks", klik tanpa error bila tidak ada
  const legacyTextTab = await findVisibleInFrames(page, (scope) =>
    scope.locator('[role="tab"], [role="radio"]').filter({
      hasText: /^\s*(text|teks)\s*$/i,
    })
  );
  if (legacyTextTab) {
    await legacyTextTab.locator.click({ timeout: 3000 }).catch(async () => {
      await legacyTextTab.locator.evaluate((el) => el.click());
    });
    await page.waitForTimeout(1500);
  }

  // Snapshot teks yang sudah ada sebelum klik tombol ikon agar node teks baru yang muncul setelah klik bisa terdeteksi
  const beforeTexts = await page
    .evaluate(() => {
      const seen = new Set();
      for (const el of document.querySelectorAll('div, span, p')) {
        const t = (el.innerText || '').trim();
        if (t && t.length <= 500) seen.add(t);
      }
      return Array.from(seen);
    })
    .catch(() => []);

  // 2. Klik tombol ikon "Select text" / "Pilih teks" di pojok kanan bawah kotak pratinjau gambar
  await clickPreviewTextActionButton(page);
  await page.waitForTimeout(2000);

  // 3. Jika muncul tombol "Pilih semua" / "Select all", klik agar semua teks OCR terseleksi
  const selectAllBtn = await findVisibleInFrames(page, (scope) =>
    scope.locator('button, [role="button"]').filter({
      hasText: /^\s*(select all|pilih semua)\s*$/i,
    })
  );
  if (selectAllBtn) {
    await selectAllBtn.locator.click({ timeout: 5000 }).catch(async () => {
      await selectAllBtn.locator.evaluate((el) => el.click());
    });
    await page.waitForTimeout(1400);
  }

  // Kosongkan clipboard sebelum menekan tombol Salin / Copy agar tidak membaca clipboard lama
  await page
    .evaluate(async () => {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText('');
      }
    })
    .catch(() => {});

  // 4. Klik tombol "Salin" / "Copy" / "Salin teks" / "Copy text" pada panel OCR jika muncul
  const copyBtn = await findVisibleInFrames(page, (scope) =>
    scope.locator('button, [role="button"]').filter({
      hasText: /^\s*(salin teks|copy text|salin|copy)\s*$/i,
    })
  );
  const copyAriaBtn =
    copyBtn ||
    (await findVisibleInFrames(page, (scope) =>
      scope.locator(
        'button[aria-label*="Salin teks" i], button[aria-label*="Copy text" i], [role="button"][aria-label*="Salin teks" i], [role="button"][aria-label*="Copy text" i], button[aria-label="Salin" i], button[aria-label="Copy" i], [role="button"][aria-label="Salin" i], [role="button"][aria-label="Copy" i]'
      )
    ));

  let clipboardText = '';
  if (copyAriaBtn) {
    await copyAriaBtn.locator.click({ timeout: 5000 }).catch(async () => {
      await copyAriaBtn.locator.evaluate((el) => el.click());
    });
    ui.sub('Tombol "Salin / Copy" pada panel OCR diklik, membaca clipboard...');
    await page.waitForTimeout(800);
    clipboardText = await readClipboardSafely(page);
  }

  // 5. Ekstraksi DOM hanya dari frame/panel OCR yang valid (blokir ogs/accounts/consent & menu Google Apps)
  const scopes = getOcrScopes(page);
  const collected = [];

  for (const scope of scopes) {
    try {
      const text = await scope.evaluate((initialTexts) => {
        const beforeSet = new Set(Array.isArray(initialTexts) ? initialTexts : []);

        const isHidden = (el) => {
          if (!el) return true;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return true;
          }
          const rect = el.getBoundingClientRect();
          return rect.width === 0 && rect.height === 0;
        };

        const isGoogleAppsNoise = (el) => {
          let cur = el;
          while (cur && cur !== document.documentElement) {
            const label = (
              cur.getAttribute?.('aria-label') ||
              cur.getAttribute?.('title') ||
              ''
            ).toLowerCase();
            if (/google\s*apps|aplikasi\s*google|google\s*应用/.test(label)) {
              return true;
            }
            cur = cur.parentElement;
          }
          const txt = el?.innerText || el?.textContent || '';
          return /\bgmail\b/i.test(txt) && /\byoutube\b/i.test(txt);
        };

        const uiNoiseExact = new Set([
          'select all',
          'select text',
          'listen',
          'translate',
          'search',
          'all',
          'images',
          'videos',
          'video',
          'shopping',
          'news',
          'more',
          'pilih semua',
          'pilih teks',
          'dengarkan',
          'terjemahkan',
          'telusuri',
          'semua',
          'gambar',
          'belanja',
          'berita',
          'lainnya',
          'copy text',
          'copy',
          'salin teks',
          'salin',
          'text',
          'teks',
          'homework',
          'ai overview',
          'ringkasan ai',
          'visual matches',
          'kecocokan visual',
          'about this image',
          'tentang gambar ini',
          'sign in',
          'masuk',
        ]);

        const excludedAncestors =
          'header, nav, footer, form, [role="search"], [role="combobox"], [role="tablist"], [role="menu"], [role="menubar"], [role="menuitem"], [aria-label*="Google Apps" i], [aria-label*="Aplikasi Google" i], button, [role="button"]';

        // Prioritas A: Side panel OCR ([role="complementary"], [role="dialog"] non-Apps, atau panel yang memiliki tombol Salin/Copy/Pilih semua)
        const actionScopedPanels = Array.from(document.querySelectorAll('button, [role="button"]'))
          .filter((btn) => {
            if (isHidden(btn)) return false;
            const label = (
              btn.innerText ||
              btn.getAttribute('aria-label') ||
              ''
            ).trim();
            return /^(salin teks|copy text|salin|copy|pilih semua|select all|dengarkan|listen)$/i.test(
              label
            );
          })
          .map((btn) => {
            let p = btn.parentElement;
            while (p && p !== document.body) {
              const r = p.getBoundingClientRect();
              if (r.height >= 120 && r.width >= 180 && r.width < window.innerWidth * 0.75) {
                return p;
              }
              p = p.parentElement;
            }
            return null;
          })
          .filter(Boolean);

        const roleSidePanels = Array.from(
          document.querySelectorAll(
            '[role="complementary"], [role="dialog"], [aria-label*="text" i], [aria-label*="teks" i]'
          )
        );

        const candidatePanels = Array.from(new Set([...actionScopedPanels, ...roleSidePanels])).filter(
          (panel) =>
            !isHidden(panel) &&
            !panel.closest(excludedAncestors) &&
            !isGoogleAppsNoise(panel)
        );

        for (const panel of candidatePanels) {
          const nodes = Array.from(
            panel.querySelectorAll('[data-text], [dir="auto"], p, div, span')
          ).filter((el) => {
            if (isHidden(el) || el.closest(excludedAncestors) || el.closest('a[href]')) {
              return false;
            }
            if (isGoogleAppsNoise(el)) return false;
            const t = (el.getAttribute('data-text') || el.innerText || '').trim();
            return Boolean(t) && !uiNoiseExact.has(t.toLowerCase());
          });

          const leafNodes = nodes.filter(
            (el) => !nodes.some((other) => other !== el && el.contains(other))
          );
          if (leafNodes.length > 0) {
            const panelText = leafNodes
              .map((el) => (el.getAttribute('data-text') || el.innerText || '').trim())
              .filter(Boolean)
              .join('\n');
            if (panelText.trim() && !(/\bgmail\b/i.test(panelText) && /\byoutube\b/i.test(panelText))) {
              return panelText;
            }
          }
        }

        // Prioritas B: Node OCR eksplisit ([data-text], textbox/contenteditable OCR)
        const ocrNodes = Array.from(
          document.querySelectorAll(
            '[data-text], [aria-label*="text" i][role="textbox"], [aria-label*="teks" i][role="textbox"], [contenteditable="true"]'
          )
        ).filter((el) => {
          if (isHidden(el)) return false;
          if (el.closest(excludedAncestors)) return false;
          if (el.closest('a[href]')) return false;
          if (isGoogleAppsNoise(el)) return false;
          const t = (el.getAttribute('data-text') || el.innerText || '').trim();
          if (!t) return false;
          return !uiNoiseExact.has(t.toLowerCase());
        });

        const leafOcrNodes = ocrNodes.filter(
          (el) => !ocrNodes.some((other) => other !== el && el.contains(other))
        );

        if (leafOcrNodes.length > 0) {
          const ocrText = leafOcrNodes
            .map((el) => (el.getAttribute('data-text') || el.innerText || '').trim())
            .filter(Boolean)
            .join('\n');
          if (!(/\bgmail\b/i.test(ocrText) && /\byoutube\b/i.test(ocrText))) {
            return ocrText;
          }
        }

        // Prioritas C: Node teks baru (layer overlay teks gambar / panel dinamis) yang baru muncul setelah klik
        const newNodes = Array.from(document.querySelectorAll('div, span, p')).filter((el) => {
          if (isHidden(el)) return false;
          if (el.closest(excludedAncestors) || el.closest('a[href]')) return false;
          if (isGoogleAppsNoise(el)) return false;
          if (el.children.length > 0) return false;
          const t = (el.innerText || '').trim();
          if (!t || t.length > 500) return false;
          if (uiNoiseExact.has(t.toLowerCase())) return false;
          return !beforeSet.has(t);
        });

        if (newNodes.length > 0) {
          const newText = newNodes
            .map((el) => (el.innerText || '').trim())
            .filter(Boolean)
            .join('\n');
          if (newText.trim() && !(/\bgmail\b/i.test(newText) && /\byoutube\b/i.test(newText))) {
            return newText;
          }
        }

        return '';
      }, beforeTexts);

      if (text && text.trim()) {
        collected.push(text.trim());
      }
    } catch {
      // Ignore cross-origin or navigating frame
    }
  }

  const cleanedClipboard = cleanLensText(clipboardText);
  const cleanedDom = cleanLensText(collected.join('\n'));

  const finalText =
    cleanedClipboard && (!cleanedDom || cleanedClipboard.length >= cleanedDom.length * 0.5)
      ? cleanedClipboard
      : cleanedDom || cleanedClipboard;

  // 6. Jika hasil teks masih kosong (0 karakter), simpan screenshot & cetak daftar tombol di y < 360 untuk pelacakan
  if (!finalText) {
    const debugShotPath = path.resolve(process.cwd(), 'last-error-lens.png');
    await page.screenshot({ path: debugShotPath, fullPage: false }).catch(() => {});
    ui.warn(`Hasil OCR masih 0 karakter. Screenshot disimpan ke ${debugShotPath}`);

    const upperButtonsInfo = await page
      .evaluate(() => {
        return Array.from(
          document.querySelectorAll('button, [role="button"], a[role="button"]')
        )
          .map((el) => {
            const r = el.getBoundingClientRect();
            return {
              ariaLabel: el.getAttribute('aria-label') || '',
              title: el.getAttribute('title') || '',
              dataVed: el.getAttribute('data-ved') || '',
              x: Math.round(r.left + r.width / 2),
              y: Math.round(r.top + r.height / 2),
              w: Math.round(r.width),
              h: Math.round(r.height),
              top: r.top,
            };
          })
          .filter((b) => b.w > 0 && b.h > 0 && b.top < 360);
      })
      .catch(() => []);

    ui.warn(`Daftar tombol di area y < 360 (${upperButtonsInfo.length} ditemukan):`);
    for (const btn of upperButtonsInfo) {
      ui.sub(
        `  - x=${btn.x}, y=${btn.y} (${btn.w}x${btn.h}) | aria-label="${btn.ariaLabel}" | title="${btn.title}" | data-ved="${btn.dataVed}"`
      );
    }
  }

  return finalText;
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
  await context
    .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://www.google.com' })
    .catch(() => {});
  await context
    .grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://lens.google.com' })
    .catch(() => {});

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
