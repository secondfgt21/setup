import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

if (process.platform === 'android') {
  Object.defineProperty(process, 'platform', {
    value: 'linux',
    configurable: true,
  });
  process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD ||= '1';
  process.env.XDG_CACHE_HOME ||= path.join(os.homedir(), '.cache');
}

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf-8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore .env parse errors
  }
}

loadDotEnv();

const { chromium } = await import('playwright-core');

const TARGET_URL =
  'https://accounts.google.com/v3/signin/challenge/pwd?TL=AAxq8ntbx332yw4K3k6EYfzGgTlj2HOHKIz0ixov9d5QmPfp1O9GxPg8eawWdFqo&checkConnection=youtube%3A295&checkedDomains=youtube&cid=1&continue=https%3A%2F%2Fplay.google.com%2Fweb%2Fstore%2Fpaymentmethods%3Fpli%3D1&dsh=S1578366593%3A1795129437713684&flowEntry=AddSession&flowName=GlifWebSignIn&pstMsg=1&service=googleplay';
const FALLBACK_IDENTIFIER_URL =
  'https://accounts.google.com/v3/signin/identifier?continue=https%3A%2F%2Fplay.google.com%2Fweb%2Fstore%2Fpaymentmethods%3Fpli%3D1&flowEntry=AddSession&flowName=GlifWebSignIn&service=googleplay';

const HEADLESS = true;
const CONCURRENCY = Math.max(1, Number.parseInt(process.env.CHECK_CONCURRENCY || '3', 10) || 3);
const BROWSER_RESTART_EVERY = Math.max(
  1,
  Number.parseInt(process.env.BROWSER_RESTART_EVERY || '18', 10) || 18
);
const CHECK_TIMEOUT_MS = Math.max(
  5000,
  Number.parseInt(process.env.CHECK_TIMEOUT_MS || '18000', 10) || 18000
);

const BLOCKED_RESOURCE_TYPES = new Set(['image', 'stylesheet', 'font', 'media']);

const EMAIL_INPUT_SELECTOR =
  'input[name="identifier"]:not([type="hidden"]):not([aria-hidden="true"]), input[type="email"]:not([type="hidden"]):not([aria-hidden="true"])';
const PWD_SELECTOR =
  'input[name="Passwd"]:not([type="hidden"]):not([aria-hidden="true"]), input[type="password"]:not([name="hiddenPassword"]):not([type="hidden"]):not([aria-hidden="true"])';
const CAPTCHA_LOCATOR_SELECTOR =
  'iframe[src*="recaptcha"], iframe[title*="reCAPTCHA" i], .g-recaptcha, #captchaimg';
const NEXT_BTN_SELECTOR =
  '#identifierNext button, #identifierNext, button:has-text("Berikutnya"), button:has-text("Next")';

const CAPTCHA_TEXT_REGEX =
  /konfirmasi bahwa anda bukan robot|confirm you['’]?re not a robot|saya bukan robot|i['’]?m not a robot|ketik teks yang anda lihat|type the text you hear or see/i;
const ACCOUNT_INVALID_REGEX =
  /tidak dapat menemukan akun google anda|couldn['’]?t find your google account|akun anda telah dinonaktifkan|your account has been disabled/i;
const SIGNIN_RESPONSE_URL_REGEX =
  /\/_\/signin\/|\/AccountsSignInUi\/data\/batchexecute|\/v3\/signin\/challenge\/(pwd|recaptcha|captcha)/i;

// ============================================================================
// TERMINAL FORMATTING HELPERS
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
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatDuration(ms) {
  const sec = Math.max(0, ms / 1000);
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

function logItemResult(idx, total, workerId, email, status, elapsedMs, reason) {
  const ts = `${C.dim}[${nowTime()}]${C.reset}`;
  const progress = `${C.cyan}[${idx + 1}/${total}]${C.reset}`;
  const worker = `${C.bold}${C.brightCyan}[W${workerId}]${C.reset}`;
  const dur = formatDuration(elapsedMs);

  let statusText;
  if (status === 'LIVE') {
    statusText = `${C.brightGreen}✔ LIVE${C.reset}`;
  } else if (status === 'ERROR') {
    statusText = `${C.brightRed}✖ ERROR${C.reset}`;
  } else {
    statusText = `${C.brightRed}✖ DIE${C.reset}`;
  }

  console.log(`${ts} ${progress} ${worker} ${C.white}${email}${C.reset} -> ${statusText} ${C.dim}(${dur})${C.reset} - ${reason}`);
}

// ============================================================================
// CHROMIUM & FILE HELPERS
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
    // Ignore if playwright-core cannot resolve default executable
  }
  throw new Error('Binary Chromium tidak ditemukan! Install Chromium Termux atau set CHROMIUM_PATH.');
}

