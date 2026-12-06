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

const LENS_URL = 'https://www.google.com/?olud&hl=id';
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

// ----------------------------------------------------------------------------
// Label tombol Lens multi-bahasa (Indonesia, Inggris, Mandarin Sederhana/Tradisional, Jepang).
// Akun Google bisa memakai bahasa antarmuka lain (mis. Mandarin), sehingga label
// "Pilih teks" / "Select text" tidak selalu ada di DOM.
// ----------------------------------------------------------------------------
const SELECT_TEXT_LABEL_SRC =
  '(pilih teks|select text|选择文字|选择文本|选取文字|選取文字|選擇文字|选中文字|テキストを選択)';
const TRANSLATE_LABEL_SRC = '(terjemahkan|translate|翻译|翻譯|翻訳)';
const SELECT_ALL_LABEL_SRC = '^(pilih semua|select all|全选|全選|选择全部|選擇全部|すべて選択)$';
const COPY_TEXT_LABEL_SRC =
  '^(salin teks|copy text|salin|copy|复制文字|复制文本|複製文字|複製文本|复制|複製|テキストをコピー|コピー)$';

// Baris yang jelas berasal dari hasil pencarian visual / AI overview, bukan teks di dalam gambar komik
const SEARCH_RESULT_NOISE_RE =
  /(pinterest|没有此网页的信息|沒有此網頁的資訊|no information is available for this page|tidak ada informasi untuk halaman ini|find what you're looking for|visual matches|kecocokan visual|视觉匹配|相似图片|about this image|tentang gambar ini)/i;

function stripSearchResultNoise(text) {
  return String(text || '')
    .split('\n')
    .filter((line) => !SEARCH_RESULT_NOISE_RE.test(line))
    .join('\n')
    .trim();
}

async function ensureGoogleInterfaceLanguage(page, hl = 'id') {
  // Paksa antarmuka Google ke bahasa Indonesia agar label tombol Lens bisa dikenali
  try {
    const current = new URL(page.url());
    if (!/\/search\b/i.test(current.pathname)) return false;
    if ((current.searchParams.get('hl') || '').toLowerCase() === hl) return false;
    current.searchParams.set('hl', hl);
    ui.sub(`Memuat ulang hasil Lens dengan antarmuka hl=${hl} agar label tombol konsisten...`);
    await page.goto(current.toString(), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(2000);
    return true;
  } catch {
    return false;
  }
}

async function isOcrModeActive(page) {
  for (const scope of getOcrScopes(page)) {
    try {
      const active = await scope.evaluate(
        ({ selectAllSrc, copySrc }) => {
          const selectAllRe = new RegExp(selectAllSrc, 'i');
          const copyRe = new RegExp(copySrc, 'i');
          return Array.from(document.querySelectorAll('button, [role="button"]')).some((el) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return false;
            const style = window.getComputedStyle(el);
            if (style.visibility === 'hidden' || style.display === 'none') return false;
            const labels = [
              (el.innerText || '').trim(),
              (el.getAttribute('aria-label') || '').trim(),
              (el.getAttribute('title') || '').trim(),
            ];
            return labels.some((l) => l && (selectAllRe.test(l) || copyRe.test(l)));
          });
        },
        { selectAllSrc: SELECT_ALL_LABEL_SRC, copySrc: COPY_TEXT_LABEL_SRC }
      );
      if (active) return true;
    } catch {
      // Abaikan frame yang sedang navigasi
    }
  }
  return false;
}

async function collectPreviewActionCandidates(page) {
  return await page
    .evaluate(
      ({ selectTextSrc, translateSrc }) => {
        const selectTextRe = new RegExp(selectTextSrc, 'i');
        const translateRe = new RegExp(translateSrc, 'i');

        const isVisible = (el) => {
          if (!el) return false;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return false;
          }
          const rect = el.getBoundingClientRect();
          return rect.width >= 10 && rect.height >= 10;
        };
        const labelOf = (el) =>
          (
            el.getAttribute('aria-label') ||
            el.getAttribute('title') ||
            el.getAttribute('data-tooltip') ||
            el.innerText ||
            ''
          ).trim();
        const center = (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        };

        const candidates = [];
        const pushUnique = (pt, source, label) => {
          if (candidates.some((c) => Math.abs(c.x - pt.x) < 6 && Math.abs(c.y - pt.y) < 6)) return;
          candidates.push({ x: pt.x, y: pt.y, source, label: label || '' });
        };

        const allButtons = Array.from(
          document.querySelectorAll('button, [role="button"], a[role="button"]')
        ).filter((el) => {
          if (!isVisible(el)) return false;
          if ((el.getAttribute('role') || '').toLowerCase() === 'tab') return false;
          return !el.closest('header, nav, form[role="search"], [role="search"], [role="menu"]');
        });

        // A. Tombol yang label-nya eksplisit "Pilih teks" / "Select text" / "选择文字" (multi-bahasa)
        for (const el of allButtons) {
          const label = labelOf(el);
          if (label && selectTextRe.test(label) && !translateRe.test(label)) {
            pushUnique(center(el), 'label', label);
          }
        }

        // B. Gambar pratinjau utama (lebar/tinggi > 80px, top < 350)
        const previewImg = Array.from(document.querySelectorAll('img'))
          .filter((img) => {
            if (!isVisible(img)) return false;
            const r = img.getBoundingClientRect();
            return r.top < 350 && r.width > 80 && r.height > 80 && !img.closest('header, nav, [role="menu"]');
          })
          .sort((a, b) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            return rb.width * rb.height - ra.width * ra.height;
          })[0];

        let imgBox = null;
        if (previewImg) {
          const r = previewImg.getBoundingClientRect();
          imgBox = { x: r.left, y: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom };

          const wrappers = [];
          let cur = previewImg.parentElement;
          for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
            const wr = cur.getBoundingClientRect();
            if (wr.width < window.innerWidth * 0.9 && wr.height < window.innerHeight * 0.95) {
              wrappers.push(cur);
            }
            cur = cur.parentElement;
          }

          // Tombol ikon (<= 64px). PENTING: batas vertikal mengikuti bagian bawah gambar
          // (imgBox.bottom), bukan 360px tetap, karena gambar komik yang tinggi membuat
          // ikon pojok kanan bawah berada jauh di bawah y=360.
          const cornerIcons = allButtons
            .filter((el) => {
              const rr = el.getBoundingClientRect();
              if (rr.width > 64 || rr.height > 64) return false;
              const c = center(el);
              const nearBottomRight =
                c.x >= imgBox.x + imgBox.width * 0.3 &&
                c.x <= imgBox.right + 48 &&
                c.y >= imgBox.y + imgBox.height * 0.4 &&
                c.y <= imgBox.bottom + 48;
              const inWrapper =
                wrappers.some((w) => w.contains(el)) && c.y >= imgBox.y + imgBox.height * 0.35;
              return nearBottomRight || inWrapper;
            })
            .map((el) => ({ ...center(el), label: labelOf(el) }))
            .filter((c) => !translateRe.test(c.label))
            .sort((a, b) => b.y - a.y || a.x - b.x);

          // Ambil baris ikon paling bawah, urutkan kiri -> kanan (ikon kiri = Pilih teks, kanan = Terjemahkan)
          if (cornerIcons.length > 0) {
            const bottomRowY = cornerIcons[0].y;
            const row = cornerIcons
              .filter((c) => Math.abs(c.y - bottomRowY) <= 24)
              .sort((a, b) => a.x - b.x);
            const rest = cornerIcons.filter((c) => !row.includes(c)).sort((a, b) => a.x - b.x);
            for (const c of [...row, ...rest]) pushUnique(c, 'corner-icon', c.label);
          }

          // C. Fallback koordinat pojok kanan bawah pratinjau gambar
          pushUnique(
            { x: imgBox.x + imgBox.width - 52, y: imgBox.y + imgBox.height - 20 },
            'imgBox-fallback'
          );
          pushUnique(
            { x: imgBox.x + imgBox.width - 88, y: imgBox.y + imgBox.height - 20 },
            'imgBox-fallback-2'
          );
        }

        return { candidates: candidates.slice(0, 8), imgBox };
      },
      { selectTextSrc: SELECT_TEXT_LABEL_SRC, translateSrc: TRANSLATE_LABEL_SRC }
    )
    .catch(() => ({ candidates: [], imgBox: null }));
}

