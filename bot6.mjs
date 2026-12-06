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
  // Prioritas 1: Selector label/tooltip tombol aksi teks di area pratinjau gambar atas
  const primarySelector =
    '[aria-label*="Pilih teks" i], [aria-label*="Select text" i], [aria-label*="Salin teks" i], [aria-label*="Copy text" i], [data-tooltip*="teks" i], [data-tooltip*="text" i]';

  const scopes = [page, ...page.frames()];
  for (const scope of scopes) {
    try {
      const list = scope.locator(primarySelector);
      const count = Math.min(await list.count(), 25);
      for (let i = 0; i < count; i++) {
        const loc = list.nth(i);
        const visible = await loc.isVisible().catch(() => false);
        if (!visible) continue;

        const isExcluded = await loc
          .evaluate((el) => {
            const tag = el.tagName.toLowerCase();
            if (tag === 'input' || tag === 'textarea') return true;
            const role = (el.getAttribute('role') || '').toLowerCase();
            if (role === 'textbox' || role === 'combobox') return true;
            const label = (
              el.getAttribute('aria-label') ||
              el.getAttribute('data-tooltip') ||
              el.innerText ||
              ''
            ).toLowerCase();
            if (/terjemahkan|translate|suara|voice|dengan gambar|by image/.test(label)) {
              return true;
            }
            return false;
          })
          .catch(() => true);
        if (isExcluded) continue;

        await loc.click({ timeout: 5000 }).catch(async () => {
          await loc.evaluate((el) => el.click());
        });
        ui.sub('Tombol aksi teks ("Pilih teks / Select text") diklik via selector label.');
        return true;
      }
    } catch {
      // Ignore detached frames
    }
  }

  // Prioritas 2: Fallback koordinat di kotak pratinjau gambar bagian atas (y < 300, di sebelah kiri tombol Terjemahkan)
  const fallbackPoint = await page
    .evaluate(() => {
      const isVisible = (el) => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width >= 14 && rect.height >= 14;
      };

      const buttons = Array.from(document.querySelectorAll('button, [role="button"]')).filter((el) => {
        if (!isVisible(el)) return false;
        const rect = el.getBoundingClientRect();
        return rect.top >= 50 && rect.top < 300 && rect.width <= 240 && rect.height <= 90;
      });

      const translateBtn =
        buttons.find((el) => {
          const txt = (
            el.getAttribute('aria-label') ||
            el.getAttribute('data-tooltip') ||
            el.innerText ||
            ''
          ).trim();
          return /terjemahkan|translate/i.test(txt) && (el.getAttribute('role') || '') !== 'tab';
        }) ||
        buttons.find((el) => {
          const txt = (
            el.getAttribute('aria-label') ||
            el.getAttribute('data-tooltip') ||
            el.innerText ||
            ''
          ).trim();
          return /terjemahkan|translate/i.test(txt);
        });

      const trRect = translateBtn ? translateBtn.getBoundingClientRect() : null;

      const excludedLabelRe =
        /^(semua|all|gambar|images|video|videos|belanja|shopping|berita|news|lainnya|more|sign in|masuk|telusuri|search|close|tutup|menu|google apps|aplikasi google|terjemahkan|translate)$/i;

      const previewCandidates = buttons.filter((el) => {
        if (el === translateBtn) return false;
        if ((el.getAttribute('role') || '').toLowerCase() === 'tab') return false;
        const label = (
          el.getAttribute('aria-label') ||
          el.getAttribute('data-tooltip') ||
          el.innerText ||
          ''
        )
          .trim()
          .toLowerCase();
        if (label && excludedLabelRe.test(label)) return false;
        if (el.closest('form[role="search"], [role="search"]')) return false;

        const r = el.getBoundingClientRect();
        if (trRect) {
          return r.right <= trRect.left + 16 && Math.abs(r.top - trRect.top) < 120;
        }
        return true;
      });

      if (previewCandidates.length > 0) {
        previewCandidates.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          if (trRect) {
            return rb.right - ra.right;
          }
          return rb.bottom + rb.right - (ra.bottom + ra.right);
        });

        const best = previewCandidates[0].getBoundingClientRect();
        return { x: best.left + best.width / 2, y: best.top + best.height / 2 };
      }

      return null;
    })
    .catch(() => null);

  if (fallbackPoint) {
    await page.mouse.click(fallbackPoint.x, fallbackPoint.y);
    ui.sub(
      `Tombol aksi teks pratinjau diklik via posisi fallback (${Math.round(fallbackPoint.x)}, ${Math.round(fallbackPoint.y)}).`
    );
    return true;
  }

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
  // Tanpa mewajibkan tab "Text" / "Teks" (yang sudah dihapus di UI Lens terbaru).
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
          return img.complete && rect.width >= 60 && rect.height >= 60 && rect.top < 360;
        });
        return tabsOrActions || previewImg;
      })
      .catch(() => false);

    if (ready) break;
    await page.waitForTimeout(700);
  }

  // Tunggu 2-3 detik agar pratinjau gambar & tombol aksi pojok kanan bawah selesai dirender
  await page.waitForTimeout(2500);

  // Opsional: jika UI lama masih menampilkan tab "Text" / "Teks", klik dulu tanpa error jika tidak ada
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

  // 2. Klik tombol "Pilih teks" / "Select text" di pojok kanan bawah pratinjau gambar bagian atas
  await clickPreviewTextActionButton(page);
  await page.waitForTimeout(1800);

  // 3. Jika muncul tombol "Pilih semua" / "Select all", klik agar semua teks OCR terseleksi & panel teks terbuka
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

  // Kosongkan clipboard sebelum menekan Salin teks / Copy text agar tidak membaca teks lama
  await page
    .evaluate(async () => {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText('');
      }
    })
    .catch(() => {});

  // 4. Jika tombol "Salin teks" / "Copy text" muncul, klik lalu baca hasil OCR dari clipboard
  const copyTextBtn = await findVisibleInFrames(page, (scope) =>
    scope
      .locator(
        'button, [role="button"], [aria-label*="Salin teks" i], [aria-label*="Copy text" i]'
      )
      .filter({
        hasText: /^\s*(salin teks|copy text|salin|copy)\s*$/i,
      })
  );
  const copyAriaBtn =
    copyTextBtn ||
    (await findVisibleInFrames(page, (scope) =>
      scope.locator('[aria-label*="Salin teks" i], [aria-label*="Copy text" i]')
    ));

  let clipboardText = '';
  if (copyAriaBtn) {
    await copyAriaBtn.locator.click({ timeout: 5000 }).catch(async () => {
      await copyAriaBtn.locator.evaluate((el) => el.click());
    });
    await page.waitForTimeout(800);
    clipboardText = await readClipboardSafely(page);
  }

  // 5. Ekstraksi teks OCR langsung dari panel DOM (side panel / node teks OCR) tanpa document.body.innerText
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
          'header, nav, footer, form, [role="search"], [role="combobox"], [role="tablist"], button, [role="button"]';

        // Prioritas A: Side panel OCR yang terbuka setelah tombol Pilih teks / Salin teks diklik
        const sidePanels = Array.from(
          document.querySelectorAll(
            '[role="complementary"], [role="dialog"], [aria-label*="text" i], [aria-label*="teks" i]'
          )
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

  const cleanedClipboard = cleanLensText(clipboardText);
  const cleanedDom = cleanLensText(collected.join('\n'));

  if (cleanedClipboard && (!cleanedDom || cleanedClipboard.length >= cleanedDom.length * 0.5)) {
    return cleanedClipboard;
  }

  return cleanedDom || cleanedClipboard;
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