function loadEmailList() {
  const fileCandidates = ['emails.txt', 'email.txt', 'email'];
  let chosenPath = null;
  for (const name of fileCandidates) {
    const p = path.resolve(process.cwd(), name);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      chosenPath = p;
      break;
    }
  }

  if (!chosenPath) {
    throw new Error('File daftar email tidak ditemukan! Buat file "emails.txt" berisi email per baris.');
  }

  const rawLines = fs.readFileSync(chosenPath, 'utf-8').split(/\r?\n/);
  while (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
    rawLines.pop();
  }

  const emails = rawLines
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

  if (emails.length === 0) {
    throw new Error(`File "${path.basename(chosenPath)}" kosong.`);
  }

  return { filePath: chosenPath, emails, rawLines };
}

function loadNormalizedSetAndNormalizeTrailingNewline(targetPath) {
  const set = new Set();
  if (!fs.existsSync(targetPath)) {
    fs.writeFileSync(targetPath, '', 'utf-8');
    return set;
  }

  const raw = fs.readFileSync(targetPath, 'utf-8');
  if (raw.length > 0 && !raw.endsWith('\n')) {
    fs.appendFileSync(targetPath, '\n', 'utf-8');
  }
  for (const line of raw.split(/\r?\n/)) {
    const clean = line.trim().toLowerCase();
    if (clean) set.add(clean);
  }
  return set;
}

function createQueueFileManager(sourcePath, initialRawLines, livePath, diePath) {
  const remainingLines = [...initialRawLines];
  const liveSet = loadNormalizedSetAndNormalizeTrailingNewline(livePath);
  const dieSet = loadNormalizedSetAndNormalizeTrailingNewline(diePath);
  let writeChain = Promise.resolve();

  function enqueue(task) {
    const next = writeChain.then(task);
    writeChain = next.catch(() => {});
    return next;
  }

  async function rewriteSourceAtomically() {
    const content = remainingLines.length > 0 ? `${remainingLines.join('\n')}\n` : '';
    const tmpPath = `${sourcePath}.tmp`;
    try {
      await fs.promises.writeFile(tmpPath, content, 'utf-8');
      await fs.promises.rename(tmpPath, sourcePath);
    } catch {
      await fs.promises.unlink(tmpPath).catch(() => {});
      await fs.promises.writeFile(sourcePath, content, 'utf-8');
    }
  }

  return {
    recordResult(email, outcome) {
      if (outcome !== 'LIVE' && outcome !== 'DIE') {
        return Promise.resolve();
      }
      return enqueue(async () => {
        const norm = email.trim().toLowerCase();
        if (outcome === 'LIVE') {
          if (!liveSet.has(norm)) {
            liveSet.add(norm);
            await fs.promises.appendFile(livePath, `${email}\n`, 'utf-8');
          }
        } else {
          if (!dieSet.has(norm)) {
            dieSet.add(norm);
            await fs.promises.appendFile(diePath, `${email}\n`, 'utf-8');
          }
        }

        const rmIdx = remainingLines.findIndex((line) => line.trim().toLowerCase() === norm);
        if (rmIdx !== -1) {
          remainingLines.splice(rmIdx, 1);
          await rewriteSourceAtomically();
        }
      });
    },
    flush() {
      return writeChain;
    },
    remainingCount() {
      return remainingLines.filter((line) => {
        const t = line.trim();
        return t && !t.startsWith('#');
      }).length;
    },
  };
}

