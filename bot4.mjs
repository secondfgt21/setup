/**
 * Muse from Meta (APK Native Android) Auto-Register & Waitlist Bot
 * Mengontrol langsung aplikasi Android "Muse from Meta" (com.facebook.aura)
 * yang sudah terinstal di HP melalui ADB (Wireless Debugging) atau Root (su).
 *
 * Persiapan sekali di Termux (tanpa root):
 *   pkg install android-tools -y
 *   Aktifkan Opsi Pengembang -> Debugging Nirkabel (Wireless Debugging)
 *   adb pair 127.0.0.1:<PORT_PAIR>
 *   adb connect 127.0.0.1:<PORT_CONNECT>
 *
 * Jalankan: node bot4.mjs
 * Opsional override package APK: MUSE_PKG=com.facebook.aura node bot4.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';

const TARGET_PKG_DEFAULT = process.env.MUSE_PKG || 'com.facebook.aura';
const TARGET_BIRTH_YEAR = 2000;
const CLEAR_APP_DATA_EACH_ACCOUNT = true;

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
  const day = crypto.randomInt(1, 29);
  const month = crypto.randomInt(1, 13);
  return { firstName, lastName, day, month, year: TARGET_BIRTH_YEAR };
}

// ============================================================================
// TERMINAL UI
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
    console.log('');
    console.log(`${C.brightCyan}┌─────────────────────────────────────────────────────────┐${C.reset}`);
    console.log(`${C.brightCyan}│${C.reset} ${C.bold}${C.white}MUSE FROM META — NATIVE APK BOT (ADB / ROOT TERMUX)${C.reset}    ${C.brightCyan}│${C.reset}`);
    console.log(`${C.brightCyan}│${C.reset} ${C.dim}Package: ${TARGET_PKG_DEFAULT} • Pastikan Proton VPN HP Aktif${C.reset}  ${C.brightCyan}│${C.reset}`);
    console.log(`${C.brightCyan}└─────────────────────────────────────────────────────────┘${C.reset}`);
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

function promptInput(question) {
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
// DRIVER KONTROL ANDROID (ADB WIRELESS DEBUGGING / ROOT SU)
// ============================================================================
function detectAndroidDriver() {
  // 1. Cek ADB
  try {
    const out = execFileSync('adb', ['devices'], { encoding: 'utf8', timeout: 4000 });
    const lines = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('List of devices'));
    const online = lines.find((l) => /\bdevice$/.test(l));
    if (online) {
      const serial = online.split(/\s+/)[0];
      return {
        mode: 'adb',
        serial,
        shell(cmd, timeout = 12000) {
          return execFileSync('adb', ['-s', serial, 'shell', cmd], {
            encoding: 'utf8',
            timeout,
            maxBuffer: 8 * 1024 * 1024,
          });
        },
        pull(remotePath, localPath) {
          execFileSync('adb', ['-s', serial, 'pull', remotePath, localPath], {
            encoding: 'utf8',
            timeout: 10000,
          });
        },
      };
    }
  } catch {
    // adb belum terpasang / belum tersambung
  }

  // 2. Cek Shizuku (rish) bila adb pair bermasalah di HyperOS/Termux
  const rishCandidates = [
    process.env.RISH_PATH,
    path.resolve(process.cwd(), 'rish'),
    '/data/data/com.termux/files/usr/bin/rish',
  ].filter(Boolean);

  for (const rishBin of rishCandidates) {
    if (!fs.existsSync(rishBin)) continue;
    try {
      const rishDir = path.dirname(rishBin);
      const dexPath = path.join(rishDir, 'rish_shizuku.dex');
      try {
        const scriptBody = fs.readFileSync(rishBin, 'utf8');
        if (scriptBody.includes('RISH_APPLICATION_ID="PKG"') || scriptBody.includes("RISH_APPLICATION_ID='PKG'")) {
          fs.writeFileSync(
            rishBin,
            scriptBody
              .replace(/RISH_APPLICATION_ID="PKG"/g, 'RISH_APPLICATION_ID="com.termux"')
              .replace(/RISH_APPLICATION_ID='PKG'/g, "RISH_APPLICATION_ID='com.termux'")
          );
        }
        fs.chmodSync(rishBin, 0o755);
        if (fs.existsSync(dexPath)) {
          fs.chmodSync(dexPath, 0o400);
        }
      } catch {
        // Ignore permission fix failures on read-only paths
      }

      const rishEnv = {
        ...process.env,
        RISH_APPLICATION_ID: process.env.RISH_APPLICATION_ID || 'com.termux',
      };
      const idOut = execFileSync('sh', [rishBin, '-c', 'id'], {
        encoding: 'utf8',
        timeout: 4000,
        env: rishEnv,
      });
      if (/uid=(0|2000)/.test(idOut)) {
        return {
          mode: 'shizuku-rish',
          serial: 'rish',
          shell(cmd, timeout = 12000) {
            return execFileSync('sh', [rishBin, '-c', cmd], {
              encoding: 'utf8',
              timeout,
              maxBuffer: 8 * 1024 * 1024,
              env: rishEnv,
            });
          },
          pull(remotePath, localPath) {
            execFileSync('sh', [rishBin, '-c', `cp "${remotePath}" "${localPath}"`], {
              encoding: 'utf8',
              timeout: 8000,
              env: rishEnv,
            });
          },
        };
      }
    } catch {
      // Shizuku belum berjalan
    }
  }

  // 3. Fallback cek Root (su)
  try {
    const idOut = execFileSync('su', ['-c', 'id'], { encoding: 'utf8', timeout: 3000 });
    if (/uid=0/.test(idOut)) {
      return {
        mode: 'su',
        serial: 'local-root',
        shell(cmd, timeout = 12000) {
          return execFileSync('su', ['-c', cmd], {
            encoding: 'utf8',
            timeout,
            maxBuffer: 8 * 1024 * 1024,
          });
        },
        pull(remotePath, localPath) {
          execFileSync('su', ['-c', `cp "${remotePath}" "${localPath}"`], {
            encoding: 'utf8',
            timeout: 8000,
          });
        },
      };
    }
  } catch {
    // Tidak root
  }

  throw new Error(
    [
      'ADB / Shizuku belum terhubung dan perangkat tidak root.',
      'Cara 1 (ADB Termux):',
      '  adb kill-server && adb start-server',
      '  adb pair 192.168.x.x:<PORT_PAIR>   (masukkan kode 6 digit saat diminta)',
      '  adb connect 192.168.x.x:<PORT_UTAMA>',
      'Cara 2 (Shizuku - paling stabil di POCO/HyperOS bila adb pair error):',
      '  Aktifkan Shizuku -> Export files (rish & rish_shizuku.dex) ke folder ~/gpay-closer/',
      '  Lalu jalankan ulang: node bot4.mjs',
    ].join('\n')
  );
}

function resolveInstalledMusePackage(driver) {
  const candidates = [TARGET_PKG_DEFAULT, 'com.facebook.aura', 'com.meta.muse'];
  for (const pkg of candidates) {
    try {
      const out = driver.shell(`pm path ${pkg}`).trim();
      if (out.includes('package:')) return pkg;
    } catch {
      // Ignore
    }
  }

  try {
    const list = driver.shell('pm list packages');
    const matched = list
      .split(/\r?\n/)
      .map((l) => l.replace(/^package:/, '').trim())
      .find((p) => /aura|muse/i.test(p));
    if (matched) return matched;
  } catch {
    // Ignore
  }

  throw new Error(
    `APK Muse from Meta (${TARGET_PKG_DEFAULT}) belum terinstal di HP! Instal dulu APK-nya lalu coba lagi.`
  );
}

function getScreenSize(driver) {
  try {
    const out = driver.shell('wm size');
    const m = out.match(/Override size:\s*(\d+)x(\d+)/i) || out.match(/Physical size:\s*(\d+)x(\d+)/i);
    if (m) return { width: Number(m[1]), height: Number(m[2]) };
  } catch {
    // Ignore
  }
  return { width: 1080, height: 2400 };
}

// ============================================================================
// UIAUTOMATOR XML PARSER & INTERAKSI APK
// ============================================================================
function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#10;/g, '\n')
    .replace(/&#13;/g, '\r')
    .replace(/&amp;/g, '&');
}

function parseUiXml(xml) {
  const nodes = [];
  for (const match of xml.matchAll(/<node\s+([^>]+?)\s*\/?>/g)) {
    const attrStr = match[1];
    const attrs = {};
    for (const am of attrStr.matchAll(/([a-zA-Z0-9_-]+)="([^"]*)"/g)) {
      attrs[am[1]] = decodeXmlEntities(am[2]);
    }
    const bMatch = (attrs.bounds || '').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    if (!bMatch) continue;
    const x1 = Number(bMatch[1]);
    const y1 = Number(bMatch[2]);
    const x2 = Number(bMatch[3]);
    const y2 = Number(bMatch[4]);
    if (x2 <= x1 || y2 <= y1) continue;

    nodes.push({
      text: attrs.text || '',
      desc: attrs['content-desc'] || '',
      id: attrs['resource-id'] || '',
      cls: attrs.class || '',
      pkg: attrs.package || '',
      clickable: attrs.clickable === 'true',
      enabled: attrs.enabled !== 'false',
      focused: attrs.focused === 'true',
      scrollable: attrs.scrollable === 'true',
      bounds: { x1, y1, x2, y2 },
      cx: Math.round((x1 + x2) / 2),
      cy: Math.round((y1 + y2) / 2),
      label: `${attrs.text || ''} ${attrs['content-desc'] || ''}`.trim(),
    });
  }
  return nodes;
}

async function dumpUiNodes(driver) {
  const xmlRemote = '/data/local/tmp/muse_ui.xml';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = driver.shell(`uiautomator dump ${xmlRemote} >/dev/null 2>&1 && cat ${xmlRemote}`);
      if (res && res.includes('<hierarchy')) {
        return parseUiXml(res);
      }
    } catch {
      // Retry bila animasi sedang berjalan
    }
    await sleep(600);
  }
  return [];
}

function findNode(nodes, predicate) {
  return nodes.find((n) => n.enabled && predicate(n)) || null;
}

function findAllNodes(nodes, predicate) {
  return nodes.filter((n) => n.enabled && predicate(n));
}

async function waitForUi(driver, matcherFn, timeoutMs = 25000, pollMs = 900) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const nodes = await dumpUiNodes(driver);
    const hit = matcherFn(nodes);
    if (hit) return { hit, nodes };
    await sleep(pollMs);
  }
  return null;
}

function tapCoords(driver, x, y) {
  driver.shell(`input tap ${Math.round(x)} ${Math.round(y)}`);
}

function swipeCoords(driver, x1, y1, x2, y2, durationMs = 350) {
  driver.shell(`input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`);
}

function escapeAndroidInputText(text) {
  // Pada `adb shell input text`, spasi menjadi %s dan karakter shell di-escape
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/ /g, '%s')
    .replace(/([\"'`$&;()<>|*?[\]#~!])/g, '\\$1');
}

async function typeIntoNode(driver, node, text, clearFirst = true) {
  tapCoords(driver, node.cx, node.cy);
  await sleep(350);
  if (clearFirst && node.text && node.text.length > 0) {
    // Select all + delete
    driver.shell('input keyevent 29 --longpress >/dev/null 2>&1 || true');
    for (let i = 0; i < Math.min(node.text.length + 4, 40); i++) {
      driver.shell('input keyevent 67');
    }
    await sleep(200);
  }
  const escaped = escapeAndroidInputText(text);
  driver.shell(`input text ${escaped}`);
  await sleep(350);
}

function captureApkScreenshot(driver, tag) {
  const filename = `muse-apk-${tag}-${Date.now()}.png`;
  const remotePath = `/data/local/tmp/${filename}`;
  const localPath = path.resolve(process.cwd(), filename);
  try {
    driver.shell(`screencap -p ${remotePath}`);
    driver.pull(remotePath, localPath);
    try {
      driver.shell(`rm -f ${remotePath}`);
    } catch {
      // Ignore
    }
    const dlDir = '/storage/emulated/0/Download';
    if (fs.existsSync(dlDir)) {
      fs.copyFileSync(localPath, path.join(dlDir, filename));
    }
    return filename;
  } catch {
    return null;
  }
}

function saveSuccessRecord(email, profile) {
  const dd = String(profile.day).padStart(2, '0');
  const mm = String(profile.month).padStart(2, '0');
  const line = `${email} | ${profile.firstName} ${profile.lastName} | ${dd}-${mm}-${profile.year}\n`;
  fs.appendFileSync(path.resolve(process.cwd(), 'muse-berhasil.txt'), line, 'utf-8');
}

// ============================================================================
// HELPER PILIH TANGGAL LAHIR DI APK (HARI, BULAN, TAHUN)
// ============================================================================
async function selectDropdownInApk(driver, screen, triggerRegex, optionRegex, scrollDownCount = 0) {
  let nodes = await dumpUiNodes(driver);
  const trigger = findNode(nodes, (n) => triggerRegex.test(n.label) || triggerRegex.test(n.id));
  if (!trigger) return false;

  tapCoords(driver, trigger.cx, trigger.cy);
  await sleep(800);

  for (let s = 0; s <= scrollDownCount; s++) {
    nodes = await dumpUiNodes(driver);
    const opt = findNode(nodes, (n) => optionRegex.test(n.text.trim()) || optionRegex.test(n.desc.trim()));
    if (opt) {
      tapCoords(driver, opt.cx, opt.cy);
      await sleep(500);
      return true;
    }
    // Scroll ke bawah (swipe jari ke atas)
    swipeCoords(driver, screen.width / 2, screen.height * 0.68, screen.width / 2, screen.height * 0.34, 320);
    await sleep(450);
  }
  return false;
}

// ============================================================================
// ALUR UTAMA PER AKUN DI APK MUSE FROM META
// ============================================================================
async function processApkAccount(driver, pkg, screen, email, idx, total) {
  ui.step(`AKUN ${idx + 1}/${total}`, `Memproses ${email} di APK ${pkg}...`);

  // 1. Bersihkan cache/data APK agar sesi selalu baru, lalu buka APK
  if (CLEAR_APP_DATA_EACH_ACCOUNT) {
    ui.sub('Reset data aplikasi Muse agar mulai sesi baru...');
    driver.shell(`pm clear ${pkg}`);
    await sleep(800);
  } else {
    driver.shell(`am force-stop ${pkg}`);
    await sleep(500);
  }

  ui.sub(`Membuka aplikasi ${pkg}...`);
  driver.shell(`monkey -p ${pkg} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
  await sleep(2500);

  // Tangani dialog permission Android & tombol awal hingga kolom email muncul
  const emailPromptRegex = /email|surel|masukkan email|enter.*email/i;
  let emailBox = null;

  for (let w = 0; w < 22; w++) {
    const nodes = await dumpUiNodes(driver);

    // Permission dialog sistem Android
    const allowBtn = findNode(
      nodes,
      (n) =>
        /com\.android\.permissioncontroller|packageinstaller/i.test(n.pkg) &&
        /izinkan|allow|saat aplikasi digunakan|while using/i.test(n.label)
    );
    if (allowBtn) {
      tapCoords(driver, allowBtn.cx, allowBtn.cy);
      await sleep(1000);
      continue;
    }

    emailBox = findNode(
      nodes,
      (n) =>
        /EditText/i.test(n.cls) &&
        (emailPromptRegex.test(n.label) || /email|surel/i.test(n.id) || nodes.some((m) => emailPromptRegex.test(m.label)))
    );
    if (emailBox) break;

    const startBtn = findNode(nodes, (n) =>
      /lanjutkan dengan email|continue with email|daftar|sign up|mulai|get started|masuk|log in/i.test(n.label)
    );
    if (startBtn) {
      ui.sub(`Tap tombol awal: "${startBtn.label}"`);
      tapCoords(driver, startBtn.cx, startBtn.cy);
      await sleep(1800);
      continue;
    }

    await sleep(1000);
  }

  if (!emailBox) {
    const shot = captureApkScreenshot(driver, 'step1-email');
    throw new Error(`Kolom email di APK tidak muncul.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  // 2 & 3. Isi Email & Tap Lanjut
  ui.sub(`Mengisi email: ${email}`);
  await typeIntoNode(driver, emailBox, email, true);

  const nodesAfterEmail = await dumpUiNodes(driver);
  const nextBtn = findNode(nodesAfterEmail, (n) =>
    /^\s*(lanjut|lanjutkan|berikutnya|next|continue|kirim|submit)\s*$/i.test(n.label)
  );
  if (nextBtn) {
    tapCoords(driver, nextBtn.cx, nextBtn.cy);
  } else {
    driver.shell('input keyevent 66'); // Enter
  }

  // 4. Tunggu layar OTP ("Masukkan kode Anda untuk mendaftar")
  const otpWait = await waitForUi(
    driver,
    (nodes) =>
      nodes.some((n) =>
        /masukkan kode|enter your code|kode 6 digit|6-digit code|kirim ulang kode|resend code/i.test(n.label)
      ),
    25000,
    1000
  );
  if (!otpWait) {
    const shot = captureApkScreenshot(driver, 'step4-otp');
    throw new Error(`Layar input OTP tidak muncul di APK.${shot ? ` Screenshot: ${shot}` : ''}`);
  }
  ui.ok(`Layar OTP muncul untuk ${email}`);

  // Catat activity Muse yang sedang terbuka sebelum pindah ke Termux
  let museResumeComponent = '';
  try {
    const focusOut = driver.shell('dumpsys window | grep -E "mCurrentFocus|mFocusedApp" || true');
    const compMatch = focusOut.match(new RegExp(`(${pkg.replace(/\./g, '\\.')}/[^\\s}]+)`));
    if (compMatch) museResumeComponent = compMatch[1];
  } catch {
    // Ignore
  }

  // Kirim notifikasi + bunyi + bawa Termux ke depan agar user bebas cek email OTP di HP
  try {
    driver.shell(
      `cmd notification post -S bigtext -t "Muse Bot Butuh OTP" "muse_bot_otp" "Cek OTP untuk ${email}, lalu ketik di Termux." >/dev/null 2>&1 || true`
    );
    driver.shell('am start -n com.termux/.app.TermuxActivity >/dev/null 2>&1 || true');
  } catch {
    // Ignore
  }
  process.stdout.write('\x07');
  ui.sub('Layar HP dibebaskan sementara—silakan cek email OTP lalu ketik di Termux.');

  const otp = await promptInput(`\n${C.brightYellow}👉 Masukkan OTP 6 digit untuk ${email}: ${C.reset}`);
  if (!/^\d{6}$/.test(otp)) {
    throw new Error(`OTP tidak valid ("${otp}"). Harus 6 digit angka.`);
  }

  // Kembalikan APK Muse ke layar depan tanpa mereset halaman OTP
  ui.sub('Mengembalikan layar APK Muse untuk memasukkan OTP...');
  try {
    if (museResumeComponent) {
      driver.shell(
        `am start -n ${museResumeComponent} --activity-single-top --activity-reorder-to-front >/dev/null 2>&1 || monkey -p ${pkg} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`
      );
    } else {
      driver.shell(`monkey -p ${pkg} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
    }
  } catch {
    // Ignore
  }

  const otpReadyAgain = await waitForUi(
    driver,
    (nodes) =>
      nodes.some(
        (n) =>
          /EditText/i.test(n.cls) ||
          /masukkan kode|enter your code|kirim ulang kode|resend code/i.test(n.label)
      ),
    10000,
    700
  );
  if (!otpReadyAgain) {
    throw new Error('Gagal kembali ke layar input OTP di APK Muse.');
  }

  // 5. Masukkan OTP & tunggu auto-submit / tap Konfirmasi
  const nodesOtp = otpReadyAgain.nodes;
  const otpEditBoxes = findAllNodes(nodesOtp, (n) => /EditText/i.test(n.cls));
  if (otpEditBoxes.length >= 6) {
    ui.sub(`Mengisi 6 kotak OTP (${otp})...`);
    for (let i = 0; i < 6; i++) {
      await typeIntoNode(driver, otpEditBoxes[i], otp[i], false);
    }
  } else if (otpEditBoxes.length >= 1) {
    ui.sub(`Mengisi OTP (${otp})...`);
    await typeIntoNode(driver, otpEditBoxes[0], otp, true);
  } else {
    throw new Error('Kotak input OTP di APK tidak ditemukan.');
  }

  await sleep(1200);

  // Tunggu auto-submit ("Mengonfirmasi...") atau tap Konfirmasi jika aktif
  for (let c = 0; c < 8; c++) {
    const curNodes = await dumpUiNodes(driver);
    if (
      curNodes.some((n) =>
        /selesaikan pembuatan akun|finish creating your account|nama depan|first name|gabung ke daftar tunggu|anda dalam daftar tunggu/i.test(
          n.label
        )
      )
    ) {
      break;
    }
    if (curNodes.some((n) => /mengonfirmasi|confirming|memverifikasi/i.test(n.label))) {
      await sleep(1200);
      continue;
    }
    const confBtn = findNode(curNodes, (n) => /^\s*(konfirmasi|confirm|verifikasi|verify)\s*$/i.test(n.label));
    if (confBtn) {
      tapCoords(driver, confBtn.cx, confBtn.cy);
      break;
    }
    await sleep(800);
  }

  // 6. Tunggu Form Profil ("Selesaikan pembuatan akun Anda") atau langsung Daftar Tunggu
  const postOtp = await waitForUi(
    driver,
    (nodes) =>
      nodes.some((n) =>
        /selesaikan pembuatan akun|finish creating your account|nama depan|first name|gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i.test(
          n.label
        )
      ),
    40000,
    1000
  );

  if (!postOtp) {
    const shot = captureApkScreenshot(driver, 'step6-profile');
    throw new Error(`Timeout menunggu form pembuatan akun.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  const profile = generateIndonesianProfile();

  const alreadyAtWaitlist = postOtp.nodes.some((n) =>
    /gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i.test(n.label)
  );

  if (!alreadyAtWaitlist) {
    ui.sub(
      `Mengisi profil: ${profile.firstName} ${profile.lastName} | Tgl: ${profile.day}-${profile.month}-${profile.year}`
    );
    const editFields = findAllNodes(postOtp.nodes, (n) => /EditText/i.test(n.cls));
    if (editFields.length < 2) {
      const shot = captureApkScreenshot(driver, 'step6-inputs');
      throw new Error(`Kolom Nama depan / belakang di APK tidak ditemukan.${shot ? ` Screenshot: ${shot}` : ''}`);
    }

    await typeIntoNode(driver, editFields[0], profile.firstName, true);
    await typeIntoNode(driver, editFields[1], profile.lastName, true);

    // Pilih Hari (1-28), Bulan (1-12), Tahun (2000)
    const mMeta = MONTH_META[profile.month];
    await selectDropdownInApk(driver, screen, /^(?:hari|day|[1-9]|[12]\d|3[01])$/i, new RegExp(`^0?${profile.day}$`, 'i'), 4);
    await selectDropdownInApk(
      driver,
      screen,
      /^(?:bulan|month|januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|january|february|march|may|june|july|august|october|december)$/i,
      new RegExp(`^(${mMeta.id}|${mMeta.en}|0?${profile.month})$`, 'i'),
      3
    );
    await selectDropdownInApk(driver, screen, /^(?:tahun|year|19\d\d|20\d\d)$/i, /^2000$/, 10);

    const nodesBeforeSubmit = await dumpUiNodes(driver);
    const submitProfileBtn = findNode(nodesBeforeSubmit, (n) =>
      /^\s*(konfirmasi|confirm|simpan|save|daftar|sign up)\s*$/i.test(n.label)
    );
    if (!submitProfileBtn) {
      const shot = captureApkScreenshot(driver, 'step6-confirm');
      throw new Error(`Tombol "Konfirmasi" profil tidak ditemukan.${shot ? ` Screenshot: ${shot}` : ''}`);
    }
    tapCoords(driver, submitProfileBtn.cx, submitProfileBtn.cy);
  }

  // 7. Tunggu "Gabung ke daftar tunggu" atau langsung "Anda dalam daftar tunggu"
  const waitlistScreen = await waitForUi(
    driver,
    (nodes) =>
      nodes.some((n) =>
        /gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i.test(n.label)
      ),
    45000,
    1000
  );

  if (!waitlistScreen) {
    const shot = captureApkScreenshot(driver, 'step7-waitlist');
    throw new Error(`Halaman Daftar Tunggu tidak muncul.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  const alreadyDone = waitlistScreen.nodes.some((n) =>
    /anda dalam daftar tunggu|you['’]?re on the waitlist|you are on the waitlist/i.test(n.label)
  );

  if (!alreadyDone) {
    const joinBtn = findNode(waitlistScreen.nodes, (n) =>
      /gabung ke daftar tunggu|join the waitlist|join waitlist/i.test(n.label)
    );
    if (!joinBtn) {
      throw new Error('Tombol "Gabung ke daftar tunggu" tidak ditemukan.');
    }
    ui.sub('Tap "Gabung ke daftar tunggu"...');
    tapCoords(driver, joinBtn.cx, joinBtn.cy);

    // 8. Verifikasi "Anda dalam daftar tunggu"
    const finalWait = await waitForUi(
      driver,
      (nodes) =>
        nodes.some((n) =>
          /anda dalam daftar tunggu|you['’]?re on the waitlist|you are on the waitlist/i.test(n.label)
        ),
      35000,
      1000
    );
    if (!finalWait) {
      const shot = captureApkScreenshot(driver, 'step8-final');
      throw new Error(`Belum berubah ke "Anda dalam daftar tunggu".${shot ? ` Screenshot: ${shot}` : ''}`);
    }
  }

  saveSuccessRecord(email, profile);
  ui.ok(`BERHASIL! ${email} -> Anda dalam daftar tunggu (tersimpan di muse-berhasil.txt)`);
}

// ============================================================================
// ENTRYPOINT
// ============================================================================
async function main() {
  ui.banner();

  const driver = detectAndroidDriver();
  ui.ok(`Terhubung ke Android via ${driver.mode.toUpperCase()} (${driver.serial})`);

  const pkg = resolveInstalledMusePackage(driver);
  ui.ok(`APK Muse terdeteksi: ${pkg}`);

  const screen = getScreenSize(driver);
  ui.sub(`Resolusi layar HP: ${screen.width}x${screen.height}`);

  const rawArg = process.argv.slice(2).join(' ').trim();
  const emailInput =
    rawArg ||
    (await promptInput(
      `\n${C.brightCyan}👉 Masukkan email (bisa banyak dipisah koma, mis. a@x.com,b@x.com): ${C.reset}`
    ));

  const emails = emailInput
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);

  if (emails.length === 0) {
    throw new Error('Email belum dimasukkan.');
  }

  let okCount = 0;
  for (let i = 0; i < emails.length; i++) {
    try {
      await processApkAccount(driver, pkg, screen, emails[i], i, emails.length);
      okCount += 1;
    } catch (err) {
      ui.fail(`Gagal (${emails[i]}): ${err.message}`);
    }
  }

  console.log('');
  ui.ok(`Selesai: ${okCount}/${emails.length} akun berhasil masuk daftar tunggu.`);
}

main().catch((err) => {
  ui.fail(err.message);
  process.exitCode = 1;
});
