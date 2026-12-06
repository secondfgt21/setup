/**
 * Google Lens Comic OCR Bot (Termux & Desktop Playwright Core)
 *
 * Fitur:
 * - Natural sort gambar di ./input-komik (gambar-1.jpg .. gambar 50.jpg)
 * - Persistent session di ./profiles/lens-session (login manual via --login)
 * - Upload langsung via input[type="file"] ke https://lens.google.com/
 * - Ekstraksi teks langsung dari DOM (tanpa navigator.clipboard) + pembersihan UI Lens
 * - Simpan per halaman ke ./output-komik/halaman-01.txt, gabungan ke ./output-komik/semua-teks.txt,
 *   dan checkpoint resume otomatis di ./output-komik/progress.json
 * - Retry maksimal 2x per gambar, screenshot error ke ./last-error-lens.png, jeda acak 3-6 detik
 *
 * Jalankan:
 *   Login manual Google (sekali): node bot6.mjs --login
 *   Ekstrak OCR komik            : node bot6.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import readline from 'node:readline';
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
const GOOGLE_LOGIN_URL = 'https://accounts.google.com';
const SUPPORTED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_RETRIES = 2; // 1 percobaan awal + maksimal 2x retry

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
    console.log(`${C.bold}${C.white}GOOGLE LENS COMIC OCR BOT (bot6.mjs)${C.reset}`);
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

function promptEnter(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(String(answer || ''));
    });
  });
}

// ============================================================================
// CHROMIUM & FOLDER MANAGEMENT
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

    // Hapus gabungan tombol aksi Lens dalam 1 baris (mis. "Select all Listen Translate Search")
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
// PLAYWRIGHT / GOOGLE LENS DOM AUTOMATION
// ============================================================================
async function findVisibleInFrames(page, locatorFactory) {
  const scopes = [page, ...page.frames()];
  for (const scope of scopes) {
    try {
      const list = locatorFactory(scope);
      const count = Math.min(await list.count(), 20);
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

async function uploadImageToLens(page, filePath) {
  // 1. Cari input[type="file"] langsung di halaman / iframe
  for (let w = 0; w < 12; w++) {
    const scopes = [page, ...page.frames()];
    for (const scope of scopes) {
      const fileInputs = scope.locator('input[type="file"]');
      const count = await fileInputs.count().catch(() => 0);
      if (count > 0) {
        await fileInputs.first().setInputFiles(filePath);
        return;
      }
    }

    // Jika belum muncul di DOM, coba klik pemicu "upload a file" sambil mencegat filechooser
    if (w === 3 || w === 7) {
      const uploadTrigger = await findVisibleInFrames(page, (scope) =>
        scope.locator('button, a, [role="button"], span').filter({
          hasText: /upload a file|unggah file|choose file|pilih file|upload image/i,
        })
      );
      if (uploadTrigger) {
        const chooserPromise = page.waitForEvent('filechooser', { timeout: 3500 }).catch(() => null);
        await uploadTrigger.locator.click({ timeout: 4000 }).catch(() => {});
        const chooser = await chooserPromise;
        if (chooser) {
          await chooser.setFiles(filePath);
          return;
        }
      }
    }

    await page.waitForTimeout(500);
  }

  // Fallback langsung sesuai instruksi page.setInputFiles('input[type="file"]', filePath)
  await page.setInputFiles('input[type="file"]', filePath, { timeout: 15000 });
}

async function activateTextModeAndExtractDom(page) {
  // Tunggu halaman hasil Lens termuat (URL berubah atau tab muncul)
  for (let w = 0; w < 40; w++) {
    const blocked = await page
      .getByText(/unusual traffic|captcha|not a robot|bukan robot/i)
      .first()
      .isVisible()
      .catch(() => false);
    if (blocked) {
      throw new Error('Google menampilkan verifikasi CAPTCHA / unusual traffic.');
    }

    const textTab = await findVisibleInFrames(page, (scope) =>
      scope.locator('[role="tab"], button, a, [role="button"], [role="radio"]').filter({
        hasText: /^\s*(text|teks)\s*$/i,
      })
    );
    const hasResultsRegion = await findVisibleInFrames(page, (scope) =>
      scope.locator('[role="main"], [aria-label*="lens" i]')
    );

    if (textTab || (/\/search\b/i.test(page.url()) && hasResultsRegion && w >= 4)) {
      break;
    }

    await page.waitForTimeout(800);
  }

  // Pastikan tab/mode "Text" (atau "Teks") aktif
  for (let attempt = 0; attempt < 10; attempt++) {
    const textTab = await findVisibleInFrames(page, (scope) =>
      scope.locator('[role="tab"], button, a, [role="button"], [role="radio"]').filter({
        hasText: /^\s*(text|teks)\s*$/i,
      })
    );
    if (textTab) {
      const selected = await textTab.locator
        .evaluate(
          (el) =>
            el.getAttribute('aria-selected') === 'true' ||
            el.getAttribute('aria-pressed') === 'true' ||
            el.getAttribute('aria-checked') === 'true'
        )
        .catch(() => false);
      if (!selected) {
        await textTab.locator.click({ timeout: 5000 }).catch(async () => {
          await textTab.locator.evaluate((el) => el.click());
        });
        await page.waitForTimeout(1800);
      }
      break;
    }
    await page.waitForTimeout(700);
  }

  // Tunggu layer teks atau tombol aksi Text selesai dirender
  for (let w = 0; w < 15; w++) {
    const hasActionOrText = await findVisibleInFrames(page, (scope) =>
      scope.locator('button, [role="button"]').filter({
        hasText: /^\s*(select all|listen|translate|pilih semua|dengarkan|terjemahkan)\s*$/i,
      })
    );
    if (hasActionOrText) {
      await page.waitForTimeout(900);
      break;
    }
    await page.waitForTimeout(700);
  }

  // Fungsi ekstraksi teks langsung dari elemen DOM (tanpa navigator.clipboard)
  const extractFromDom = async () => {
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

          // Strategi 1: Ambil container teks OCR Google Lens (overlay text / side text panel)
          const ocrNodes = Array.from(
            document.querySelectorAll(
              '[data-ved] [dir="auto"], [role="region"] [dir="auto"], [data-text], [aria-label][role="textbox"], [contenteditable="true"]'
            )
          ).filter((el) => {
            if (isHidden(el)) return false;
            if (el.closest('header, nav, footer, [role="tablist"], button, [role="button"]')) {
              return false;
            }
            const t = (el.getAttribute('data-text') || el.innerText || '').trim();
            if (!t) return false;
            return !uiNoiseExact.has(t.toLowerCase());
          });

          // Ambil hanya leaf OCR node agar tidak dobel parent+child
          const leafOcrNodes = ocrNodes.filter(
            (el) => !ocrNodes.some((other) => other !== el && el.contains(other))
          );

          if (leafOcrNodes.length > 0) {
            return leafOcrNodes
              .map((el) => (el.getAttribute('data-text') || el.innerText || '').trim())
              .filter(Boolean)
              .join('\n');
          }

          // Strategi 2: Clone [role="main"] / body, buang elemen navigasi & tombol UI Lens, baca innerText
          const root = document.querySelector('[role="main"]') || document.body;
          if (!root) return '';

          const clone = root.cloneNode(true);
          clone
            .querySelectorAll(
              'script, style, noscript, svg, header, nav, footer, button, [role="button"], [role="tab"], [role="tablist"]'
            )
            .forEach((n) => n.remove());

          return (clone.innerText || clone.textContent || '').trim();
        });

        if (text && text.trim()) {
          collected.push(text.trim());
        }
      } catch {
        // Ignore cross-origin or navigating frame
      }
    }

    return cleanLensText(collected.join('\n'));
  };

  let extracted = await extractFromDom();

  // Jika DOM belum menampilkan blok teks penuh, coba klik "Select all" / "Pilih semua" agar panel teks terbuka di DOM
  if (!extracted) {
    const selectAllBtn = await findVisibleInFrames(page, (scope) =>
      scope.locator('button, [role="button"]').filter({
        hasText: /^\s*(select all|pilih semua)\s*$/i,
      })
    );
    if (selectAllBtn) {
      await selectAllBtn.locator.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(1500);
      extracted = await extractFromDom();
    }
  }

  return extracted;
}

async function processSingleImage(page, filePath) {
  await page.goto(LENS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1200);
  await dismissGoogleConsentIfPresent(page);
  await uploadImageToLens(page, filePath);
  return await activateTextModeAndExtractDom(page);
}

// ============================================================================
// EXPORTABLE MAIN ENTRYPOINT
// ============================================================================
export async function runLensOcr(options = {}) {
  const loginMode = Boolean(options.login);
  const headless =
    typeof options.headless === 'boolean'
      ? options.headless
      : loginMode
      ? false
      : process.env.HEADLESS === 'false'
      ? false
      : true;

  const rootDir = process.cwd();
  const inputDir = path.resolve(rootDir, options.inputDir || 'input-komik');
  const outputDir = path.resolve(rootDir, options.outputDir || 'output-komik');
  const profileDir = path.resolve(rootDir, options.profileDir || path.join('profiles', 'lens-session'));
  const errorScreenshotPath = path.resolve(rootDir, options.errorScreenshotPath || 'last-error-lens.png');
  const progressPath = path.join(outputDir, 'progress.json');
  const mergedPath = path.join(outputDir, 'semua-teks.txt');

  ui.banner();
  ensureDirectories(inputDir, outputDir, profileDir);

  const executablePath = resolveChromiumExecutable();
  const device = resolveDeviceProfile(executablePath, {
    layout: options.layout || process.env.DEVICE_LAYOUT || 'mobile',
    locale: options.locale || 'id-ID',
    log: ui,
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
    `--window-size=${device.viewport.width},${device.viewport.height}`,
  ];

  // Mode Login Manual: --login
  if (loginMode) {
    ui.step('LOGIN', `Membuka ${GOOGLE_LOGIN_URL} dengan profil persisten (${profileDir})...`);
    const context = await chromium.launchPersistentContext(profileDir, {
      executablePath,
      headless: false,
      args: launchArgs,
      ...device.getContextOptions(),
    });
    await device.applyStealth(context);

    try {
      const page = context.pages()[0] || (await context.newPage());
      page.setDefaultTimeout(30000);
      await page.goto(GOOGLE_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
      ui.info('Silakan login akun Google secara manual di jendela browser.');
      await promptEnter(`\n${C.brightYellow}Tekan Enter di terminal setelah login selesai...${C.reset}`);
      ui.ok('Sesi login tersimpan ke ./profiles/lens-session');
      return { loggedIn: true, profileDir };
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

  // Hitung berapa gambar yang belum selesai agar tidak membuka Chromium bila semua sudah selesai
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
    ...device.getContextOptions(),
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

      ui.step(`${pageNumber}/${imageFiles.length}`, `Memproses ${fileName} via Google Lens...`);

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
          await page.screenshot({ path: errorScreenshotPath, fullPage: true }).catch(() => {});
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
  const args = new Set(process.argv.slice(2));
  runLensOcr({ login: args.has('--login') }).catch((err) => {
    ui.fail(err.message);
    process.exitCode = 1;
  });
}