// ============================================================================
// BROWSER MANAGER (STATELESS CONTEXT + PERIODIC BROWSER RESTART)
// ============================================================================
function createBrowserManager(executablePath) {
  let browser = null;
  let activeLeases = 0;
  let completedInCycle = 0;
  let restartingPromise = null;
  const idleWaiters = [];

  const launchArgs = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-zygote',
    '--disable-blink-features=AutomationControlled',
    '--window-size=1280,900',
  ];

  async function launchFreshBrowser() {
    browser = await chromium.launch({
      executablePath,
      headless: HEADLESS,
      args: launchArgs,
    });
    completedInCycle = 0;
  }

  function waitForAllLeasesReleased() {
    if (activeLeases === 0) return Promise.resolve();
    return new Promise((resolve) => idleWaiters.push(resolve));
  }

  function notifyIfIdle() {
    if (activeLeases === 0 && idleWaiters.length > 0) {
      while (idleWaiters.length > 0) {
        const resolve = idleWaiters.shift();
        resolve();
      }
    }
  }

  async function restartBrowser() {
    if (restartingPromise) return restartingPromise;
    restartingPromise = (async () => {
      await waitForAllLeasesReleased();
      if (browser) {
        await browser.close().catch(() => {});
        browser = null;
      }
      await launchFreshBrowser();
    })();
    try {
      await restartingPromise;
    } finally {
      restartingPromise = null;
    }
  }

  return {
    async init() {
      await launchFreshBrowser();
    },

    async acquireLease() {
      while (true) {
        if (restartingPromise) {
          await restartingPromise;
          continue;
        }
        if (!browser || !browser.isConnected()) {
          await restartBrowser();
          continue;
        }
        if (completedInCycle >= BROWSER_RESTART_EVERY) {
          await restartBrowser();
          continue;
        }
        activeLeases += 1;
        return browser;
      }
    },

    releaseLease() {
      activeLeases = Math.max(0, activeLeases - 1);
      completedInCycle += 1;
      notifyIfIdle();
    },

    async close() {
      if (restartingPromise) {
        await restartingPromise.catch(() => {});
      }
      if (browser) {
        await browser.close().catch(() => {});
        browser = null;
      }
    },
  };
}

