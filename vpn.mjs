/**
 * Proton VPN / WireGuard Network Adapter untuk Playwright Core
 *
 * Mendukung 3 mode (otomatis terdeteksi pada mode "auto"):
 * 1. wireproxy  : Membaca file konfigurasi WireGuard Proton VPN (.conf) dan
 *                 menjalankan proxy SOCKS5 lokal tanpa akses root (cocok di Termux/Linux).
 * 2. proxy      : Menggunakan proxy SOCKS5/HTTP WireGuard eksternal (mis. VPN_PROXY=socks5://127.0.0.1:1080).
 * 3. system     : Menggunakan koneksi Proton VPN / WireGuard aktif di sistem/HP
 *                 dengan proteksi anti-WebRTC leak & disable DoH pada Chromium.
 */

import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

// Patch Termux Android agar playwright-core tidak melempar "Unsupported platform: android"
if (process.platform === 'android') {
  Object.defineProperty(process, 'platform', {
    value: 'linux',
    configurable: true,
  });
}

const DEFAULT_CONFIG = {
  mode: 'auto', // 'auto' | 'wireproxy' | 'proxy' | 'system'
  wgConfigPath: 'proton-wg.conf',
  proxyServer: '',
  proxyUsername: '',
  proxyPassword: '',
  checkIpOnStart: true,
  requireProtonOrVpn: false,
  blockWebRtcLeak: true,
  disableChromeDoh: true,
  disableQuic: false,
};

const WG_CONF_CANDIDATES = [
  'proton-wg.conf',
  'proton.conf',
  'wg0.conf',
  'wireguard.conf',
];

export function loadVpnConfig(overrides = {}) {
  const cfgCandidates = [
    path.resolve(process.cwd(), 'vpn.config.json'),
    path.join(MODULE_DIR, 'vpn.config.json'),
  ];
  const cfgPath = cfgCandidates.find((p) => fs.existsSync(p));
  let fileCfg = {};
  if (cfgPath) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    } catch {
      fileCfg = {};
    }
  }

  return {
    ...DEFAULT_CONFIG,
    ...fileCfg,
    ...overrides,
    mode: String(
      overrides.mode || process.env.VPN_MODE || fileCfg.mode || DEFAULT_CONFIG.mode
    ).toLowerCase(),
    wgConfigPath:
      overrides.wgConfigPath ||
      process.env.WG_CONF_PATH ||
      fileCfg.wgConfigPath ||
      DEFAULT_CONFIG.wgConfigPath,
    proxyServer:
      overrides.proxyServer ??
      (process.env.VPN_PROXY || process.env.PROXY_URL || fileCfg.proxyServer || ''),
    proxyUsername:
      overrides.proxyUsername ?? (process.env.VPN_PROXY_USER || fileCfg.proxyUsername || ''),
    proxyPassword:
      overrides.proxyPassword ?? (process.env.VPN_PROXY_PASS || fileCfg.proxyPassword || ''),
    requireProtonOrVpn:
      overrides.requireProtonOrVpn !== undefined
        ? Boolean(overrides.requireProtonOrVpn)
        : process.env.VPN_REQUIRE === '1' ||
          process.env.VPN_REQUIRE === 'true' ||
          Boolean(fileCfg.requireProtonOrVpn),
  };
}

function resolveWgConfigFile(preferredPath) {
  const candidates = [preferredPath, ...WG_CONF_CANDIDATES].filter(Boolean);
  const searchRoots = Array.from(new Set([process.cwd(), MODULE_DIR]));
  for (const relOrAbs of candidates) {
    if (path.isAbsolute(relOrAbs)) {
      if (fs.existsSync(relOrAbs) && fs.statSync(relOrAbs).isFile()) return relOrAbs;
      continue;
    }
    for (const root of searchRoots) {
      const abs = path.resolve(root, relOrAbs);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        return abs;
      }
    }
  }
  return null;
}

function resolveWireproxyBinary() {
  const pathDirs = (process.env.PATH || '')
    .split(path.delimiter)
    .filter(Boolean)
    .map((dir) => path.join(dir, 'wireproxy'));

  const candidates = [
    process.env.WIREPROXY_PATH,
    path.resolve(process.cwd(), 'wireproxy'),
    path.join(MODULE_DIR, 'wireproxy'),
    process.env.PREFIX ? path.join(process.env.PREFIX, 'bin', 'wireproxy') : '',
    '/data/data/com.termux/files/usr/bin/wireproxy',
    path.join(os.homedir(), 'go', 'bin', 'wireproxy'),
    path.join(os.homedir(), '.local', 'bin', 'wireproxy'),
    '/usr/local/bin/wireproxy',
    '/usr/bin/wireproxy',
    ...pathDirs,
  ].filter(Boolean);

  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {
      // Ignore invalid path
    }
  }
  return null;
}

function findFreeLocalPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function waitForPortOpen(host, port, timeoutMs = 8000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      const socket = net.createConnection({ host, port });
      socket.once('connect', () => {
        socket.destroy();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - start >= timeoutMs) {
          reject(new Error(`Timeout menunggu proxy WireGuard di ${host}:${port}`));
        } else {
          setTimeout(tryConnect, 200);
        }
      });
    };
    tryConnect();
  });
}

function buildWireproxyConfig(rawWgConf, socksPort) {
  const allowIpv6 = process.env.VPN_ALLOW_IPV6 === 'true';
  const allowedInterfaceKeys = new Set(['privatekey', 'address', 'dns', 'mtu']);
  const allowedPeerKeys = new Set([
    'publickey',
    'presharedkey',
    'endpoint',
    'allowedips',
    'persistentkeepalive',
  ]);

  const filterIpv4List = (rawVal) => {
    const parts = rawVal
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
    if (allowIpv6 || parts.length === 0) return rawVal;
    const ipv4Only = parts.filter((v) => !v.includes(':'));
    return (ipv4Only.length > 0 ? ipv4Only : parts).join(', ');
  };

  const outLines = [];
  let section = '';

  for (const rawLine of rawWgConf.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;

    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim().toLowerCase();
      if (section === 'interface') outLines.push('[Interface]');
      else if (section === 'peer') outLines.push('\n[Peer]');
      continue;
    }

    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    const keyLower = key.toLowerCase();

    if (section === 'interface' && allowedInterfaceKeys.has(keyLower)) {
      if (keyLower === 'dns' && val.includes(',')) {
        // Ambil DNS IPv4 pertama agar kompatibel di semua versi wireproxy
        val =
          val
            .split(',')
            .map((v) => v.trim())
            .find((v) => v.includes('.')) || val.split(',')[0].trim();
      } else if (keyLower === 'address') {
        val = filterIpv4List(val);
      }
      outLines.push(`${key} = ${val}`);
    } else if (section === 'peer' && allowedPeerKeys.has(keyLower)) {
      if (keyLower === 'allowedips') {
        val = filterIpv4List(val);
      }
      outLines.push(`${key} = ${val}`);
    }
  }

  outLines.push('\n[Socks5]');
  outLines.push(`BindAddress = 127.0.0.1:${socksPort}`);

  return outLines.join('\n') + '\n';
}

