/**
 * Gate Launcher Utama (main.mjs) untuk Bot 0 - Bot 6 & VPN Check
 *
 * Jalankan interaktif : node main.mjs
 * Jalankan langsung   : node main.mjs <nomor|alias> [argumen...]
 *   Contoh:
 *     node main.mjs 1
 *     node main.mjs bot1
 *     node main.mjs bot3 5
 *     node main.mjs bot5 emails.txt
 *     node main.mjs bot6 --import-cookies
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';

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

const BOTS = [
  {
    key: '1',
    aliases: ['bot', 'bot0', 'gpay', 'close'],
    label: 'bot',
    file: 'bot.mjs',
    defaultArgs: [],
    title: 'Close Payment Profile & Family',
    desc: 'Menutup profil Google Payments & membersihkan Google Family dari accounts.json.',
  },
  {
    key: '2',
    aliases: ['bot1', 'pass', 'auth', 'password'],
    label: 'bot1',
    file: 'bot1.mjs',
    defaultArgs: [],
    title: 'Auto Ganti Password & Authenticator',
    desc: 'Mengubah sandi Google & merotasi Google Authenticator (2FA) dari accounts.json.',
  },
  {
    key: '3',
    aliases: ['bot2', 'captcha', 'check', 'checker'],
    label: 'bot2',
    file: 'bot2.mjs',
    defaultArgs: [],
    title: 'Check Captcha & Status Email (Live/Die)',
    desc: 'Mengecek email dari emails.txt (LIVE vs DIE/reCAPTCHA) ke live.txt & die.txt.',
  },
  {
    key: '4',
    aliases: ['bot3', 'muse-reg', 'waitlist'],
    label: 'bot3',
    file: 'bot3.mjs',
    defaultArgs: [],
    title: 'Muse.ai Bulk Auto-Register & Waitlist',
    desc: 'Daftar akun Muse.ai paralel via Playwright + OTP + isi profil/tgl lahir -> muse-berhasil.txt.',
  },
  {
    key: '5',
    aliases: ['bot4', 'multicloner', 'cloner', 'adb'],
    label: 'bot4',
    file: 'bot4.mjs',
    defaultArgs: [],
    title: 'Muse Multi Cloner Bulk Bot (ADB / Shizuku)',
    desc: 'Otomasi registrasi Muse via pencarian ruang di aplikasi Multi Cloner (ADB/Shizuku).',
  },
  {
    key: '6',
    aliases: ['bot5', 'cookie', 'cookies', 'muse-cookie'],
    label: 'bot5',
    file: 'bot5.mjs',
    defaultArgs: [],
    title: 'Muse.ai Bulk Login & Cookie Exporter',
    desc: 'Login Muse.ai via Email + OTP (single/bulk) lalu ekspor session JSON / batch txt.',
  },
  {
    key: '7',
    aliases: ['bot6', 'ocr', 'lens'],
    label: 'bot6',
    file: 'bot6.mjs',
    defaultArgs: [],
    title: 'Google Lens Comic OCR (Desktop Headless)',
    desc: 'Ekstrak teks komik di ./input-komik via Google Lens ke ./output-komik/semua-teks.txt.',
  },
  {
    key: '8',
    aliases: ['bot6-import', 'import-cookies', 'lens-import'],
    label: 'bot6 --import-cookies',
    file: 'bot6.mjs',
    defaultArgs: ['--import-cookies'],
    title: 'Google Lens Import Cookies (./cookies.json)',
    desc: 'Impor ./cookies.json secara headless ke profil ./profiles/lens-session untuk bot6.',
  },
  {
    key: '9',
    aliases: ['vpn', 'check-vpn'],
    label: 'vpn',
    file: 'vpn.mjs',
    defaultArgs: [],
    title: 'Cek Status Proton VPN / WireGuard',
    desc: 'Menguji konfigurasi proton-wg.conf / vpn.config.json dan IP keluar browser.',
  },
];

function getBoxWidth() {
  const cols = process.stdout.columns || 64;
  return Math.max(46, Math.min(cols - 2, 76));
}

function renderMenu() {
  const width = getBoxWidth();
  const line = `${C.brightCyan}${'─'.repeat(width)}${C.reset}`;
  console.log('');
  console.log(line);
  console.log(`${C.bold}${C.white}  GATE LAUNCHER — GPAY CLOSER & AUTOMATION SUITE${C.reset}`);
  console.log(`${C.dim}  Pilih bot yang ingin dijalankan (atau ketik nama bot, mis. bot3)${C.reset}`);
  console.log(line);

  for (const item of BOTS) {
    const num = `${C.bold}${C.brightCyan}${item.key}.${C.reset}`;
    const tag = `${C.brightYellow}(${item.label})${C.reset}`;
    console.log(`  ${num} ${tag} ${C.bold}${C.white}${item.title}${C.reset}`);
    console.log(`     ${C.dim}${item.desc}${C.reset}`);
  }

  console.log(`  ${C.bold}${C.red}0.${C.reset} ${C.dim}Keluar${C.reset}`);
  console.log(line);
}

function askLine(question) {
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

function findBot(token) {
  const clean = String(token || '').trim().toLowerCase();
  if (!clean) return null;
  return (
    BOTS.find(
      (b) =>
        b.key === clean ||
        b.label.toLowerCase() === clean ||
        b.file.toLowerCase() === clean ||
        b.aliases.includes(clean)
    ) || null
  );
}

function runBot(entry, extraArgs = []) {
  return new Promise((resolve) => {
    const scriptPath = path.resolve(process.cwd(), entry.file);
    if (!fs.existsSync(scriptPath)) {
      console.log(`${C.brightRed}✖ File ${entry.file} tidak ditemukan di ${process.cwd()}.${C.reset}`);
      return resolve(1);
    }

    const finalArgs = [...entry.defaultArgs, ...extraArgs];
    const cmdLabel = `node ${entry.file}${finalArgs.length ? ` ${finalArgs.join(' ')}` : ''}`;
    console.log('');
    console.log(`${C.brightCyan}▶ Menjalankan:${C.reset} ${C.bold}${C.white}${cmdLabel}${C.reset}`);
    console.log(`${C.dim}${'─'.repeat(Math.min(getBoxWidth(), 60))}${C.reset}`);

    const child = spawn(process.execPath, [scriptPath, ...finalArgs], {
      cwd: process.cwd(),
      stdio: 'inherit',
      env: process.env,
    });

    const onSigint = () => {
      if (!child.killed) {
        child.kill('SIGINT');
      }
    };
    process.on('SIGINT', onSigint);

    child.on('error', (err) => {
      process.off('SIGINT', onSigint);
      console.log(`${C.brightRed}✖ Gagal menjalankan ${entry.file}: ${err.message}${C.reset}`);
      resolve(1);
    });

    child.on('exit', (code, signal) => {
      process.off('SIGINT', onSigint);
      console.log('');
      if (signal) {
        console.log(`${C.yellow}⚠ ${entry.file} dihentikan oleh sinyal ${signal}.${C.reset}`);
        return resolve(130);
      }
      if (code === 0) {
        console.log(`${C.brightGreen}✓ ${entry.file} selesai dengan status OK (exit code 0).${C.reset}`);
      } else {
        console.log(`${C.brightYellow}⚠ ${entry.file} selesai dengan exit code ${code ?? 1}.${C.reset}`);
      }
      resolve(code ?? 0);
    });
  });
}

async function main() {
  const cliArgs = process.argv.slice(2);

  // Mode eksekusi langsung via argumen CLI: node main.mjs <pilihan> [args...]
  if (cliArgs.length > 0) {
    const [target, ...rest] = cliArgs;
    if (target === '--list' || target === '-l' || target === 'list') {
      renderMenu();
      return;
    }
    const selected = findBot(target);
    if (!selected) {
      console.log(`${C.brightRed}✖ Pilihan/bot tidak dikenal: "${target}"${C.reset}`);
      renderMenu();
      process.exitCode = 1;
      return;
    }
    const code = await runBot(selected, rest);
    process.exitCode = code;
    return;
  }

  // Mode menu interaktif
  while (true) {
    renderMenu();
    const raw = await askLine(
      `\n${C.brightCyan}👉 Pilih nomor (1-9, 0=keluar) [+ opsional argumen]: ${C.reset}`
    );

    if (!raw) continue;
    const parts = raw.split(/\s+/).filter(Boolean);
    const choice = parts[0].toLowerCase();
    const extraArgs = parts.slice(1);

    if (choice === '0' || choice === 'q' || choice === 'quit' || choice === 'exit') {
      console.log(`${C.dim}Keluar dari gate launcher.${C.reset}`);
      break;
    }

    const selected = findBot(choice);
    if (!selected) {
      console.log(`${C.brightRed}✖ Pilihan "${parts[0]}" tidak tersedia. Masukkan angka 1-9 atau nama bot.${C.reset}`);
      continue;
    }

    await runBot(selected, extraArgs);

    const next = await askLine(
      `\n${C.dim}Tekan Enter untuk kembali ke menu utama (atau ketik q untuk keluar): ${C.reset}`
    );
    if (next.toLowerCase() === 'q' || next.toLowerCase() === 'exit' || next === '0') {
      break;
    }
  }
}

main().catch((err) => {
  console.error(`${C.brightRed}✖ Fatal error main.mjs: ${err.message}${C.reset}`);
  process.exitCode = 1;
});