// ============================================================================
// CORE CHECKER LOGIC (FAST NAVIGATION + PROMISE.RACE)
// ============================================================================
function startOutcomeWaiter(page, timeoutMs) {
  let settled = false;
  let timer = null;

  const pwdLoc = page.locator(PWD_SELECTOR).first();
  const captchaLoc = page.locator(CAPTCHA_LOCATOR_SELECTOR).first();
  const captchaTextLoc = page.getByText(CAPTCHA_TEXT_REGEX).first();
  const invalidLoc = page.getByText(ACCOUNT_INVALID_REGEX).first();

  const neverSettle = new Promise(() => {});

  const mapRacer = (promise, resolver) =>
    promise.then(
      () => (settled ? neverSettle : resolver()),
      () => neverSettle
    );

  const responseWaiter = (async () => {
    const deadline = Date.now() + timeoutMs;
    while (!settled && Date.now() < deadline) {
      const remaining = Math.max(100, deadline - Date.now());
      const res = await page
        .waitForResponse(
          (r) =>
            SIGNIN_RESPONSE_URL_REGEX.test(r.url()) &&
            r.status() >= 200 &&
            r.status() < 500,
          { timeout: remaining }
        )
        .catch(() => null);

      if (!res || settled) break;

      const url = res.url().toLowerCase();
      if (url.includes('/challenge/pwd')) {
        return { status: 'live', reason: 'Kolom password tersedia (response)' };
      }
      if (url.includes('/challenge/recaptcha') || url.includes('/challenge/captcha')) {
        return { status: 'die', reason: 'Terkena verifikasi Captcha (reCAPTCHA)' };
      }

      const body = await res.text().catch(() => '');
      if (!body) continue;

      if (ACCOUNT_INVALID_REGEX.test(body)) {
        return { status: 'die', reason: 'Email tidak ditemukan atau dinonaktifkan (response)' };
      }
      if (CAPTCHA_TEXT_REGEX.test(body) || /\/challenge\/recaptcha\b/i.test(body)) {
        return { status: 'die', reason: 'Terkena verifikasi Captcha (response)' };
      }
      if (/\/challenge\/pwd\b/i.test(body)) {
        return { status: 'live', reason: 'Kolom password tersedia (response)' };
      }
    }
    return neverSettle;
  })();

  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => {
      resolve({
        status: 'die',
        isTimeout: true,
        reason: `Timeout menunggu respons Google (${page.url().split('?')[0]})`,
      });
    }, timeoutMs);
    if (timer.unref) timer.unref();
  });

  const racePromise = Promise.race([
    responseWaiter,
    mapRacer(pwdLoc.waitFor({ state: 'visible', timeout: timeoutMs }), () => ({
      status: 'live',
      reason: 'Kolom password tersedia',
    })),
    mapRacer(captchaLoc.waitFor({ state: 'visible', timeout: timeoutMs }), () => ({
      status: 'die',
      reason: 'Terkena verifikasi Captcha (Saya bukan robot)',
    })),
    mapRacer(captchaTextLoc.waitFor({ state: 'visible', timeout: timeoutMs }), () => ({
      status: 'die',
      reason: 'Terkena verifikasi Captcha (Saya bukan robot)',
    })),
    mapRacer(invalidLoc.waitFor({ state: 'visible', timeout: timeoutMs }), () => ({
      status: 'die',
      reason: 'Email tidak ditemukan atau dinonaktifkan',
    })),
    timeoutPromise,
  ]).finally(() => {
    settled = true;
    if (timer) clearTimeout(timer);
  });

  return racePromise;
}