async function clickPreviewTextActionButton(page) {
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await page.waitForTimeout(300);

  if (await isOcrModeActive(page)) {
    ui.sub('Mode Pilih teks (OCR) sudah aktif.');
    return true;
  }

  const { candidates, imgBox } = await collectPreviewActionCandidates(page);
  if (imgBox) {
    ui.sub(
      `Pratinjau gambar: x=${Math.round(imgBox.x)}, y=${Math.round(imgBox.y)}, ${Math.round(imgBox.width)}x${Math.round(imgBox.height)} • ${candidates.length} kandidat tombol.`
    );
  }

  const startUrl = page.url();
  for (const cand of candidates) {
    await page.mouse.click(cand.x, cand.y);
    ui.sub(
      `Klik kandidat Select text (${Math.round(cand.x)}, ${Math.round(cand.y)}) [${cand.source}${cand.label ? `: ${cand.label}` : ''}]`
    );
    await page.waitForTimeout(2000);

    if (await isOcrModeActive(page)) {
      ui.sub('Mode Pilih teks (OCR) aktif — tombol Pilih semua / Salin teks terdeteksi.');
      return true;
    }

    // Jika klik membuat halaman berpindah dari hasil Lens, kembali dulu
    if (page.url() !== startUrl && !/\/search\b/i.test(page.url())) {
      await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForTimeout(1500);
    }
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
  }

  ui.warn('Tombol Select text di pojok kanan bawah pratinjau gambar tidak berhasil mengaktifkan mode OCR.');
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

async function clickButtonByLabel(page, labelSrc) {
  for (const scope of getOcrScopes(page)) {
    try {
      const point = await scope.evaluate((src) => {
        const re = new RegExp(src, 'i');
        const btn = Array.from(document.querySelectorAll('button, [role="button"]')).find((el) => {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return false;
          const labels = [
            (el.innerText || '').trim(),
            (el.getAttribute('aria-label') || '').trim(),
            (el.getAttribute('title') || '').trim(),
          ];
          return labels.some((l) => l && re.test(l));
        });
        if (!btn) return null;
        btn.click();
        return true;
      }, labelSrc);
      if (point) return true;
    } catch {
      // Abaikan frame yang sedang navigasi
    }
  }
  return false;
}

async function readSelectionText(page) {
  const parts = [];
  for (const scope of getOcrScopes(page)) {
    try {
      const sel = await scope.evaluate(() => String(window.getSelection?.()?.toString() || '').trim());
      if (sel) parts.push(sel);
    } catch {
      // Abaikan frame yang sedang navigasi
    }
  }
  return parts.join('\n').trim();
}

async function extractOcrPanelDom(page) {
  // Ambil teks HANYA dari kontainer yang memuat tombol aksi OCR (Pilih semua / Salin teks / Dengarkan),
  // bukan dari hasil pencarian visual / AI overview di bawah pratinjau.
  const collected = [];
  for (const scope of getOcrScopes(page)) {
    try {
      const text = await scope.evaluate(
        ({ selectAllSrc, copySrc }) => {
          const actionRe = new RegExp(`${selectAllSrc}|${copySrc}`, 'i');
          const isHidden = (el) => {
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return true;
            const r = el.getBoundingClientRect();
            return r.width === 0 && r.height === 0;
          };

          const actionBtns = Array.from(document.querySelectorAll('button, [role="button"]')).filter((el) => {
            if (isHidden(el)) return false;
            const labels = [(el.innerText || '').trim(), (el.getAttribute('aria-label') || '').trim()];
            return labels.some((l) => l && actionRe.test(l));
          });
          if (actionBtns.length === 0) return '';

          const containers = new Set();
          for (const btn of actionBtns) {
            let p = btn.parentElement;
            while (p && p !== document.body) {
              const r = p.getBoundingClientRect();
              if (r.height >= 120 && r.width >= 180 && r.width < window.innerWidth * 0.8) {
                containers.add(p);
                break;
              }
              p = p.parentElement;
            }
          }

          const out = [];
          for (const c of containers) {
            const leaves = Array.from(c.querySelectorAll('[data-text], [dir="auto"], span, div, p')).filter(
              (el) => {
                if (isHidden(el)) return false;
                if (el.closest('button, [role="button"], a[href], header, nav')) return false;
                if (el.querySelector('span, div, p')) return false;
                const t = (el.getAttribute('data-text') || el.innerText || '').trim();
                return t && !actionRe.test(t);
              }
            );
            const t = leaves
              .map((el) => (el.getAttribute('data-text') || el.innerText || '').trim())
              .filter(Boolean)
              .join('\n');
            if (t) out.push(t);
          }
          return out.join('\n');
        },
        { selectAllSrc: SELECT_ALL_LABEL_SRC, copySrc: COPY_TEXT_LABEL_SRC }
      );
      if (text && text.trim()) collected.push(text.trim());
    } catch {
      // Abaikan frame cross-origin / sedang navigasi
    }
  }
  return collected.join('\n');
}

async function dumpUpperButtonsDiagnostics(page) {
  const debugShotPath = path.resolve(process.cwd(), 'last-error-lens.png');
  await page.screenshot({ path: debugShotPath, fullPage: false }).catch(() => {});
  ui.warn(`Hasil OCR 0 karakter. Screenshot disimpan ke ${debugShotPath}`);

  const info = await page
    .evaluate(() =>
      Array.from(document.querySelectorAll('button, [role="button"], a[role="button"]'))
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            ariaLabel: el.getAttribute('aria-label') || '',
            title: el.getAttribute('title') || '',
            text: (el.innerText || '').trim().slice(0, 40),
            dataVed: el.getAttribute('data-ved') || '',
            x: Math.round(r.left + r.width / 2),
            y: Math.round(r.top + r.height / 2),
            w: Math.round(r.width),
            h: Math.round(r.height),
          };
        })
        .filter((b) => b.w > 0 && b.h > 0 && b.y < 700)
    )
    .catch(() => []);

  ui.warn(`Daftar tombol di area atas halaman (y < 700, ${info.length} ditemukan):`);
  for (const b of info) {
    ui.sub(
      `  - x=${b.x}, y=${b.y} (${b.w}x${b.h}) | aria-label="${b.ariaLabel}" | title="${b.title}" | text="${b.text}" | data-ved="${b.dataVed}"`
    );
  }
}

