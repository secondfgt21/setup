/**
 * Muse from Meta — Multi Cloner Bulk Bot (Fast Mode, ADB / Shizuku)
 *
 * Mekanisme:
 *   1. User melakukan clone aplikasi Muse di aplikasi Multi Cloner terlebih dahulu (bernomor 1, 2, ...).
 *   2. User input daftar email (mis. 5 akun) dan nomor awal Muse (mis. 21 -> buka Muse 21 s/d 25).
 *   3. Fase 1: Bot buka Multi Cloner -> tap ikon Search (kaca pembesar) -> ketik angka (mis. 21) ->
 *      tap Muse pada ruang #21 -> isi email -> berhenti di layar OTP.
 *   4. Fase 2: Bot bawa Termux ke depan -> minta semua OTP sekaligus dipisah koma.
 *   5. Fase 3: Bot buka ulang Muse #21 .. #25 -> isi OTP -> isi profil acak Indonesia
 *      (tgl 1-28, bln 1-12, tahun 2000; jika kolom nama tidak ada langsung isi tanggal lahir)
 *      -> Konfirmasi -> Gabung daftar tunggu -> muse-berhasil.txt.
 *
 * Jalankan: node bot4.mjs
 * Opsional override package Multi Cloner: MULTI_CLONER_PKG=com.example.pkg node bot4.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';

const DEFAULT_MULTI_CLONER_PKG = 'com.multiaccounts.cloneapps';
const MULTI_CLONER_PKG_ENV = process.env.MULTI_CLONER_PKG || '';
const MULTI_CLONER_PKG_CACHE = path.resolve(process.cwd(), '.multi-cloner-pkg');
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
    console.log(`${C.brightCyan}│${C.reset} ${C.bold}${C.white}MUSE FROM META — MULTI CLONER BULK BOT (ADB / SHIZUKU)${C.reset}    ${C.brightCyan}│${C.reset}`);
    console.log(`${C.brightCyan}│${C.reset} ${C.dim}Aplikasi: Multi Cloner • Pastikan Proton VPN Aktif${C.reset}        ${C.brightCyan}│${C.reset}`);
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
  if (typeof process.stdin.resume === 'function') {
    process.stdin.resume();
  }
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    let settled = false;
    rl.on('close', () => {
      if (!settled) {
        settled = true;
        resolve('');
      }
    });
    rl.question(question, (answer) => {
      settled = true;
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

function isPackageInstalled(driver, pkg) {
  if (!pkg) return false;
  try {
    const out = driver.shell(`pm path ${pkg}`).trim();
    return out.includes('package:');
  } catch {
    return false;
  }
}

function saveMultiClonerPkgCache(pkg) {
  try {
    fs.writeFileSync(MULTI_CLONER_PKG_CACHE, pkg, 'utf8');
  } catch {
    // Ignore cache write errors
  }
}

function listThirdPartyPackages(driver) {
  try {
    const list = driver.shell('pm list packages -3');
    return list
      .split(/\r?\n/)
      .map((l) => l.replace(/^package:/, '').trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function findPackageByApkLabel(driver, candidates, labelText = 'Multi Cloner') {
  if (!candidates || candidates.length === 0) return null;
  try {
    // Cek string "Multi Cloner" di resources.arsc / base.apk lewat shell Android (cepat & tanpa keluar Termux)
    const quoted = candidates.map((p) => `'${p.replace(/'/g, '')}'`).join(' ');
    const cmd =
      `for p in ${quoted}; do ` +
      `apk=$(pm path "$p" 2>/dev/null | head -n 1 | sed 's/^package://'); ` +
      `[ -n "$apk" ] && grep -aFiq "${labelText}" "$apk" 2>/dev/null && echo "$p" && break; ` +
      `done`;
    const hit = driver.shell(`sh -c ${JSON.stringify(cmd)}`, 15000).trim();
    const first = hit.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && isPackageInstalled(driver, first)) {
      return first;
    }
  } catch {
    // Ignore if grep -a is unsupported on device
  }
  return null;
}

async function resolveMultiClonerPackage(driver) {
  // 1. Cek env override jika diset user
  if (MULTI_CLONER_PKG_ENV && isPackageInstalled(driver, MULTI_CLONER_PKG_ENV)) {
    return MULTI_CLONER_PKG_ENV;
  }

  // 2. Prioritaskan package resmi Multi Cloner (com.multiaccounts.cloneapps)
  if (isPackageInstalled(driver, DEFAULT_MULTI_CLONER_PKG)) {
    saveMultiClonerPkgCache(DEFAULT_MULTI_CLONER_PKG);
    return DEFAULT_MULTI_CLONER_PKG;
  }

  // 3. Cek cache package hasil deteksi sebelumnya (abaikan Clone Hub agar tidak tertukar)
  try {
    if (fs.existsSync(MULTI_CLONER_PKG_CACHE)) {
      const cached = fs.readFileSync(MULTI_CLONER_PKG_CACHE, 'utf8').trim();
      if (cached && !/clone\.hub|multibox/i.test(cached) && isPackageInstalled(driver, cached)) {
        return cached;
      }
    }
  } catch {
    // Ignore
  }

  // 4. Cari di daftar aplikasi pihak ketiga terinstal
  const thirdPartyPkgs = listThirdPartyPackages(driver);
  const exactMatch = thirdPartyPkgs.find((p) =>
    /multiaccounts\.cloneapps|cloneapps|multi.?cloner|multicloner/i.test(p)
  );
  if (exactMatch) {
    saveMultiClonerPkgCache(exactMatch);
    return exactMatch;
  }

  const clonerMatch = thirdPartyPkgs.find(
    (p) => /cloner/i.test(p) && !/clone\.hub|multibox|multispace/i.test(p)
  );
  if (clonerMatch) {
    saveMultiClonerPkgCache(clonerMatch);
    return clonerMatch;
  }

  // 3B. Cari kandidat aplikasi kloning/ruang ganda lalu cek string "Multi Cloner" di APK-nya
  const likelyCandidates = thirdPartyPkgs.filter(
    (p) =>
      !/clone\.hub|multibox|multispace|termux|whatsapp|chrome|microsoft|bybit|grab|gojek|anydesk|trustwallet|torproject|kiwibrowser|vphoneos|ldcloud|redfinger/i.test(
        p
      ) && /clon|multi|dual|space|parallel|virtual|twin|box|app/i.test(p)
  );
  const apkMatchedPkg = findPackageByApkLabel(driver, likelyCandidates, 'Multi Cloner');
  if (apkMatchedPkg) {
    saveMultiClonerPkgCache(apkMatchedPkg);
    return apkMatchedPkg;
  }

  // 4. Cek apakah jendela Multi Cloner sedang terbuka sekarang
  const curNodes = await dumpUiNodes(driver);
  const openNode = curNodes.find((n) => /multi\s*cloner|cari aplikasi\/ruang/i.test(n.label));
  if (openNode?.pkg && !/launcher|home|termux/i.test(openNode.pkg)) {
    saveMultiClonerPkgCache(openNode.pkg);
    return openNode.pkg;
  }

  // 5. Fallback: kembali ke layar beranda, cari ikon "Multi Cloner" (cek beberapa halaman launcher)
  try {
    ui.sub('Mendeteksi package Multi Cloner dari layar beranda...');
    driver.shell('input keyevent 3');
    await sleep(900);

    const sw = getScreenSize(driver);
    for (let pageTry = 0; pageTry < 5; pageTry++) {
      const homeNodes = await dumpUiNodes(driver);
      const iconNode = homeNodes.find(
        (n) =>
          /^multi\s*cloner$/i.test(n.text.trim()) ||
          /^multi\s*cloner$/i.test(n.desc.trim()) ||
          /multi\s*cloner/i.test(n.label)
      );
      if (iconNode) {
        const tapY = iconNode.h >= 120 ? iconNode.cy : Math.max(80, iconNode.cy - 60);
        tapCoords(driver, iconNode.cx, tapY);
        await sleep(2000);
        const appNodes = await dumpUiNodes(driver);
        const detectedPkg =
          appNodes.find((n) => /multi\s*cloner|cari aplikasi\/ruang|tambah aplikasi/i.test(n.label))?.pkg ||
          appNodes.find((n) => n.pkg && !/systemui|launcher|home|termux|android/i.test(n.pkg))?.pkg;
        if (detectedPkg && isPackageInstalled(driver, detectedPkg)) {
          saveMultiClonerPkgCache(detectedPkg);
          return detectedPkg;
        }
        break;
      }

      if (pageTry < 2) {
        swipeCoords(driver, sw.width * 0.85, sw.height * 0.5, sw.width * 0.15, sw.height * 0.5, 220);
      } else {
        swipeCoords(driver, sw.width * 0.15, sw.height * 0.5, sw.width * 0.85, sw.height * 0.5, 220);
      }
      await sleep(700);
    }
  } catch {
    // Ignore
  }

  // 6. Fallback interaktif: kembalikan ke Termux & tampilkan daftar package pihak ketiga untuk dipilih 1x
  try {
    driver.shell('am start --activity-reorder-to-front -n com.termux/.app.TermuxActivity >/dev/null 2>&1 || true');
    await sleep(400);
  } catch {
    // Ignore
  }

  const orderedPkgs = [
    ...likelyCandidates,
    ...thirdPartyPkgs.filter((p) => !likelyCandidates.includes(p)),
  ];

  if (orderedPkgs.length > 0) {
    ui.warn('Package Multi Cloner tidak terdeteksi otomatis. Pilih dari daftar aplikasi terinstal:');
    const shown = orderedPkgs.slice(0, 35);
    shown.forEach((p, idx) => {
      console.log(`     ${C.brightCyan}${idx + 1}.${C.reset} ${C.white}${p}${C.reset}`);
    });
    while (true) {
      const pick = await promptInput(
        `\n${C.brightCyan}👉 Pilih nomor (1-${shown.length}) atau ketik nama package Multi Cloner: ${C.reset}`
      );
      if (!pick) continue;
      let chosen = pick.trim();
      if (/^\d+$/.test(chosen)) {
        const idx = Number(chosen) - 1;
        if (idx >= 0 && idx < shown.length) {
          chosen = shown[idx];
        } else {
          ui.warn(`Nomor harus antara 1 sampai ${shown.length}.`);
          continue;
        }
      }
      if (isPackageInstalled(driver, chosen)) {
        saveMultiClonerPkgCache(chosen);
        ui.ok(`Package disimpan ke .multi-cloner-pkg: ${chosen}`);
        return chosen;
      }
      ui.warn(`Package "${chosen}" tidak ditemukan di perangkat.`);
    }
  }

  throw new Error(
    'Aplikasi Multi Cloner tidak ditemukan. Pastikan terinstal atau jalankan: MULTI_CLONER_PKG=<nama.package> node bot4.mjs'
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
  const namePart = profile.nameFilled === false ? '' : ` | ${profile.firstName} ${profile.lastName}`;
  const line = `${email} | Clone #${cloneNum}${namePart} | ${dd}-${mm}-${profile.year}\n`;
  fs.appendFileSync(path.resolve(process.cwd(), 'muse-berhasil.txt'), line, 'utf-8');
}

// ============================================================================
// HELPER MULTI CLONER: BUKA -> KLIK SEARCH -> KETIK NOMOR -> TAP MUSE #N
// ============================================================================
function isMultiClonerSearchScreen(nodes, screen, multiClonerPkg) {
  const pkgNodes = multiClonerPkg ? nodes.filter((n) => !n.pkg || n.pkg === multiClonerPkg) : nodes;
  return pkgNodes.some((n) => {
    if (n.cy >= screen.height * 0.18) return false;
    return (
      /EditText/i.test(n.cls) ||
      /cari aplikasi\/ruang|cari aplikasi|search/i.test(n.label)
    );
  });
}

function isMultiClonerMainScreen(nodes, screen, multiClonerPkg) {
  const pkgNodes = multiClonerPkg ? nodes.filter((n) => !n.pkg || n.pkg === multiClonerPkg) : nodes;
  return pkgNodes.some(
    (n) =>
      (/multi cloner/i.test(n.label) && n.cy < screen.height * 0.2) ||
      /tambah aplikasi|aktifkan izin notifikasi/i.test(n.label)
  );
}

function findMultiClonerSearchIcon(nodes, screen, multiClonerPkg) {
  const pkgNodes = multiClonerPkg ? nodes.filter((n) => !n.pkg || n.pkg === multiClonerPkg) : nodes;
  const titleNode = pkgNodes.find(
    (n) => /multi cloner/i.test(n.text.trim()) && n.cy < screen.height * 0.2
  );

  const headerTop = titleNode ? Math.max(0, titleNode.cy - 90) : Math.round(screen.height * 0.03);
  const headerBottom = titleNode ? titleNode.cy + 90 : Math.round(screen.height * 0.14);
  const headerCy = titleNode ? titleNode.cy : Math.round(screen.height * 0.076);
  const targetSearchX = Math.round(screen.width * 0.583);
  // Jangan pakai titleNode.bounds.x2 karena TextView judul bisa melebar menutupi ikon Edit/Search
  const minX = Math.round(screen.width * 0.38);
  const searchMinX = Math.round(screen.width * 0.50);
  const searchMaxX = Math.round(screen.width * 0.66);

  // 1. Cek berdasarkan id / content-desc jika tersedia di XML (pastikan bukan ikon clean/qr/setting/edit)
  const explicitSearch = pkgNodes.find(
    (n) =>
      n.cy >= headerTop &&
      n.cy <= headerBottom &&
      n.cx >= minX &&
      n.cx <= searchMaxX &&
      /search|cari|find|magnif/i.test(`${n.id} ${n.desc} ${n.text}`) &&
      !/clean|clear|cache|broom|sapu|brush|qr|scan|setting|edit|ubah/i.test(`${n.id} ${n.desc} ${n.text}`)
  );
  if (explicitSearch) {
    return { cx: explicitSearch.cx, cy: explicitSearch.cy, headerCy, source: 'id/desc' };
  }

  // 2. Di header kanan Multi Cloner terdapat 5 ikon sejajar:
  //    [0] Edit (~46.3%), [1] Search (~58.3%), [2] QR (~70.4%), [3] Clean/Sapu (~82.4%), [4] Settings (~94.0%)
  const headerIcons = pkgNodes
    .filter(
      (n) =>
        n.cy >= headerTop &&
        n.cy <= headerBottom &&
        n.cx >= minX &&
        n.w >= 32 &&
        n.w <= 190 &&
        n.h >= 32 &&
        n.h <= 190 &&
        !/textview/i.test(n.cls)
    )
    .sort((a, b) => a.cx - b.cx);

  // Gabungkan node yang terlalu berdekatan (< 45px) agar container & ImageView tidak terhitung ganda
  const distinctIcons = [];
  for (const icon of headerIcons) {
    if (!distinctIcons.some((existing) => Math.abs(existing.cx - icon.cx) < 45)) {
      distinctIcons.push(icon);
    }
  }

  // Jika semua 5 ikon header terdeteksi rapi, urutan ke-2 (index 1) berada di zona 50%-66%
  if (
    distinctIcons.length === 5 &&
    distinctIcons[1].cx >= searchMinX &&
    distinctIcons[1].cx <= searchMaxX
  ) {
    const searchIcon = distinctIcons[1];
    return { cx: searchIcon.cx, cy: searchIcon.cy, headerCy, source: 'header-5-index-2' };
  }

  // Jika tidak tepat 5 node (mis. sebagian ikon tergabung), pilih ikon yang berada di zona kaca pembesar (50%-66%)
  const searchZoneIcon = distinctIcons
    .filter((n) => n.cx >= searchMinX && n.cx <= searchMaxX)
    .sort((a, b) => Math.abs(a.cx - targetSearchX) - Math.abs(b.cx - targetSearchX))[0];
  if (searchZoneIcon) {
    return { cx: searchZoneIcon.cx, cy: searchZoneIcon.cy, headerCy, source: 'search-zone-x' };
  }

  // 3. Fallback koordinat persis posisi ikon kaca pembesar di pict 2 (~58.3% lebar layar)
  return {
    cx: targetSearchX,
    cy: headerCy,
    headerCy,
    source: 'exact-header-ratio',
  };
}

function findMuseCardInMultiCloner(nodes, screen, multiClonerPkg, targetNum) {
  const pkgNodes = multiClonerPkg ? nodes.filter((n) => !n.pkg || n.pkg === multiClonerPkg) : nodes;
  const targetStr = String(targetNum);

  // Cari badge nomor ruang yang persis cocok (mis. "21" atau "#21") di area daftar (di bawah bar pencarian)
  const badgeRegex = new RegExp(`^#?\\s*${targetStr}$`);
  const badgeNodes = pkgNodes
    .filter(
      (n) =>
        (badgeRegex.test(n.text.trim()) || badgeRegex.test(n.desc.trim())) &&
        n.cy >= screen.height * 0.12 &&
        n.cy <= screen.height * 0.88 &&
        n.cx <= screen.width * 0.25
    )
    .sort((a, b) => a.cy - b.cy);

  const museLabels = pkgNodes.filter(
    (n) =>
      /^muse(\s*\(\d+\))?$/i.test(n.text.trim()) &&
      n.cy >= screen.height * 0.14 &&
      n.cy <= screen.height * 0.90
  );

  if (badgeNodes.length > 0) {
    const badge = badgeNodes[0];
    // Cari label "Muse" yang berada dalam kartu yang sama tepat di bawah/sekitar badge nomor
    const matchingMuse =
      museLabels.find(
        (m) =>
          m.bounds.y1 >= badge.bounds.y1 - 20 &&
          m.cy <= badge.bounds.y1 + Math.round(screen.height * 0.17)
      ) ||
      museLabels
        .slice()
        .sort((a, b) => Math.abs(a.cy - badge.cy) - Math.abs(b.cy - badge.cy))[0];

    if (matchingMuse) {
      return {
        label: matchingMuse.text.trim(),
        cx: matchingMuse.cx,
        cy: Math.max(badge.bounds.y1 + 40, matchingMuse.cy - 25),
      };
    }

    // Jika teks "Muse" tidak terbaca XML tetapi kartu #21 tampil, ketuk area ikon Muse di kiri kartu #21
    return {
      label: `Muse #${targetNum}`,
      cx: Math.round(screen.width * 0.13),
      cy: badge.bounds.y1 + Math.round(screen.height * 0.065),
    };
  }

  return null;
}

async function openMultiCloner(driver, multiClonerPkg, mainComponent, screen) {
  ui.sub('Membuka jendela Multi Cloner...');
  for (let i = 0; i < 3; i++) {
    try {
      if (mainComponent) {
        driver.shell(
          `am start --activity-single-top --activity-reorder-to-front -n ${mainComponent} >/dev/null 2>&1 || monkey -p ${multiClonerPkg} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`
        );
      } else {
        driver.shell(`monkey -p ${multiClonerPkg} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1`);
      }
    } catch {
      // Ignore
    }

    const ready = await waitForUi(
      driver,
      (nodes) =>
        isMultiClonerSearchScreen(nodes, screen, multiClonerPkg) ||
        isMultiClonerMainScreen(nodes, screen, multiClonerPkg),
      7000,
      350
    );
    if (ready) return ready.nodes;
  }

  const shot = captureScreenshot(driver, 'open-multicloner-fail');
  throw new Error(`Gagal membuka aplikasi Multi Cloner.${shot ? ` Screenshot: ${shot}` : ''}`);
}

async function searchAndOpenMuseInMultiCloner(driver, multiClonerPkg, mainComponent, screen, cloneNum) {
  let nodes = await openMultiCloner(driver, multiClonerPkg, mainComponent, screen);

  // 1. Jika masih di layar utama Multi Cloner, ketuk ikon Search (kaca pembesar) di pojok kanan atas
  if (!isMultiClonerSearchScreen(nodes, screen, multiClonerPkg)) {
    const searchIcon = findMultiClonerSearchIcon(nodes, screen, multiClonerPkg);
    ui.sub(`Tap ikon Search kaca pembesar (${searchIcon.cx}, ${searchIcon.cy}) [${searchIcon.source}]...`);
    tapCoords(driver, searchIcon.cx, searchIcon.cy);

    const searchWait = await waitForUi(
      driver,
      (cur) => isMultiClonerSearchScreen(cur, screen, multiClonerPkg),
      4500,
      300
    );
    if (searchWait) {
      nodes = searchWait.nodes;
    } else {
      // Jika tidak sengaja membuka menu lain (misal cache/qr/settings), tekan Back lalu tap koordinat kaca pembesar
      if (!isMultiClonerMainScreen(await dumpUiNodes(driver), screen, multiClonerPkg)) {
        driver.shell('input keyevent 4');
        await sleep(500);
      }
      const fx = Math.round(screen.width * 0.583);
      const fy = searchIcon.headerCy || Math.round(screen.height * 0.076);
      ui.sub(`Retry tap ikon Search kaca pembesar (${fx}, ${fy})...`);
      tapCoords(driver, fx, fy);
      const retryWait = await waitForUi(
        driver,
        (cur) => isMultiClonerSearchScreen(cur, screen, multiClonerPkg),
        4500,
        300
      );
      if (!retryWait) {
        const shot = captureScreenshot(driver, `no-search-bar-${cloneNum}`);
        throw new Error(`Kolom Cari Aplikasi/Ruang tidak muncul.${shot ? ` Screenshot: ${shot}` : ''}`);
      }
      nodes = retryWait.nodes;
    }
  }

  // 2. Jika ada tombol silang (X) untuk hapus pencarian sebelumnya, ketuk terlebih dahulu
  const clearBtn = nodes.find(
    (n) =>
      n.cy < screen.height * 0.16 &&
      n.cx > screen.width * 0.84 &&
      (!multiClonerPkg || !n.pkg || n.pkg === multiClonerPkg) &&
      (n.clickable || /clear|close|hapus|x/i.test(n.id + n.desc + n.text))
  );
  if (clearBtn) {
    tapCoords(driver, clearBtn.cx, clearBtn.cy);
    await sleep(250);
    nodes = await dumpUiNodes(driver);
  }

  // 3. Ketuk kolom EditText pencarian lalu ketik nomor clone (mis. 21)
  const searchBox = findNode(
    nodes,
    (n) =>
      /EditText/i.test(n.cls) &&
      n.cy < screen.height * 0.18 &&
      (!multiClonerPkg || !n.pkg || n.pkg === multiClonerPkg)
  );

  const targetStr = String(cloneNum);
  if (searchBox) {
    const hasExistingValue =
      Boolean(searchBox.text) && !/cari aplikasi/i.test(searchBox.text.trim());
    await typeIntoNode(driver, searchBox, targetStr, hasExistingValue);
  } else {
    tapCoords(driver, Math.round(screen.width * 0.42), Math.round(screen.height * 0.075));
    await sleep(250);
    driver.shell(`input text ${escapeAndroidInputText(targetStr)}`);
  }

  ui.sub(`Mengetik nomor "${targetStr}" pada pencarian Multi Cloner...`);
  await sleep(650);

  // 4. Tunggu kartu ruang #targetNum & ikon Muse muncul, lalu klik Muse di ruang tersebut
  const foundCard = await waitForUi(
    driver,
    (cur) => findMuseCardInMultiCloner(cur, screen, multiClonerPkg, cloneNum),
    6000,
    350
  );

  if (!foundCard) {
    const shot = captureScreenshot(driver, `no-muse-room${cloneNum}`);
    throw new Error(`Muse nomor #${cloneNum} tidak ditemukan di hasil pencarian Multi Cloner.${shot ? ` Screenshot: ${shot}` : ''}`);
  }

  const museTile = foundCard.hit;
  ui.sub(`Tap "${museTile.label}" di ruang #${cloneNum} (${museTile.cx}, ${museTile.cy})...`);
  tapCoords(driver, museTile.cx, museTile.cy);
  await sleep(1400);
}

// ============================================================================
// FASE 1: BUKA MUSE DI MULTI CLONER -> ISI EMAIL -> SAMPAI MUNCUL KOLOM OTP
// ============================================================================
async function openMuseCloneAndFillEmailUntilOtp(driver, multiClonerPkg, mainComponent, screen, clonePage, email, idx, total) {
  ui.step(`EMAIL ${idx + 1}/${total}`, `Cari & buka Muse #${clonePage} -> isi ${email}...`);
  await searchAndOpenMuseInMultiCloner(driver, multiClonerPkg, mainComponent, screen, clonePage);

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
  multiClonerPkg,
  multiClonerMainComponent,
  screen,
  clonePage,
  email,
  otp,
  cachedOtpNodes,
  idx,
  total
) {
  ui.step(`OTP ${idx + 1}/${total}`, `Cari & buka Muse #${clonePage} -> kirim OTP ${otp} (${email})...`);
  await searchAndOpenMuseInMultiCloner(driver, multiClonerPkg, multiClonerMainComponent, screen, clonePage);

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
        /selesaikan pembuatan akun|finish creating your account|nama depan|first name|ulang tahun|birthday|gabung ke daftar tunggu|anda dalam daftar tunggu/i.test(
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
        /selesaikan pembuatan akun|finish creating your account|nama depan|first name|ulang tahun|birthday|gabung ke daftar tunggu|join the waitlist|anda dalam daftar tunggu|you['’]?re on the waitlist/i.test(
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
    const editFields = findAllNodes(
      postOtp.nodes,
      (n) =>
        /EditText/i.test(n.cls) &&
        !/hari|day|bulan|month|tahun|year|tanggal|date/i.test(n.label)
    );

    if (editFields.length >= 2) {
      profile.nameFilled = true;
      ui.sub(
        `[Muse #${clonePage}] Profil: ${profile.firstName} ${profile.lastName} | ${profile.day}-${profile.month}-${profile.year}`
      );
      await typeIntoNode(driver, editFields[0], profile.firstName, true);
      await typeIntoNode(driver, editFields[1], profile.lastName, true);
    } else if (editFields.length === 1) {
      profile.nameFilled = true;
      ui.sub(
        `[Muse #${clonePage}] Nama: ${profile.firstName} ${profile.lastName} | ${profile.day}-${profile.month}-${profile.year}`
      );
      await typeIntoNode(driver, editFields[0], `${profile.firstName} ${profile.lastName}`, true);
    } else {
      profile.nameFilled = false;
      ui.sub(
        `[Muse #${clonePage}] Kolom nama tidak ada — langsung isi tanggal lahir: ${profile.day}-${profile.month}-${profile.year}`
      );
    }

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
      /^\s*(konfirmasi|confirm|simpan|save|daftar|sign up|lanjut|lanjutkan|continue|berikutnya|next)\s*$/i.test(n.label)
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

  const multiClonerPkg = await resolveMultiClonerPackage(driver);
  ui.ok(`Multi Cloner terdeteksi: ${multiClonerPkg}`);

  const screen = getScreenSize(driver);
  ui.sub(`Resolusi layar HP: ${screen.width}x${screen.height}`);

  // 1. Pisahkan argumen CLI (email/file vs nomor mulai) agar tidak salah lompati prompt
  const cliTokens = process.argv.slice(2).map((t) => String(t || '').trim()).filter(Boolean);
  let argStartPage = 0;
  const emailArgTokens = [];
  for (const tok of cliTokens) {
    if (/^\d+$/.test(tok) && !argStartPage) {
      const n = Number(tok);
      if (Number.isInteger(n) && n >= 1) {
        argStartPage = n;
        continue;
      }
    }
    emailArgTokens.push(tok);
  }

  let emails = [];
  while (emails.length === 0) {
    const emailInput =
      emailArgTokens.length > 0
        ? emailArgTokens.splice(0, emailArgTokens.length).join(' ')
        : await promptInput(
            `\n${C.brightCyan}👉 Masukkan email (pisah koma untuk bulk, atau file .txt): ${C.reset}`
          );

    if (!emailInput) {
      ui.warn('Email belum dimasukkan. Silakan isi minimal 1 email.');
      continue;
    }

    const possibleFile = path.resolve(process.cwd(), emailInput);
    if (!emailInput.includes('@') && fs.existsSync(possibleFile) && fs.statSync(possibleFile).isFile()) {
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
      ui.warn('Format email tidak valid atau file .txt kosong. Contoh: a@gmail.com,b@gmail.com');
    }
  }

  // 2. Input nomor awal Muse di Multi Cloner (contoh: 21)
  let startPage = argStartPage;
  while (!Number.isInteger(startPage) || startPage < 1) {
    const startPageRaw = await promptInput(
      `${C.brightCyan}👉 Mulai dari Muse nomor berapa di Multi Cloner? (contoh: 21): ${C.reset}`
    );
    const n = Number(startPageRaw);
    if (Number.isInteger(n) && n >= 1) {
      startPage = n;
    } else {
      ui.warn('Masukkan angka ruang yang valid (minimal 1, misal 21).');
    }
  }

  const endPage = startPage + emails.length - 1;
  const pageRangeText = emails.length === 1 ? `#${startPage}` : `#${startPage} s/d #${endPage}`;
  ui.ok(`Target: ${emails.length} akun -> Muse Multi Cloner ${pageRangeText}`);

  const jobs = emails.map((email, i) => ({
    index: i,
    email,
    clonePage: startPage + i,
    otpNodes: null,
    otp: '',
    status: 'pending',
  }));

  // Ambil komponen utama Multi Cloner agar balik ke jendela Multi Cloner lebih cepat
  await openMultiCloner(driver, multiClonerPkg, '', screen);
  let multiClonerMainComponent = '';
  try {
    const focusOut = driver.shell('dumpsys window | grep -E "mCurrentFocus|mFocusedApp" || true');
    const compMatch = focusOut.match(new RegExp(`(${multiClonerPkg.replace(/\./g, '\\.')}/[^\\s}]+)`));
    if (compMatch) multiClonerMainComponent = compMatch[1];
  } catch {
    // Ignore
  }

  // FASE 1: Buka Multi Cloner -> search & buka Muse #startPage .. #endPage -> isi email -> layar OTP
  ui.step('FASE 1', `Membuka Muse ${pageRangeText} via pencarian Multi Cloner & mengirim email...`);
  const otpPendingJobs = [];
  for (const job of jobs) {
    try {
      job.otpNodes = await openMuseCloneAndFillEmailUntilOtp(
        driver,
        multiClonerPkg,
        multiClonerMainComponent,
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
      `cmd notification post -S bigtext -t "Muse Multi Cloner Butuh OTP" "muse_bulk_otp" "Masukkan ${otpPendingJobs.length} OTP di Termux." >/dev/null 2>&1 || true`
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
        multiClonerPkg,
        multiClonerMainComponent,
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