async function openIdentifierInput(page) {
  await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const firstInput = page.locator(EMAIL_INPUT_SELECTOR).first();
  const hasEmailBox = await firstInput
    .waitFor({ state: 'visible', timeout: 6000 })
    .then(() => true)
    .catch(() => false);

  if (hasEmailBox) {
    return firstInput;
  }

  await page.goto(FALLBACK_IDENTIFIER_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const fallbackInput = page.locator(EMAIL_INPUT_SELECTOR).first();
  await fallbackInput.waitFor({ state: 'visible', timeout: 15000 });
  return fallbackInput;
}

async function checkEmailStatus(page, email) {
  const input = await openIdentifierInput(page);

  await input.fill(email, { timeout: 8000 });
  const currentVal = await input.inputValue().catch(() => '');
  if (currentVal !== email) {
    await input.click({ force: true, timeout: 4000 }).catch(() => {});
    await input.fill(email, { timeout: 8000 });
  }

  // Mulai pantau respons & locator sebelum submit agar respons cepat tidak terlewat
  const outcomePromise = startOutcomeWaiter(page, CHECK_TIMEOUT_MS);

  const nextBtn = page.locator(NEXT_BTN_SELECTOR).first();
  if (await nextBtn.isVisible().catch(() => false)) {
    await nextBtn.click({ timeout: 5000 }).catch(async () => {
      await nextBtn.click({ force: true, timeout: 4000 }).catch(async () => {
        await input.press('Enter');
      });
    });
  } else {
    await input.press('Enter');
  }

  return outcomePromise;
}

// ============================================================================
// MAIN WORKER POOL RUNNER
// ============================================================================
async function main() {
  const { filePath, emails, rawLines } = loadEmailList();
  const sourceFileName = path.basename(filePath);
  const executablePath = resolveChromiumExecutable();
  const startedAt = Date.now();

  const livePath = path.resolve(process.cwd(), 'live.txt');
  const diePath = path.resolve(process.cwd(), 'die.txt');
  const fileManager = createQueueFileManager(filePath, rawLines, livePath, diePath);

  const activeConcurrency = Math.min(CONCURRENCY, emails.length);

  console.log(
    `${C.dim}[${nowTime()}]${C.reset} ${C.brightCyan}▶${C.reset} Mulai cek ${C.white}${emails.length}${C.reset} email (${sourceFileName}) | ${C.brightCyan}${activeConcurrency} worker${C.reset}`
  );

  const browserManager = createBrowserManager(executablePath);
  await browserManager.init();

  let nextIndex = 0;
  let liveCount = 0;
  let dieCount = 0;
  let errorCount = 0;
  let interrupted = false;

  const handleSignal = async (signal) => {
    if (interrupted) return;
    interrupted = true;
    console.log(
      `${C.dim}[${nowTime()}]${C.reset} ${C.brightYellow}⚠${C.reset} Dihentikan (${signal}) | LIVE: ${liveCount} | DIE: ${dieCount} | ERROR/RETRY: ${errorCount}`
    );
    await fileManager.flush();
    await browserManager.close();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);

  async function runWorker(workerId) {
    while (!interrupted) {
      const idx = nextIndex;
      if (idx >= emails.length) break;
      nextIndex += 1;

      const email = emails[idx];
      const itemStart = Date.now();

      let context = null;
      let page = null;
      let leased = false;

      try {
        const browser = await browserManager.acquireLease();
        leased = true;

        context = await browser.newContext({
          locale: 'id-ID',
          viewport: { width: 1280, height: 900 },
          userAgent:
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        });

        await context.addInitScript(() => {
          Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        });

        await context.route('**/*', (route) => {
          if (BLOCKED_RESOURCE_TYPES.has(route.request().resourceType())) {
            return route.abort();
          }
          return route.continue();
        });

        page = await context.newPage();
        page.setDefaultTimeout(CHECK_TIMEOUT_MS);

        const result = await checkEmailStatus(page, email);
        const elapsedMs = Date.now() - itemStart;

        if (result.status === 'live') {
          await fileManager.recordResult(email, 'LIVE');
          liveCount += 1;
          logItemResult(idx, emails.length, workerId, email, 'LIVE', elapsedMs, result.reason);
        } else if (result.isTimeout) {
          errorCount += 1;
          logItemResult(
            idx,
            emails.length,
            workerId,
            email,
            'ERROR',
            elapsedMs,
            `${result.reason} (tetap di ${sourceFileName})`
          );
        } else {
          await fileManager.recordResult(email, 'DIE');
          dieCount += 1;
          logItemResult(idx, emails.length, workerId, email, 'DIE', elapsedMs, result.reason);
        }
      } catch (err) {
        const elapsedMs = Date.now() - itemStart;
        errorCount += 1;
        logItemResult(
          idx,
          emails.length,
          workerId,
          email,
          'ERROR',
          elapsedMs,
          `${err.message} (tetap di ${sourceFileName})`
        );
      } finally {
        if (page) {
          await page.close().catch(() => {});
        }
        if (context) {
          await context.close().catch(() => {});
        }
        if (leased) {
          browserManager.releaseLease();
        }
      }
    }
  }

  try {
    const workers = Array.from({ length: activeConcurrency }, (_, i) => runWorker(i + 1));
    await Promise.all(workers);
    await fileManager.flush();
  } finally {
    process.off('SIGINT', handleSignal);
    process.off('SIGTERM', handleSignal);
    await browserManager.close();
  }

  const totalChecked = liveCount + dieCount + errorCount;
  const remaining = fileManager.remainingCount();
  console.log(
    `${C.dim}[${nowTime()}]${C.reset} ${C.brightGreen}✔${C.reset} Selesai: ${totalChecked}/${emails.length} diproses (${formatDuration(Date.now() - startedAt)}) | ${C.brightGreen}LIVE: ${liveCount}${C.reset} (live.txt) | ${C.brightRed}DIE: ${dieCount}${C.reset} (die.txt) | ${C.brightYellow}ERROR/TIMEOUT: ${errorCount}${C.reset} (sisa ${remaining} di ${sourceFileName})`
  );
}

main().catch((err) => {
  console.error(`${C.dim}[${nowTime()}]${C.reset} ${C.brightRed}✖ Fatal error: ${err.message}${C.reset}`);
  process.exit(1);
});
