/**
 * Muse from Meta — Clone Hub Bulk Auto-Register & Waitlist Bot
 * Mengontrol aplikasi Clone Hub (com.multibox.clone.hub) & Muse (com.facebook.aura)
 * langsung di HP Android via ADB Wireless Debugging atau Shizuku (rish).
 *
 * Alur Bulk (misal 5 akun):
 *   1. Buka Clone Hub -> cari Muse -> tekan tahan -> klik "Clone next space" 5x
 *      dan catat nomor space clone (mis. Clone 12 - 16).
 *   2. Buka tiap Muse Clone (#12 .. #16) satu per satu -> isi email -> sampai muncul layar OTP.
 *   3. Bawa Termux ke depan -> minta user input semua OTP sekaligus (dipisah koma).
 *   4. Buka ulang tiap Muse Clone (#12 .. #16) -> masukkan OTP -> isi Nama random Indonesia
 *      & Tanggal Lahir random (1-28 / 1-12 / 2000) -> Konfirmasi -> Gabung daftar tunggu ->
 *      verifikasi "Anda dalam daftar tunggu" -> simpan ke muse-berhasil.txt.
 *
 * Jalankan: node bot4.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';

const CLONE_HUB_PKG = process.env.CLONE_HUB_PKG || 'com.multibox.clone.hub';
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
    console.log(`${C.brightCyan}┌───────────────────────────────────────────────────────────┐${C.reset}`);
    console.log(`${C.brightCyan}│${C.reset} ${C.bold}${C.white}MUSE FROM META — CLONE HUB BULK BOT (ADB / SHIZUKU)${C.reset}      ${C.brightCyan}│${C.reset}`);
    console.log(`${C.brightCyan}│${C.reset} ${C.dim}Clone Hub: ${CLONE_HUB_PKG} • Pastikan Proton VPN Aktif${C.reset} ${C.brightCyan}│${C.reset}`);
    console.log(`${C.brightCyan}└───────────────────────────────────────────────────────────┘${C.reset}`);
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
// DRIVER KONTROL ANDROID (ADB WIRELESS DEBUGGING / SHIZUKU RISH / ROOT SU)
// ============================================================================
function detectAndroidDriver() {
  // 1. Cek ADB
  try {
    const out = execFileSync('adb', ['devices'], {
      encoding: 'utf8',
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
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
            stdio: ['ignore', 'pipe', 'pipe'],
          });
        },
        pull(remotePath, localPath) {
          execFileSync('adb', ['-s', serial, 'pull', remotePath, localPath], {
            encoding: 'utf8',
            timeout: 10000,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
        },
      };
    }
  } catch {
    // adb belum terpasang / belum tersambung
  }

  // 2. Cek Shizuku (rish)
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
        // Ignore
      }

      const rishEnv = {
        ...process.env,
        RISH_APPLICATION_ID: process.env.RISH_APPLICATION_ID || 'com.termux',
      };
      const idOut = execFileSync('sh', [rishBin, '-c', 'id'], {
        encoding: 'utf8',
        timeout: 4000,
        env: rishEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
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
              stdio: ['ignore', 'pipe', 'pipe'],
            });
          },
          pull(remotePath, localPath) {
            execFileSync('sh', [rishBin, '-c', `cp "${remotePath}" "${localPath}"`], {
              encoding: 'utf8',
              timeout: 8000,
              env: rishEnv,
              stdio: ['ignore', 'pipe', 'pipe'],
            });
          },
        };
      }
    } catch {
      // Shizuku belum berjalan
    }
  }

  // 3. Fallback Root (su)
  try {
    const idOut = execFileSync('su', ['-c', 'id'], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (/uid=0/.test(idOut)) {
      return {
        mode: 'su',
        serial: 'local-root',
        shell(cmd, timeout = 12000) {
          return execFileSync('su', ['-c', cmd], {
            encoding: 'utf8',
            timeout,
            maxBuffer: 8 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
        },
        pull(remotePath, localPath) {
          execFileSync('su', ['-c', `cp "${remotePath}" "${localPath}"`], {
            encoding: 'utf8',
            timeout: 8000,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
        },
      };
    }
  } catch {
    // Tidak root
  }

  throw new Error(
    [
      'ADB / Shizuku belum terhubung.',
      'Aktifkan Shizuku lalu export files (rish & rish_shizuku.dex) ke ~/gpay-closer/,',
      'atau sambungkan ADB Wireless Debugging di Termux.',
    ].join('\n')
  );
}

function resolveCloneHubPackage(driver) {
  try {
    const out = driver.shell(`pm path ${CLONE_HUB_PKG}`).trim();
    if (out.includes('package:')) return CLONE_HUB_PKG;
  } catch {
    // Ignore
  }
  try {
    const list = driver.shell('pm list packages');
    const matched = list
      .split(/\r?\n/)
      .map((l) => l.replace(/^package:/, '').trim())
      .find((p) => /clone\.hub|multibox/i.test(p));
    if (matched) return matched;
  } catch {
    // Ignore
  }
  throw new Error(`Aplikasi Clone Hub (${CLONE_HUB_PKG}) belum terinstal di HP!`);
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
// UIAUTOMATOR XML PARSER & INTERAKSI LAYAR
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
      w: x2 - x1,
      h: y2 - y1,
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
      const res = driver.shell(`rm -f ${xmlRemote}; uiautomator dump ${xmlRemote} >/dev/null 2>&1 && cat ${xmlRemote} 2>/dev/null`);
      if (res && (res.includes('<hierarchy') || res.includes('<node'))) {
        return parseUiXml(res);
      }
    } catch {
      // Retry bila animasi berjalan
    }
    await sleep(550);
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

function longPressCoords(driver, x, y, durationMs = 850) {
  driver.shell(`input swipe ${Math.round(x)} ${Math.round(y)} ${Math.round(x)} ${Math.round(y)} ${durationMs}`);
}

function swipeCoords(driver, x1, y1, x2, y2, durationMs = 350) {
  driver.shell(`input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`);
}

function escapeAndroidInputText(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/ /g, '%s')
    .replace(/([\"'`$&;()<>|*?[\]#~!])/g, '\\$1');
}

async function typeIntoNode(driver, node, text, clearFirst = true) {
  tapCoords(driver, node.cx, node.cy);
  await sleep(350);
  if (clearFirst && node.text && node.text.length > 0) {
    driver.shell('input keyevent 29 --longpress >/dev/null 2>&1 || true');
    for (let i = 0; i < Math.min(node.text.length + 4, 40); i++) {
      driver.shell('input keyevent 67');
    }
    await sleep(200);
  }
  driver.shell(`input text ${escapeAndroidInputText(text)}`);
  await sleep(350);
}

function captureScreenshot(driver, tag) {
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

function saveSuccessRecord(email, profile, cloneNum) {
  const dd = String(profile.day).padStart(2, '0');
  const mm = String(profile.month).padStart(2, '0');
  const line = `${email} | Clone #${cloneNum} | ${profile.firstName} ${profile.lastName} | ${dd}-${mm}-${profile.year}\n`;
  fs.appendFileSync(path.resolve(process.cwd(), 'muse-berhasil.txt'), line, 'utf-8');
}

// ============================================================================
// HELPER CLONE HUB: BUKA, NAVIGASI "< X >", CARI & CLONE MUSE
// ============================================================================
function getCloneHubHeaderInfo(nodes, screen) {
  const titleNode = nodes.find((n) => /^clone hub$/i.test(n.text.trim()) && n.cy < screen.height * 0.22);

  // Cari angka halaman pada baris yang sama dengan judul "Clone Hub" (atau bar atas/kanan bawah)
  const pageCandidates = nodes.filter((n) => {
    const t = n.text.trim();
    if (!/^\d{1,3}$/.test(t)) return false;
    if (titleNode) {
      return Math.abs(n.cy - titleNode.cy) <= 75 && n.cx > titleNode.bounds.x2 && n.cx <= screen.width * 0.88;
    }
    const inHeader = n.cy >= screen.height * 0.045 && n.cy <= screen.height * 0.22 && n.cx >= screen.width * 0.45 && n.cx <= screen.width * 0.88;
    const inBottomRight = n.cy >= screen.height * 0.78 && n.cx >= screen.width * 0.45;
    return inHeader || inBottomRight;
  });

  if (pageCandidates.length === 0) return null;
  const pageNode = pageCandidates[0];
  const pageNum = Number(pageNode.text.trim());

  const sameRowNodes = nodes.filter(
    (n) =>
      n !== pageNode &&
      Math.abs(n.cy - pageNode.cy) <= 55 &&
      n.w >= 16 &&
      n.w <= 180 &&
      n.h >= 16 &&
      n.h <= 180
  );

  const leftCandidates = sameRowNodes
    .filter((n) => n.cx < pageNode.cx - 12 && pageNode.cx - n.cx <= 180)
    .sort((a, b) => (pageNode.cx - a.cx) - (pageNode.cx - b.cx));

  const rightCandidates = sameRowNodes
    .filter((n) => n.cx > pageNode.cx + 12 && n.cx - pageNode.cx <= 180)
    .sort((a, b) => (a.cx - pageNode.cx) - (b.cx - pageNode.cx));

  const prevBtn =
    leftCandidates.find((n) => /prev|left|back|<|◀/i.test(n.desc + n.id + n.text)) ||
    leftCandidates.find((n) => n.clickable) ||
    leftCandidates[0] ||
    null;
  const nextBtn =
    rightCandidates.find((n) => /next|right|forward|>|▶/i.test(n.desc + n.id + n.text)) ||
    rightCandidates.find((n) => n.clickable) ||
    rightCandidates[0] ||
    null;

  return { pageNum, pageNode, prevBtn, nextBtn };
}

function findMuseTileInCloneHub(nodes, screen) {
  const museLabel = nodes.find(
    (n) =>
      /^muse(\s*\(\d+\))?$/i.test(n.text.trim()) &&
      n.cy >= screen.height * 0.14 &&
      n.cy <= screen.height * 0.88
  );
  if (!museLabel) return null;

  // Cari container/icon di atas label "Muse" agar tap & tekan-tahan kena tepat di icon bulat biru M
  const tileContainer = nodes.find(
    (n) =>
      n !== museLabel &&
      n.w >= 90 &&
      n.w <= screen.width * 0.35 &&
      n.h >= 90 &&
      n.h <= screen.height * 0.25 &&
      n.bounds.x1 <= museLabel.bounds.x1 + 10 &&
      n.bounds.x2 >= museLabel.bounds.x2 - 10 &&
      n.bounds.y1 <= museLabel.bounds.y1 - 30 &&
      n.bounds.y2 >= museLabel.bounds.y2 - 5
  );

  const tapX = tileContainer ? tileContainer.cx : museLabel.cx;
  const tapY = tileContainer
    ? Math.round(tileContainer.bounds.y1 + tileContainer.h * 0.42)
    : Math.max(Math.round(screen.height * 0.18), museLabel.bounds.y1 - 55);

  return {
    label: museLabel.text.trim(),
    cx: tapX,
    cy: tapY,
  };
}

async function openCloneHub(driver, cloneHubPkg, cloneHubMainComponent, screen) {
  for (let i = 0; i < 3; i++) {
    try {
      if (cloneHubMainComponent) {
        driver.shell(
          `am start --activity-single-top --activity-reorder-to-front -n ${cloneHubMainComponent} >/dev/null 2>&1 || monkey -p ${cloneHubPkg} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`
        );
      } else {
        driver.shell(`monkey -p ${cloneHubPkg} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
      }
    } catch {
      // Ignore
    }
    const ready = await waitForUi(
      driver,
      (nodes) => Boolean(getCloneHubHeaderInfo(nodes, screen)) || nodes.some((n) => /clone hub/i.test(n.label)),
      10000,
      700
    );
    if (ready) return ready.nodes;
  }
  throw new Error('Gagal membuka aplikasi Clone Hub.');
}

async function goToCloneHubPage(driver, screen, targetPage) {
  for (let step = 0; step < 50; step++) {
    const nodes = await dumpUiNodes(driver);
    const nav = getCloneHubHeaderInfo(nodes, screen);
    if (!nav) {
      await sleep(700);
      continue;
    }
    if (nav.pageNum === targetPage) {
      return { pageNum: nav.pageNum, nodes };
    }
    if (nav.pageNum < targetPage) {
      if (!nav.nextBtn) throw new Error(`Tombol ">" tidak ditemukan saat menuju halaman ${targetPage}.`);
      tapCoords(driver, nav.nextBtn.cx, nav.nextBtn.cy);
    } else {
      if (!nav.prevBtn) throw new Error(`Tombol "<" tidak ditemukan saat menuju halaman ${targetPage}.`);
      tapCoords(driver, nav.prevBtn.cx, nav.prevBtn.cy);
    }
    await sleep(650);
  }
  throw new Error(`Timeout berpindah ke halaman Clone Hub #${targetPage}.`);
}

async function findHighestExistingSpacePage(driver, screen) {
  let lastPage = 0;
  let sameCount = 0;
  for (let step = 0; step < 40; step++) {
    const nodes = await dumpUiNodes(driver);
    const nav = getCloneHubHeaderInfo(nodes, screen);
    if (!nav) {
      await sleep(600);
      continue;
    }
    if (step === 0 || nav.pageNum > lastPage) {
      lastPage = nav.pageNum;
      sameCount = 0;
    } else if (nav.pageNum < lastPage) {
      // Terdeteksi wrap-around kembali ke halaman awal -> mundur 1x ke halaman terakhir
      if (nav.prevBtn) {
        tapCoords(driver, nav.prevBtn.cx, nav.prevBtn.cy);
        await sleep(550);
      }
      return { lastPage, nodes: await dumpUiNodes(driver) };
    } else {
      sameCount += 1;
      if (sameCount >= 2) {
        return { lastPage, nodes };
      }
    }

    if (!nav.nextBtn) break;
    tapCoords(driver, nav.nextBtn.cx, nav.nextBtn.cy);
    await sleep(550);
  }
  return { lastPage: Math.max(1, lastPage), nodes: await dumpUiNodes(driver) };
}

async function findAnyPageWithMuse(driver, screen) {
  let nodes = await dumpUiNodes(driver);
  let muse = findMuseTileInCloneHub(nodes, screen);
  let nav = getCloneHubHeaderInfo(nodes, screen);
  if (muse && nav) return { pageNum: nav.pageNum, muse, nodes };

  // Mundur ke halaman 1 sampai ketemu icon Muse
  for (let step = 0; step < 20; step++) {
    nav = getCloneHubHeaderInfo(nodes, screen);
    if (!nav || !nav.prevBtn || nav.pageNum <= 1) break;
    tapCoords(driver, nav.prevBtn.cx, nav.prevBtn.cy);
    await sleep(550);
    nodes = await dumpUiNodes(driver);
    muse = findMuseTileInCloneHub(nodes, screen);
    nav = getCloneHubHeaderInfo(nodes, screen);
    if (muse && nav) return { pageNum: nav.pageNum, muse, nodes };
  }

  throw new Error('Ikon aplikasi "Muse" tidak ditemukan di Clone Hub! Pastikan Muse sudah di-Add ke Clone Hub.');
}

async function cloneMuseNextSpaceOnce(driver, screen, previousClonePage) {
  let nodes = await dumpUiNodes(driver);
  let muse = findMuseTileInCloneHub(nodes, screen);
  if (!muse) {
    const found = await findAnyPageWithMuse(driver, screen);
    muse = found.muse;
    nodes = found.nodes;
  }

  const navBefore = getCloneHubHeaderInfo(nodes, screen);
  const pageBefore = navBefore ? navBefore.pageNum : 1;

  ui.sub(`Menahan ikon "${muse.label}" (halaman ${pageBefore}) -> klik "Clone next space"...`);
  longPressCoords(driver, muse.cx, muse.cy, 850);

  const menuWait = await waitForUi(
    driver,
    (cur) => cur.find((n) => /clone next space/i.test(n.label)),
    8000,
    500
  );
  if (!menuWait) {
    const shot = captureScreenshot(driver, 'clone-menu');
    throw new Error(`Menu "Clone next space" tidak muncul.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  tapCoords(driver, menuWait.hit.cx, menuWait.hit.cy);
  await sleep(1600);

  // Tunggu proses cloning selesai dan baca nomor clone baru langsung dari layar
  let detectedClonePage = 0;
  for (let w = 0; w < 18; w++) {
    const cur = await dumpUiNodes(driver);
    const stillMenu = cur.some((n) => /clone next space/i.test(n.label));
    const navNow = getCloneHubHeaderInfo(cur, screen);
    const namedMuse = cur.find((n) => /muse\s*\((\d+)\)/i.test(n.text.trim()));

    if (namedMuse) {
      const m = namedMuse.text.match(/\((\d+)\)/);
      if (m) {
        detectedClonePage = Number(m[1]);
        break;
      }
    }

    if (!stillMenu && navNow && navNow.pageNum !== pageBefore && navNow.pageNum > previousClonePage) {
      detectedClonePage = navNow.pageNum;
      break;
    }

    await sleep(700);
  }

  // Fallback jika Clone Hub tidak berpindah halaman otomatis setelah klik Clone next space
  if (!detectedClonePage) {
    const cur = await dumpUiNodes(driver);
    const navNow = getCloneHubHeaderInfo(cur, screen);
    if (navNow && navNow.pageNum > Math.max(pageBefore, previousClonePage)) {
      detectedClonePage = navNow.pageNum;
    } else if (previousClonePage > 0) {
      detectedClonePage = previousClonePage + 1;
    } else {
      const { lastPage } = await findHighestExistingSpacePage(driver, screen);
      detectedClonePage = lastPage;
    }
  }

  return detectedClonePage;
}

// ============================================================================
// HELPER INTERAKSI MUSE (EMAIL, OTP, PROFIL, DAFTAR TUNGGU)
// ============================================================================
async function openMuseCloneAndFillEmailUntilOtp(driver, cloneHubPkg, cloneHubMainComponent, screen, clonePage, email, idx, total) {
  ui.step(`EMAIL ${idx + 1}/${total}`, `Buka Muse Clone #${clonePage} -> isi ${email}...`);
  await openCloneHub(driver, cloneHubPkg, cloneHubMainComponent, screen);
  const pageState = await goToCloneHubPage(driver, screen, clonePage);

  const museTile = findMuseTileInCloneHub(pageState.nodes, screen);
  if (!museTile) {
    const shot = captureScreenshot(driver, `no-muse-page${clonePage}`);
    throw new Error(`Ikon Muse di halaman Clone #${clonePage} tidak ditemukan.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  tapCoords(driver, museTile.cx, museTile.cy);
  await sleep(3000);

  // Tangani permission dialog & tombol awal sampai kolom email muncul
  const emailPromptRegex = /email|surel|masukkan email|enter.*email/i;
  let emailBox = null;

  for (let w = 0; w < 26; w++) {
    const nodes = await dumpUiNodes(driver);

    const allowBtn = findNode(
      nodes,
      (n) =>
        /com\.android\.permissioncontroller|packageinstaller/i.test(n.pkg) &&
        /izinkan|allow|saat aplikasi digunakan|while using/i.test(n.label)
    );
    if (allowBtn) {
      tapCoords(driver, allowBtn.cx, allowBtn.cy);
      await sleep(900);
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
      ui.sub(`[Clone #${clonePage}] Tap "${startBtn.label}"...`);
      tapCoords(driver, startBtn.cx, startBtn.cy);
      await sleep(1800);
      continue;
    }

    await sleep(1000);
  }

  if (!emailBox) {
    const shot = captureScreenshot(driver, `clone${clonePage}-email`);
    throw new Error(`Kolom email tidak muncul di Muse Clone #${clonePage}.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  ui.sub(`[Clone #${clonePage}] Mengisi email: ${email}`);
  await typeIntoNode(driver, emailBox, email, true);

  const nodesAfterEmail = await dumpUiNodes(driver);
  const nextBtn = findNode(nodesAfterEmail, (n) =>
    /^\s*(lanjut|lanjutkan|berikutnya|next|continue|kirim|submit)\s*$/i.test(n.label)
  );
  if (nextBtn) {
    tapCoords(driver, nextBtn.cx, nextBtn.cy);
  } else {
    driver.shell('input keyevent 66');
  }

  const otpWait = await waitForUi(
    driver,
    (nodes) =>
      nodes.some((n) =>
        /masukkan kode|enter your code|kode 6 digit|6-digit code|kirim ulang kode|resend code/i.test(n.label)
      ),
    25000,
    900
  );
  if (!otpWait) {
    const shot = captureScreenshot(driver, `clone${clonePage}-otp-screen`);
    throw new Error(`Layar OTP tidak muncul di Muse Clone #${clonePage}.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  ui.ok(`[Clone #${clonePage}] Sudah di layar input OTP (${email})`);
  return otpWait.nodes;
}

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
    swipeCoords(driver, screen.width / 2, screen.height * 0.68, screen.width / 2, screen.height * 0.34, 320);
    await sleep(450);
  }
  return false;
}

async function completeMuseCloneOtpAndWaitlist(
  driver,
  cloneHubPkg,
  cloneHubMainComponent,
  screen,
  clonePage,
  email,
  otp,
  cachedOtpNodes,
  idx,
  total
) {
  ui.step(`OTP ${idx + 1}/${total}`, `Buka Muse Clone #${clonePage} -> kirim OTP ${otp} (${email})...`);
  await openCloneHub(driver, cloneHubPkg, cloneHubMainComponent, screen);
  const pageState = await goToCloneHubPage(driver, screen, clonePage);

  const museTile = findMuseTileInCloneHub(pageState.nodes, screen);
  if (!museTile) {
    throw new Error(`Ikon Muse di halaman Clone #${clonePage} tidak ditemukan.`);
  }
  tapCoords(driver, museTile.cx, museTile.cy);
  await sleep(2200);

  // Tunggu layar OTP tampil kembali (atau pakai snapshot koordinat jika layar sudah siap)
  let nodesOtp = [];
  for (let w = 0; w < 14; w++) {
    const cur = await dumpUiNodes(driver);
    const hasOtpUi = cur.some(
      (n) =>
        /EditText/i.test(n.cls) ||
        /masukkan kode|enter your code|kirim ulang kode|resend code|kode 6 digit|6-digit code/i.test(n.label)
    );
    if (hasOtpUi) {
      nodesOtp = cur;
      break;
    }
    await sleep(850);
  }
  if (nodesOtp.length === 0) {
    nodesOtp = cachedOtpNodes || [];
  }

  const otpEditBoxes = findAllNodes(nodesOtp, (n) => /EditText/i.test(n.cls));
  if (otpEditBoxes.length >= 6) {
    ui.sub(`[Clone #${clonePage}] Mengisi 6 kotak OTP (${otp})...`);
    for (let i = 0; i < 6; i++) {
      await typeIntoNode(driver, otpEditBoxes[i], otp[i], false);
    }
  } else if (otpEditBoxes.length >= 1) {
    ui.sub(`[Clone #${clonePage}] Mengisi OTP (${otp})...`);
    await typeIntoNode(driver, otpEditBoxes[0], otp, true);
  } else {
    ui.sub(`[Clone #${clonePage}] Mengisi OTP langsung ke layar (${otp})...`);
    tapCoords(driver, screen.width / 2, Math.round(screen.height * 0.42));
    await sleep(400);
    driver.shell(`input text ${escapeAndroidInputText(otp)}`);
    await sleep(400);
  }

  await sleep(1200);

  // Tunggu auto-submit ("Mengonfirmasi...") atau tap Konfirmasi jika belum auto-submit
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

  // Tunggu Form Profil ("Selesaikan pembuatan akun Anda") atau langsung Daftar Tunggu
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
    const shot = captureScreenshot(driver, `clone${clonePage}-profile`);
    throw new Error(`Timeout menunggu form profil di Clone #${clonePage}.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  const profile = generateIndonesianProfile();
  const alreadyAtWaitlist = postOtp.nodes.some((n) =>
    /gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i.test(n.label)
  );

  if (!alreadyAtWaitlist) {
    ui.sub(
      `[Clone #${clonePage}] Profil: ${profile.firstName} ${profile.lastName} | ${profile.day}-${profile.month}-${profile.year}`
    );
    const editFields = findAllNodes(postOtp.nodes, (n) => /EditText/i.test(n.cls));
    if (editFields.length < 2) {
      const shot = captureScreenshot(driver, `clone${clonePage}-inputs`);
      throw new Error(`Kolom Nama depan / belakang tidak ditemukan.${shot ? ` Screenshot: ${shot}` : ''}`);
    }

    await typeIntoNode(driver, editFields[0], profile.firstName, true);
    await typeIntoNode(driver, editFields[1], profile.lastName, true);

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
      const shot = captureScreenshot(driver, `clone${clonePage}-confirm`);
      throw new Error(`Tombol "Konfirmasi" profil tidak ditemukan.${shot ? ` Screenshot: ${shot}` : ''}`);
    }
    tapCoords(driver, submitProfileBtn.cx, submitProfileBtn.cy);
  }

  // Tunggu "Gabung ke daftar tunggu" atau "Anda dalam daftar tunggu"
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
    const shot = captureScreenshot(driver, `clone${clonePage}-waitlist`);
    throw new Error(`Halaman Daftar Tunggu tidak muncul.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  const alreadyDone = waitlistScreen.nodes.some((n) =>
    /anda dalam daftar tunggu|you['’]?re on the waitlist|you are on the waitlist/i.test(n.label)
  );
  if (!alreadyDone) {
    const joinBtn = findNode(waitlistScreen.nodes, (n) =>
      /gabung ke daftar tunggu|join the waitlist|join waitlist/i.test(n.label)
    );
    if (!joinBtn) throw new Error('Tombol "Gabung ke daftar tunggu" tidak ditemukan.');
    tapCoords(driver, joinBtn.cx, joinBtn.cy);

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
      const shot = captureScreenshot(driver, `clone${clonePage}-final`);
      throw new Error(`Belum berubah ke "Anda dalam daftar tunggu".${shot ? ` Screenshot: ${shot}` : ''}`);
    }
  }

  saveSuccessRecord(email, profile, clonePage);
  ui.ok(`BERHASIL! Clone #${clonePage} (${email}) -> Anda dalam daftar tunggu`);
}

// ============================================================================
// ENTRYPOINT
// ============================================================================
async function main() {
  ui.banner();

  const driver = detectAndroidDriver();
  ui.ok(`Terhubung ke Android via ${driver.mode.toUpperCase()} (${driver.serial})`);

  const cloneHubPkg = resolveCloneHubPackage(driver);
  ui.ok(`Clone Hub terdeteksi: ${cloneHubPkg}`);

  const screen = getScreenSize(driver);
  ui.sub(`Resolusi layar HP: ${screen.width}x${screen.height}`);

  const rawArg = process.argv.slice(2).join(' ').trim();
  const emailInput =
    rawArg ||
    (await promptInput(
      `\n${C.brightCyan}👉 Masukkan email (pisah koma untuk bulk, contoh: a@x.com,b@x.com): ${C.reset}`
    ));

  let emails = [];
  const possibleFile = path.resolve(process.cwd(), emailInput);
  if (emailInput && !emailInput.includes('@') && fs.existsSync(possibleFile) && fs.statSync(possibleFile).isFile()) {
    emails = fs
      .readFileSync(possibleFile, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && l.includes('@'));
  } else {
    emails = emailInput
      .split(/[\s,]+/)
      .map((e) => e.trim())
      .filter((e) => e && e.includes('@'));
  }

  if (emails.length === 0) {
    throw new Error('Email belum dimasukkan.');
  }

  // FASE 1: Buka Clone Hub & Clone Muse sebanyak jumlah email
  ui.step('FASE 1', `Membuka Clone Hub & membuat ${emails.length} clone Muse ("Clone next space")...`);
  await openCloneHub(driver, cloneHubPkg, '', screen);

  let cloneHubMainComponent = '';
  try {
    const focusOut = driver.shell('dumpsys window | grep -E "mCurrentFocus|mFocusedApp" || true');
    const compMatch = focusOut.match(new RegExp(`(${cloneHubPkg.replace(/\./g, '\\.')}/[^\\s}]+)`));
    if (compMatch) cloneHubMainComponent = compMatch[1];
  } catch {
    // Ignore
  }

  // Pastikan layar Clone Hub saat ini menampilkan Muse (tanpa scan ">" berulang-ulang)
  await findAnyPageWithMuse(driver, screen);

  const jobs = [];
  let lastClonePage = 0;

  for (let i = 0; i < emails.length; i++) {
    const cloneNum = await cloneMuseNextSpaceOnce(driver, screen, lastClonePage);
    lastClonePage = cloneNum;
    jobs.push({
      index: i,
      email: emails[i],
      clonePage: cloneNum,
      otpNodes: null,
      otp: '',
      status: 'pending',
    });
    ui.ok(`Clone ${i + 1}/${emails.length} selesai -> Muse Clone #${cloneNum}`);
  }

  const cloneRange =
    jobs.length === 1 ? `#${jobs[0].clonePage}` : `#${jobs[0].clonePage} - #${jobs[jobs.length - 1].clonePage}`;
  ui.ok(`Semua clone siap (${cloneRange}). Total ${jobs.length} akun.`);

  // FASE 2: Buka setiap Muse clone -> masukkan email -> tunggu sampai layar OTP
  ui.step('FASE 2', `Membuka Muse ${cloneRange} & mengirim email hingga muncul kolom OTP...`);
  const otpPendingJobs = [];
  for (const job of jobs) {
    try {
      job.otpNodes = await openMuseCloneAndFillEmailUntilOtp(
        driver,
        cloneHubPkg,
        cloneHubMainComponent,
        screen,
        job.clonePage,
        job.email,
        job.index,
        jobs.length
      );
      job.status = 'awaiting_otp';
      otpPendingJobs.push(job);
    } catch (err) {
      job.status = 'failed';
      ui.fail(`Clone #${job.clonePage} (${job.email}) gagal di tahap email: ${err.message}`);
    }
  }

  if (otpPendingJobs.length === 0) {
    throw new Error('Tidak ada clone yang berhasil sampai ke layar OTP.');
  }

  // FASE 3: Bawa Termux ke depan & minta semua OTP sekaligus dipisah koma
  try {
    driver.shell(
      `cmd notification post -S bigtext -t "Muse Clone Hub Butuh OTP" "muse_bulk_otp" "Masukkan ${otpPendingJobs.length} OTP di Termux." >/dev/null 2>&1 || true`
    );
    driver.shell('am start --activity-reorder-to-front -n com.termux/.app.TermuxActivity >/dev/null 2>&1 || true');
  } catch {
    // Ignore
  }
  process.stdout.write('\x07');

  const otpLabels = otpPendingJobs.map((j) => `otp ${j.email} (#${j.clonePage})`).join(', ');
  let otps = [];
  while (otps.length !== otpPendingJobs.length || otps.some((o) => !/^\d{6}$/.test(o))) {
    const rawOtp = await promptInput(
      `\n${C.brightYellow}👉 Masukkan ${otpPendingJobs.length} OTP (${otpLabels}): ${C.reset}`
    );
    otps = rawOtp
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (otps.length !== otpPendingJobs.length || otps.some((o) => !/^\d{6}$/.test(o))) {
      ui.warn(`Harus ${otpPendingJobs.length} kode OTP 6-digit dipisah koma (contoh: 746362,827272,...).`);
    }
  }

  otpPendingJobs.forEach((j, idx) => {
    j.otp = otps[idx];
  });

  // FASE 4: Masuk ulang ke masing-masing Muse clone -> masukkan OTP -> Profil -> Daftar Tunggu
  ui.step('FASE 4', `Menyelesaikan OTP, profil, dan daftar tunggu untuk ${otpPendingJobs.length} clone...`);
  let okCount = 0;
  for (let idx = 0; idx < otpPendingJobs.length; idx++) {
    const job = otpPendingJobs[idx];
    try {
      await completeMuseCloneOtpAndWaitlist(
        driver,
        cloneHubPkg,
        cloneHubMainComponent,
        screen,
        job.clonePage,
        job.email,
        job.otp,
        job.otpNodes,
        idx,
        otpPendingJobs.length
      );
      job.status = 'done';
      okCount += 1;
    } catch (err) {
      job.status = 'failed';
      ui.fail(`Clone #${job.clonePage} (${job.email}) gagal: ${err.message}`);
    }
  }

  console.log('');
  ui.ok(`Selesai: ${okCount}/${jobs.length} akun berhasil masuk daftar tunggu (tersimpan di muse-berhasil.txt).`);
}

main().catch((err) => {
  ui.fail(err.message);
  process.exitCode = 1;
});