export async function initVpnSession(log = {}, overrides = {}) {
  const info = typeof log.info === 'function' ? log.info.bind(log) : () => {};
  const warn = typeof log.warn === 'function' ? log.warn.bind(log) : () => {};
  const ok = typeof log.ok === 'function' ? log.ok.bind(log) : () => {};

  const cfg = loadVpnConfig(overrides);
  let activeMode = cfg.mode;
  let proxyConfig = null;
  let wireproxyProc = null;
  let tempConfPath = null;
  let description = 'Sistem VPN / Proton VPN App';

  const wgConfFile = resolveWgConfigFile(cfg.wgConfigPath);
  const wireproxyBin = resolveWireproxyBinary();

  if (activeMode === 'auto') {
    if (cfg.proxyServer) {
      activeMode = 'proxy';
    } else if (wgConfFile && wireproxyBin) {
      activeMode = 'wireproxy';
    } else {
      activeMode = 'system';
      if (wgConfFile && !wireproxyBin) {
        warn(
          `File "${path.basename(wgConfFile)}" terdeteksi, tetapi "wireproxy" belum terpasang. Install di Termux: "pkg install wireproxy -y" agar tunnel WireGuard berjalan otomatis.`
        );
      }
    }
  }

  if (activeMode === 'wireproxy') {
    if (!wgConfFile) {
      throw new Error(
        `Mode wireproxy aktif tetapi file konfigurasi Proton WireGuard ("${cfg.wgConfigPath}") tidak ditemukan.`
      );
    }
    if (!wireproxyBin) {
      throw new Error(
        'Binary "wireproxy" tidak ditemukan! Di Termux jalankan "pkg install wireproxy -y", atau aktifkan aplikasi Proton VPN dan ubah mode ke "system" / "auto".'
      );
    }

    const socksPort = await findFreeLocalPort();
    const rawConf = fs.readFileSync(wgConfFile, 'utf-8');
    const wpConf = buildWireproxyConfig(rawConf, socksPort);
    tempConfPath = path.join(os.tmpdir(), `proton-wp-${crypto.randomBytes(6).toString('hex')}.conf`);
    fs.writeFileSync(tempConfPath, wpConf, { mode: 0o600 });

    let stderrLog = '';
    wireproxyProc = spawn(wireproxyBin, ['-c', tempConfPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    wireproxyProc.stderr?.on('data', (d) => {
      stderrLog += String(d);
    });

    try {
      await waitForPortOpen('127.0.0.1', socksPort, 8000);
      await new Promise((r) => setTimeout(r, 150));
      if (wireproxyProc.exitCode !== null) {
        throw new Error(`wireproxy berhenti dengan kode ${wireproxyProc.exitCode}`);
      }
    } catch (err) {
      wireproxyProc.kill('SIGTERM');
      try {
        fs.unlinkSync(tempConfPath);
      } catch {}
      throw new Error(
        `Gagal menjalankan tunnel WireGuard Proton (${path.basename(wgConfFile)}): ${err.message}${
          stderrLog ? ` | ${stderrLog.trim().slice(0, 180)}` : ''
        }`
      );
    }

    proxyConfig = { server: `socks5://127.0.0.1:${socksPort}` };
    description = `Proton WireGuard (${path.basename(wgConfFile)} -> socks5://127.0.0.1:${socksPort})`;
    ok(`Tunnel WireGuard aktif: ${description}`);
  } else if (activeMode === 'proxy') {
    if (!cfg.proxyServer) {
      throw new Error('Mode "proxy" dipilih tetapi proxyServer / VPN_PROXY kosong.');
    }
    proxyConfig = {
      server: cfg.proxyServer,
      ...(cfg.proxyUsername ? { username: cfg.proxyUsername } : {}),
      ...(cfg.proxyPassword ? { password: cfg.proxyPassword } : {}),
    };
    description = `WireGuard Proxy (${cfg.proxyServer})`;
    info(`Menggunakan Proxy WireGuard: ${cfg.proxyServer}`);
  } else {
    description = 'Proton VPN / WireGuard OS Interface';
    info(`Mode VPN: ${description} (anti-WebRTC leak & DoH-bypass aktif)`);
  }

  let ipChecked = false;

  const getChromiumArgs = (baseArgs = []) => {
    const args = [...baseArgs];
    if (cfg.blockWebRtcLeak) {
      args.push(
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        '--webrtc-ip-handling-policy=disable_non_proxied_udp'
      );
    }
    if (cfg.disableChromeDoh) {
      args.push('--disable-features=DnsOverHttps');
    }
    if (cfg.disableQuic || proxyConfig) {
      args.push('--disable-quic');
    }
    return args;
  };

  const getLaunchOptions = (options = {}) => {
    const { args = [], ...rest } = options;
    return {
      ...rest,
      args: getChromiumArgs(args),
      ...(proxyConfig ? { proxy: proxyConfig } : {}),
    };
  };

  const verifyBrowserIp = async (browserOrContext, force = false) => {
    if (!cfg.checkIpOnStart || (ipChecked && !force)) return null;
    ipChecked = true;

    if (activeMode === 'wireproxy' && (!wireproxyProc || wireproxyProc.exitCode !== null)) {
      throw new Error('Proses wireproxy Proton WireGuard tidak berjalan.');
    }

    let tempPage = null;
    try {
      tempPage = await browserOrContext.newPage();
      tempPage.setDefaultTimeout(12000);

      let data = null;
      let lastCheckErr = null;
      const geoEndpoints = [
        {
          url: 'https://ipwho.is/',
          parse: (j) => (j && j.ip ? j : null),
        },
        {
          url: 'https://ipapi.co/json/',
          parse: (j) =>
            j && j.ip
              ? {
                  ip: j.ip,
                  country: j.country_name || j.country,
                  country_code: j.country_code,
                  connection: { isp: j.org || '-', org: j.org || '-' },
                  timezone: { id: j.timezone || '' },
                }
              : null,
        },
      ];

      for (const ep of geoEndpoints) {
        try {
          await tempPage.goto(ep.url, { waitUntil: 'domcontentloaded', timeout: 12000 });
          const raw = await tempPage.evaluate(() => document.body?.innerText || '').catch(() => '');
          const parsed = ep.parse(JSON.parse(raw));
          if (parsed) {
            data = parsed;
            break;
          }
        } catch (epErr) {
          lastCheckErr = epErr;
        }
      }

      if (!data) {
        throw lastCheckErr || new Error('Gagal membaca IP keluar browser dari tunnel VPN.');
      }

      const isp = data.connection?.isp || data.connection?.org || '-';
      const country = data.country || data.country_code || '-';
      ok(`Jaringan Browser: ${data.ip} (${country} • ${isp})`);

      if (
        cfg.requireProtonOrVpn &&
        activeMode !== 'wireproxy' &&
        !/proton|datacamp|m247|packethub/i.test(`${isp} ${data.connection?.org || ''}`)
      ) {
        throw new Error(
          `IP aktif (${data.ip} - ${isp}) bukan Proton VPN! Pastikan Proton VPN WireGuard sudah terhubung.`
        );
      }
      return data;
    } catch (err) {
      if (cfg.requireProtonOrVpn) {
        throw new Error(`Koneksi Proton WireGuard gagal diverifikasi: ${err.message}`);
      }
      warn(`Cek IP VPN dilewati (${err.message})`);
    } finally {
      await tempPage?.close().catch(() => {});
    }
    return null;
  };

  const close = async () => {
    if (wireproxyProc && !wireproxyProc.killed) {
      wireproxyProc.kill('SIGTERM');
    }
    if (tempConfPath) {
      try {
        if (fs.existsSync(tempConfPath)) fs.unlinkSync(tempConfPath);
      } catch {
        // Ignore
      }
    }
  };

  return {
    mode: activeMode,
    description,
    proxy: proxyConfig,
    getChromiumArgs,
    getLaunchOptions,
    verifyBrowserIp,
    close,
  };
}

function resolveChromiumForCheck(pwChromium) {
  const candidates = [
    process.env.CHROMIUM_PATH,
    '/data/data/com.termux/files/usr/bin/chromium-browser',
    '/data/data/com.termux/files/usr/bin/chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // Ignore
    }
  }
  try {
    const pwPath = pwChromium.executablePath();
    if (pwPath && fs.existsSync(pwPath)) return pwPath;
  } catch {
    // Ignore
  }
  throw new Error('Binary Chromium tidak ditemukan! Set CHROMIUM_PATH.');
}

async function runCliVpnCheck() {
  const log = {
    info: (m) => console.log(`[INFO] ${m}`),
    warn: (m) => console.warn(`[WARN] ${m}`),
    ok: (m) => console.log(`[OK]   ${m}`),
  };

  let vpn = null;
  let browser = null;
  try {
    vpn = await initVpnSession(log);
    const { chromium } = await import('playwright-core');
    const executablePath = resolveChromiumForCheck(chromium);

    browser = await chromium.launch(
      vpn.getLaunchOptions({
        executablePath,
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      })
    );
    const context = await browser.newContext();
    const data = await vpn.verifyBrowserIp(context, true);
    await context.close().catch(() => {});

    if (data && data.ip) {
      const isp = `${data.connection?.isp || ''} ${data.connection?.org || ''}`.trim();
      const isProton =
        vpn.mode === 'wireproxy' || /proton|datacamp|m247|packethub/i.test(isp);
      console.log('');
      console.log(`Mode   : ${vpn.mode} (${vpn.description})`);
      console.log(`IP     : ${data.ip}`);
      console.log(`Negara : ${data.country || '-'} (${data.country_code || '-'})`);
      console.log(`ISP    : ${isp || '-'}`);
      console.log(
        `Status : ${
          isProton
            ? 'TERHUBUNG KE PROTON VPN / WIREGUARD'
            : 'TERHUBUNG KE JARINGAN NON-PROTON (aktifkan Proton VPN / install wireproxy)'
        }`
      );
    } else {
      console.warn('\nGagal membaca IP publik dari browser.');
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(`\n[ERROR] ${err.message}`);
    process.exitCode = 1;
  } finally {
    await browser?.close().catch(() => {});
    await vpn?.close().catch(() => {});
  }
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  runCliVpnCheck();
}
