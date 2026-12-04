/**
 * Muse from Meta — Clone Hub Bulk Bot (Fast Mode, ADB / Shizuku)
 *
 * Mekanisme:
 *   1. User melakukan clone aplikasi Muse secara manual di Clone Hub terlebih dahulu.
 *   2. User input daftar email (mis. 5 akun) dan nomor halaman awal Muse (mis. 11 -> buka Muse 11 s/d 15).
 *   3. Fase 1: Bot buka Muse #11 .. #15 satu per satu -> isi email -> berhenti di layar OTP.
 *   4. Fase 2: Bot bawa Termux ke depan -> minta semua OTP sekaligus dipisah koma.
 *   5. Fase 3: Bot buka ulang Muse #11 .. #15 -> isi OTP -> isi profil acak Indonesia
 *      (tgl 1-28, bln 1-12, tahun 2000) -> Konfirmasi -> Gabung daftar tunggu -> muse-berhasil.txt.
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
    console.log(`${C.brightCyan}│${C.reset} ${C.bold}${C.white}MUSE FROM META — CLONE HUB BULK BOT (FAST ADB / SHIZUKU)${C.reset}  ${C.brightCyan}│${C.reset}`);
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
        shell(cmd, timeout = 10000) {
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
          shell(cmd, timeout = 10000) {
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
        shell(cmd, timeout = 10000) {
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
// UIAUTOMATOR XML PARSER & INTERAKSI CEPAT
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
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = driver.shell(`rm -f ${xmlRemote}; uiautomator dump ${xmlRemote} >/dev/null 2>&1 && cat ${xmlRemote} 2>/dev/null`);
      if (res && (res.includes('<hierarchy') || res.includes('<node'))) {
        return parseUiXml(res);
      }
    } catch {
      // Retry singkat
    }
    await sleep(250);
  }
  return [];
}

function findNode(nodes, predicate) {
  return nodes.find((n) => n.enabled && predicate(n)) || null;
}

function findAllNodes(nodes, predicate) {
  return nodes.filter((n) => n.enabled && predicate(n));
}

async function waitForUi(driver, matcherFn, timeoutMs = 20000, pollMs = 450) {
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

function swipeCoords(driver, x1, y1, x2, y2, durationMs = 220) {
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
  await sleep(150);
  if (clearFirst && node.text && node.text.length > 0) {
    driver.shell('input keyevent 29 --longpress >/dev/null 2>&1 || true');
    for (let i = 0; i < Math.min(node.text.length + 2, 35); i++) {
      driver.shell('input keyevent 67');
    }
    await sleep(100);
  }
  driver.shell(`input text ${escapeAndroidInputText(text)}`);
  await sleep(150);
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
// HELPER CLONE HUB: BUKA & NAVIGASI HALAMAN "< X >"
// ============================================================================
function getCloneHubHeaderInfo(nodes, screen, cloneHubPkg) {
  const pkgNodes = cloneHubPkg ? nodes.filter((n) => !n.pkg || n.pkg === cloneHubPkg) : nodes;
  const titleNode = pkgNodes.find((n) => /^clone hub$/i.test(n.text.trim()) && n.cy < screen.height * 0.25);

  const pageCandidates = pkgNodes.filter((n) => {
    const t = n.text.trim();
    if (!/^\d{1,3}$/.test(t)) return false;
    if (titleNode) {
      return Math.abs(n.cy - titleNode.cy) <= 90 && n.cx > titleNode.bounds.x2 && n.cx <= screen.width * 0.88;
    }
    const inHeader = n.cy >= screen.height * 0.045 && n.cy <= screen.height * 0.24 && n.cx >= screen.width * 0.45 && n.cx <= screen.width * 0.88;
    const inBottomRight = n.cy >= screen.height * 0.78 && n.cx >= screen.width * 0.45;
    return inHeader || inBottomRight;
  });

  if (pageCandidates.length === 0) return null;
  const pageNode = pageCandidates[0];
  const pageNum = Number(pageNode.text.trim());

  const sameRowNodes = pkgNodes.filter(
    (n) =>
      n !== pageNode &&
      Math.abs(n.cy - pageNode.cy) <= 65 &&
      n.w >= 14 &&
      n.w <= 200 &&
      n.h >= 14 &&
      n.h <= 200
  );

  const leftCandidates = sameRowNodes
    .filter((n) => n.cx < pageNode.cx - 10 && pageNode.cx - n.cx <= 200)
    .sort((a, b) => (pageNode.cx - a.cx) - (pageNode.cx - b.cx));

  const rightCandidates = sameRowNodes
    .filter((n) => n.cx > pageNode.cx + 10 && n.cx - pageNode.cx <= 200)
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

function findMuseTileInCloneHub(nodes, screen, cloneHubPkg) {
  const pkgNodes = cloneHubPkg ? nodes.filter((n) => !n.pkg || n.pkg === cloneHubPkg) : nodes;
  const museLabel = pkgNodes.find(
    (n) =>
      /^muse(\s*\(\d+\))?$/i.test(n.text.trim()) &&
      n.cy >= screen.height * 0.12 &&
      n.cy <= screen.height * 0.90
  );
  if (!museLabel) return null;

  const tileContainer = pkgNodes.find(
    (n) =>
      n !== museLabel &&
      n.w >= 90 &&
      n.w <= screen.width * 0.35 &&
      n.h >= 90 &&
      n.h <= screen.height * 0.25 &&
      n.bounds.x1 <= museLabel.bounds.x1 + 15 &&
      n.bounds.x2 >= museLabel.bounds.x2 - 15 &&
      n.bounds.y1 <= museLabel.bounds.y1 - 25 &&
      n.bounds.y2 >= museLabel.bounds.y2 - 5
  );

  const tapX = tileContainer ? tileContainer.cx : museLabel.cx;
  const tapY = tileContainer
    ? Math.round(tileContainer.bounds.y1 + tileContainer.h * 0.42)
    : Math.max(Math.round(screen.height * 0.12), museLabel.bounds.y1 - Math.round(screen.height * 0.028));

  return {
    label: museLabel.text.trim(),
    cx: tapX,
    cy: tapY,
  };
}

async function openCloneHub(driver, cloneHubPkg, cloneHubMainComponent, screen) {
  ui.sub('Membuka jendela Clone Hub...');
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
      (nodes) =>
        Boolean(getCloneHubHeaderInfo(nodes, screen, cloneHubPkg)) ||
        nodes.some((n) => n.pkg === cloneHubPkg && /clone hub/i.test(n.label)),
      7000,
      350
    );
    if (ready) return ready.nodes;
  }
  const shot = captureScreenshot(driver, 'open-clonehub-fail');
  throw new Error(`Gagal membuka aplikasi Clone Hub.${shot ? ` Screenshot: ${shot}` : ''}`);
}

async function goToCloneHubPage(driver, cloneHubPkg, screen, targetPage) {
  let verifiedSingleStep = false;
  let stuckCount = 0;
  let lastPageNum = -1;

  for (let step = 0; step < 30; step++) {
    const nodes = await dumpUiNodes(driver);
    const nav = getCloneHubHeaderInfo(nodes, screen, cloneHubPkg);
    if (!nav) {
      await sleep(300);
      continue;
    }

    if (step === 0) {
      ui.sub(`Posisi halaman Clone Hub saat ini: #${nav.pageNum} -> menuju #${targetPage}`);
    }

    if (nav.pageNum === targetPage) {
      return { pageNum: nav.pageNum, nodes };
    }

    if (nav.pageNum === lastPageNum) {
      stuckCount += 1;
      if (stuckCount >= 3) {
        const shot = captureScreenshot(driver, `nav-stuck-p${targetPage}`);
        throw new Error(
          `Halaman Clone Hub macet di #${nav.pageNum} saat menuju #${targetPage}.${shot ? ` Screenshot: ${shot}` : ''}`
        );
      }
    } else {
      stuckCount = 0;
      if (lastPageNum !== -1) verifiedSingleStep = true;
    }
    lastPageNum = nav.pageNum;

    const diff = targetPage - nav.pageNum;
    const btn = diff > 0 ? nav.nextBtn : nav.prevBtn;
    if (!btn) {
      const shot = captureScreenshot(driver, `no-arrow-p${targetPage}`);
      throw new Error(`Tombol "${diff > 0 ? '>' : '<'}" tidak ditemukan di halaman #${nav.pageNum}.${shot ? ` Screenshot: ${shot}` : ''}`);
    }

    // Tap 1x dulu pada percobaan pertama agar yakin arah tombol benar, baru burst cepat
    const burst = verifiedSingleStep ? Math.min(Math.abs(diff), 5) : 1;
    for (let t = 0; t < burst; t++) {
      tapCoords(driver, btn.cx, btn.cy);
      if (t < burst - 1) await sleep(150);
    }
    await sleep(250);
  }
  const shot = captureScreenshot(driver, `nav-timeout-p${targetPage}`);
  throw new Error(`Timeout berpindah ke halaman Clone Hub #${targetPage}.${shot ? ` Screenshot: ${shot}` : ''}`);
}

// ============================================================================
// FASE 1: BUKA MUSE CLONE -> ISI EMAIL -> SAMPAI MUNCUL KOLOM OTP
// ============================================================================
async function openMuseCloneAndFillEmailUntilOtp(driver, cloneHubPkg, cloneHubMainComponent, screen, clonePage, email, idx, total) {
  ui.step(`EMAIL ${idx + 1}/${total}`, `Buka Muse halaman #${clonePage} -> isi ${email}...`);
  await openCloneHub(driver, cloneHubPkg, cloneHubMainComponent, screen);
  const pageState = await goToCloneHubPage(driver, cloneHubPkg, screen, clonePage);

  const museTile = findMuseTileInCloneHub(pageState.nodes, screen, cloneHubPkg);
  if (!museTile) {
    const shot = captureScreenshot(driver, `no-muse-page${clonePage}`);
    throw new Error(`Ikon Muse di halaman #${clonePage} tidak ditemukan.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  ui.sub(`Tap ikon "${museTile.label}" di halaman #${clonePage} (${museTile.cx}, ${museTile.cy})...`);
  tapCoords(driver, museTile.cx, museTile.cy);
  await sleep(1200);

  const emailPromptRegex = /email|surel|masukkan email|enter.*email/i;
  let emailBox = null;

  for (let w = 0; w < 30; w++) {
    const nodes = await dumpUiNodes(driver);

    const allowBtn = findNode(
      nodes,
      (n) =>
        /com\.android\.permissioncontroller|packageinstaller/i.test(n.pkg) &&
        /izinkan|allow|saat aplikasi digunakan|while using/i.test(n.label)
    );
    if (allowBtn) {
      tapCoords(driver, allowBtn.cx, allowBtn.cy);
      await sleep(400);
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
      ui.sub(`[Muse #${clonePage}] Tap "${startBtn.label}"...`);
      tapCoords(driver, startBtn.cx, startBtn.cy);
      await sleep(800);
      continue;
    }

    await sleep(450);
  }

  if (!emailBox) {
    const shot = captureScreenshot(driver, `clone${clonePage}-email`);
    throw new Error(`Kolom email tidak muncul di Muse #${clonePage}.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  ui.sub(`[Muse #${clonePage}] Mengisi email: ${email}`);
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
    20000,
    450
  );
  if (!otpWait) {
    const shot = captureScreenshot(driver, `clone${clonePage}-otp-screen`);
    throw new Error(`Layar OTP tidak muncul di Muse #${clonePage}.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  ui.ok(`[Muse #${clonePage}] Sudah di layar input OTP (${email})`);
  return otpWait.nodes;
}

// ============================================================================
// FASE 3: INPUT OTP -> PROFIL -> GABUNG DAFTAR TUNGGU
// ============================================================================
async function selectDropdownInApk(driver, screen, triggerRegex, optionRegex, scrollDownCount = 0) {
  let nodes = await dumpUiNodes(driver);
  const trigger = findNode(nodes, (n) => triggerRegex.test(n.label) || triggerRegex.test(n.id));
  if (!trigger) return false;

  tapCoords(driver, trigger.cx, trigger.cy);
  await sleep(350);

  for (let s = 0; s <= scrollDownCount; s++) {
    nodes = await dumpUiNodes(driver);
    const opt = findNode(nodes, (n) => optionRegex.test(n.text.trim()) || optionRegex.test(n.desc.trim()));
    if (opt) {
      tapCoords(driver, opt.cx, opt.cy);
      await sleep(250);
      return true;
    }
    swipeCoords(driver, screen.width / 2, screen.height * 0.68, screen.width / 2, screen.height * 0.34, 220);
    await sleep(250);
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
  ui.step(`OTP ${idx + 1}/${total}`, `Buka Muse halaman #${clonePage} -> kirim OTP ${otp} (${email})...`);
  await openCloneHub(driver, cloneHubPkg, cloneHubMainComponent, screen);
  const pageState = await goToCloneHubPage(driver, cloneHubPkg, screen, clonePage);

  const museTile = findMuseTileInCloneHub(pageState.nodes, screen, cloneHubPkg);
  if (!museTile) {
    throw new Error(`Ikon Muse di halaman #${clonePage} tidak ditemukan.`);
  }
  ui.sub(`Tap ikon "${museTile.label}" di halaman #${clonePage}...`);
  tapCoords(driver, museTile.cx, museTile.cy);
  await sleep(1000);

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
    await sleep(400);
  }
  if (nodesOtp.length === 0) {
    nodesOtp = cachedOtpNodes || [];
  }

  const otpEditBoxes = findAllNodes(nodesOtp, (n) => /EditText/i.test(n.cls));
  if (otpEditBoxes.length >= 6) {
    ui.sub(`[Muse #${clonePage}] Mengisi 6 kotak OTP (${otp})...`);
    for (let i = 0; i < 6; i++) {
      await typeIntoNode(driver, otpEditBoxes[i], otp[i], false);
    }
  } else if (otpEditBoxes.length >= 1) {
    ui.sub(`[Muse #${clonePage}] Mengisi OTP (${otp})...`);
    await typeIntoNode(driver, otpEditBoxes[0], otp, true);
  } else {
    ui.sub(`[Muse #${clonePage}] Mengisi OTP langsung ke layar (${otp})...`);
    tapCoords(driver, screen.width / 2, Math.round(screen.height * 0.42));
    await sleep(200);
    driver.shell(`input text ${escapeAndroidInputText(otp)}`);
    await sleep(200);
  }

  await sleep(600);

  for (let c = 0; c < 10; c++) {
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
      await sleep(600);
      continue;
    }
    const confBtn = findNode(curNodes, (n) => /^\s*(konfirmasi|confirm|verifikasi|verify)\s*$/i.test(n.label));
    if (confBtn) {
      tapCoords(driver, confBtn.cx, confBtn.cy);
      break;
    }
    await sleep(450);
  }

  const postOtp = await waitForUi(
    driver,
    (nodes) =>
      nodes.some((n) =>
        /selesaikan pembuatan akun|finish creating your account|nama depan|first name|gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i.test(
          n.label
        )
      ),
    35000,
    500
  );

  if (!postOtp) {
    const shot = captureScreenshot(driver, `clone${clonePage}-profile`);
    throw new Error(`Timeout menunggu form profil di Muse #${clonePage}.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  const profile = generateIndonesianProfile();
  const alreadyAtWaitlist = postOtp.nodes.some((n) =>
    /gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i.test(n.label)
  );

  if (!alreadyAtWaitlist) {
    ui.sub(
      `[Muse #${clonePage}] Profil: ${profile.firstName} ${profile.lastName} | ${profile.day}-${profile.month}-${profile.year}`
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

  const waitlistScreen = await waitForUi(
    driver,
    (nodes) =>
      nodes.some((n) =>
        /gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i.test(n.label)
      ),
    35000,
    500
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
      30000,
      500
    );
    if (!finalWait) {
      const shot = captureScreenshot(driver, `clone${clonePage}-final`);
      throw new Error(`Belum berubah ke "Anda dalam daftar tunggu".${shot ? ` Screenshot: ${shot}` : ''}`);
    }
  }

  saveSuccessRecord(email, profile, clonePage);
  ui.ok(`BERHASIL! Muse #${clonePage} (${email}) -> Anda dalam daftar tunggu`);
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

  // 1. Input daftar email
  const rawArg = process.argv.slice(2).join(' ').trim();
  const emailInput =
    rawArg ||
    (await promptInput(
      `\n${C.brightCyan}👉 Masukkan email (pisah koma untuk bulk, atau file .txt): ${C.reset}`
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
      .map((e) => e.replace(/^[:;.\s]+|[:;\s]+$/g, '').trim())
      .filter((e) => e && e.includes('@'));
  }

  if (emails.length === 0) {
    throw new Error('Email belum dimasukkan.');
  }

  // 2. Input halaman awal Clone Hub
  let startPage = 0;
  while (!Number.isInteger(startPage) || startPage < 1) {
    const startPageRaw = await promptInput(
      `${C.brightCyan}👉 Mulai dari Muse halaman berapa di Clone Hub? (contoh: 11): ${C.reset}`
    );
    const n = Number(startPageRaw);
    if (Number.isInteger(n) && n >= 1) {
      startPage = n;
    } else {
      ui.warn('Masukkan angka halaman yang valid (minimal 1, misal 11).');
    }
  }

  const endPage = startPage + emails.length - 1;
  const pageRangeText = emails.length === 1 ? `#${startPage}` : `#${startPage} s/d #${endPage}`;
  ui.ok(`Target: ${emails.length} akun -> Muse halaman ${pageRangeText}`);

  const jobs = emails.map((email, i) => ({
    index: i,
    email,
    clonePage: startPage + i,
    otpNodes: null,
    otp: '',
    status: 'pending',
  }));

  // Ambil komponen utama Clone Hub agar balik ke halaman Clone Hub lebih cepat
  await openCloneHub(driver, cloneHubPkg, '', screen);
  let cloneHubMainComponent = '';
  try {
    const focusOut = driver.shell('dumpsys window | grep -E "mCurrentFocus|mFocusedApp" || true');
    const compMatch = focusOut.match(new RegExp(`(${cloneHubPkg.replace(/\./g, '\\.')}/[^\\s}]+)`));
    if (compMatch) cloneHubMainComponent = compMatch[1];
  } catch {
    // Ignore
  }

  // FASE 1: Buka Muse #startPage .. #endPage -> isi email -> tunggu sampai layar OTP
  ui.step('FASE 1', `Membuka Muse ${pageRangeText} & mengirim email hingga layar OTP...`);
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
      ui.fail(`Muse #${job.clonePage} (${job.email}) gagal di tahap email: ${err.message}`);
    }
  }

  if (otpPendingJobs.length === 0) {
    throw new Error('Tidak ada akun yang berhasil sampai ke layar OTP.');
  }

  // FASE 2: Bawa Termux ke depan & minta semua OTP sekaligus dipisah koma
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

  // FASE 3: Masuk ulang ke masing-masing Muse #startPage .. #endPage -> OTP -> Profil -> Daftar Tunggu
  ui.step('FASE 3', `Menyelesaikan OTP, profil, dan daftar tunggu untuk ${otpPendingJobs.length} akun...`);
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
      ui.fail(`Muse #${job.clonePage} (${job.email}) gagal: ${err.message}`);
    }
  }

  console.log('');
  ui.ok(`Selesai: ${okCount}/${jobs.length} akun berhasil masuk daftar tunggu (tersimpan di muse-berhasil.txt).`);
}

main().catch((err) => {
  ui.fail(err.message);
  process.exitCode = 1;
});