const OVERLAY_UI_NOISE_RE =
  /^(ciutkan gambar lens|collapse lens image|terjemahkan gambar|translate image|pilih teks|select text|tutup|close|sebelumnya|berikutnya|previous|next|masukan|feedback|aplikasi google|google apps|akun google|google account|perbesar|perkecil|zoom in|zoom out|lainnya|more|bagikan|share)$/i;

function joinOcrOverlayTokens(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return '';

  const cjkCharRe = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
  const noSpaceBeforeRe = /^[!?.,:;)\]\}”’…%]+$/;
  const noSpaceAfterRe = /[\(\[\{“‘]$/;

  const lines = [];
  let currentLine = '';
  let prev = null;

  for (const tok of tokens) {
    const word = String(tok.text || '').trim();
    if (!word) continue;

    if (!prev) {
      currentLine = word;
      prev = tok;
      continue;
    }

    const maxH = Math.max(tok.h, prev.h, 8);
    const sameRow = Math.abs(tok.cy - prev.cy) <= maxH * 0.85;
    const wrappedLeft = tok.left < prev.left - 4;
    const farApart = tok.left - prev.right > Math.max(maxH, 10) * 3.5;

    if (!sameRow || wrappedLeft || farApart) {
      if (currentLine.trim()) lines.push(currentLine.trim());
      currentLine = word;
    } else {
      const prevLast = currentLine.slice(-1);
      const nextFirst = word[0];
      const bothCjk = cjkCharRe.test(prevLast) && cjkCharRe.test(nextFirst);
      const attachTight = noSpaceBeforeRe.test(word) || noSpaceAfterRe.test(currentLine) || bothCjk;
      currentLine += attachTight ? word : ` ${word}`;
    }

    prev = tok;
  }

  if (currentLine.trim()) lines.push(currentLine.trim());
  return lines.join('\n').trim();
}

async function extractImageOverlayOcrText(page) {
  const result = await page
    .evaluate((uiNoiseSrc) => {
      const uiNoiseRe = new RegExp(uiNoiseSrc, 'i');
      const isVisible = (el) => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const previewImg = Array.from(document.querySelectorAll('img'))
        .filter((img) => {
          if (!isVisible(img)) return false;
          const r = img.getBoundingClientRect();
          return r.top < 350 && r.width > 80 && r.height > 80 && !img.closest('header, nav, [role="menu"]');
        })
        .sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return rb.width * rb.height - ra.width * ra.height;
        })[0];

      if (!previewImg) return { hasPreview: false, tokens: [] };

      const imgRect = previewImg.getBoundingClientRect();
      const tokens = [];

      // Google Lens desktop langsung merender setiap kata OCR sebagai overlay [role="button"]
      // dengan teks kata di atribut aria-label tepat di atas kotak pratinjau gambar (imgRect).
      for (const el of document.querySelectorAll('button, [role="button"]')) {
        if (el.closest('header, nav, [role="menu"], form[role="search"], [role="search"]')) {
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;

        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const insideImg =
          cx >= imgRect.left - 8 &&
          cx <= imgRect.right + 8 &&
          cy >= imgRect.top - 8 &&
          cy <= imgRect.bottom + 8;
        if (!insideImg) continue;

        const label = (el.getAttribute('aria-label') || '').trim();
        const visibleText = (el.innerText || '').trim();
        if (!label || visibleText) continue;
        if (uiNoiseRe.test(label)) continue;

        tokens.push({
          text: label,
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          cx,
          cy,
          w: r.width,
          h: r.height,
        });
      }

      return { hasPreview: true, tokens };
    }, OVERLAY_UI_NOISE_RE.source)
    .catch(() => ({ hasPreview: false, tokens: [] }));

  return {
    hasPreview: Boolean(result?.hasPreview),
    tokenCount: Array.isArray(result?.tokens) ? result.tokens.length : 0,
    text: joinOcrOverlayTokens(result?.tokens || []),
  };
}

async function activateTextModeAndExtractDom(page) {
  if (!/\/search\b/i.test(page.url())) {
    throw new Error(`Bukan halaman hasil pencarian Lens (${page.url()}).`);
  }

  // 0. Paksa antarmuka bahasa Indonesia (akun bisa berbahasa Mandarin dsb.)
  await ensureGoogleInterfaceLanguage(page, 'id');

  // 1. Tunggu pratinjau gambar muncul pada halaman hasil Lens (/search)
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
      .evaluate(() =>
        Array.from(document.querySelectorAll('img')).some((img) => {
          const rect = img.getBoundingClientRect();
          return img.complete && rect.width > 80 && rect.height > 80 && rect.top < 350;
        })
      )
      .catch(() => false);

    if (ready) break;
    await page.waitForTimeout(700);
  }

  // Tunggu layer overlay OCR Google Lens selesai dirender di atas pratinjau gambar
  let overlayResult = { hasPreview: false, tokenCount: 0, text: '' };
  let lastCount = -1;
  for (let w = 0; w < 8; w++) {
    await page.waitForTimeout(w === 0 ? 1800 : 500);
    overlayResult = await extractImageOverlayOcrText(page);
    if (overlayResult.tokenCount > 0 && overlayResult.tokenCount === lastCount) {
      break;
    }
    lastCount = overlayResult.tokenCount;
  }

  // 2. Prioritas utama: baca langsung overlay kata OCR di atas pratinjau gambar (UI Lens Desktop terbaru)
  if (overlayResult.text) {
    const cleanedOverlay = stripSearchResultNoise(cleanLensText(overlayResult.text));
    if (cleanedOverlay) {
      ui.sub(`Teks OCR diambil langsung dari overlay pratinjau gambar (${overlayResult.tokenCount} token).`);
      return cleanedOverlay;
    }
  }

  // 3. Fallback UI lama: aktifkan mode Pilih teks (OCR) via tombol aksi + Pilih semua / Salin teks
  const ocrActive = await clickPreviewTextActionButton(page);
  if (!ocrActive) {
    if (overlayResult.hasPreview) {
      ui.warn('Pratinjau gambar termuat tetapi tidak ada teks OCR terdeteksi pada gambar ini (0 karakter).');
      return '';
    }
    await dumpUpperButtonsDiagnostics(page);
    throw new Error('Mode Pilih teks (OCR) Google Lens tidak berhasil diaktifkan.');
  }

  // Kosongkan clipboard agar tidak membaca isi lama
  await page
    .evaluate(async () => {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText('');
      }
    })
    .catch(() => {});

  // 4. Klik "Pilih semua" lalu baca seleksi teks OCR (window.getSelection)
  let selectionText = '';
  if (await clickButtonByLabel(page, SELECT_ALL_LABEL_SRC)) {
    ui.sub('Tombol "Pilih semua" diklik.');
    await page.waitForTimeout(1200);
    selectionText = await readSelectionText(page);
  }

  // 5. Klik "Salin teks" / "Copy text" lalu baca clipboard
  let clipboardText = '';
  if (await clickButtonByLabel(page, COPY_TEXT_LABEL_SRC)) {
    ui.sub('Tombol "Salin teks / Copy" diklik, membaca clipboard...');
    await page.waitForTimeout(900);
    clipboardText = await readClipboardSafely(page);
  }

  // 6. Fallback DOM: hanya dari panel OCR yang memuat tombol aksi
  const panelText = await extractOcrPanelDom(page);

  const pick = [clipboardText, selectionText, panelText]
    .map((t) => stripSearchResultNoise(cleanLensText(t)))
    .find((t) => t && t.length > 0);
  const finalText = pick || '';

  if (!finalText) {
    await dumpUpperButtonsDiagnostics(page);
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
