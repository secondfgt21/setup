/**
 * Device Profile & Anti-Detect Adapter (Termux Android getprop & Desktop)
 *
 * Membaca properti asli perangkat Android melalui `getprop` (model, brand,
 * versi Android, build ID, hardware/SoC, resolusi, CPU, RAM) serta versi
 * binary Chromium terpasang, lalu menyinkronkan:
 * - User-Agent, Client Hints (Sec-CH-UA & navigator.userAgentData)
 * - Viewport & touch screen (mobile Android asli)
 * - Anti-HeadlessChrome, Navigator.prototype.webdriver, WebGL GPU mask, screen
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

function readAllAndroidProps() {
  const props = {};
  try {
    const out = execFileSync('getprop', [], {
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/^\[([^\]]+)\]:\s*\[(.*)\]$/);
      if (m) {
        props[m[1]] = m[2];
      }
    }
  } catch {
    // Bukan Android atau getprop tidak tersedia
  }
  return props;
}

function readSingleProp(key) {
  try {
    const val = execFileSync('getprop', [key], {
      encoding: 'utf8',
      timeout: 1200,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return val || '';
  } catch {
    return '';
  }
}

function readWmSize() {
  try {
    const out = execFileSync('wm', ['size'], {
      encoding: 'utf8',
      timeout: 1500,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const m = out.match(/Override size:\s*(\d+)x(\d+)/i) || out.match(/Physical size:\s*(\d+)x(\d+)/i);
    if (m) {
      return { width: Number(m[1]), height: Number(m[2]) };
    }
  } catch {
    // wm sering dibatasi permission di Termux tanpa ADB
  }
  return null;
}

function detectChromeVersion(executablePath) {
  if (process.env.CHROME_VERSION) {
    const raw = String(process.env.CHROME_VERSION).trim();
    const major = raw.split('.')[0] || '133';
    return { full: raw, major };
  }
  if (executablePath) {
    try {
      const out = execFileSync(executablePath, ['--version'], {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      const m = out.match(/(\d+)\.(\d+\.\d+\.\d+)/);
      if (m) {
        return {
          full: `${m[1]}.${m[2]}`,
          major: m[1],
        };
      }
    } catch {
      // Ignore
    }
  }
  return { full: '133.0.0.0', major: '133' };
}

function inferMobileGpu(hardwareHint, memGb) {
  const hw = String(hardwareHint || '').toLowerCase();
  if (/mt\d+|mediatek|helio|dimensity/.test(hw)) {
    return {
      vendor: 'ARM',
      renderer: memGb >= 8 ? 'Mali-G610 MC6' : 'Mali-G57 MC2',
    };
  }
  if (/exynos|s5e|universal/.test(hw)) {
    return {
      vendor: 'ARM',
      renderer: 'Mali-G78 MP14',
    };
  }
  if (/tensor|gs\d+/.test(hw)) {
    return {
      vendor: 'ARM',
      renderer: 'Mali-G710',
    };
  }
  // Default Qualcomm Adreno (paling umum di Xiaomi/Redmi/Samsung/Oppo/Vivo)
  return {
    vendor: 'Qualcomm',
    renderer: memGb >= 8 ? 'Adreno (TM) 730' : 'Adreno (TM) 619',
  };
}

function loadDeviceConfigOverrides() {
  const cfgPath = path.resolve(process.cwd(), 'device.config.json');
  if (!fs.existsSync(cfgPath)) return {};
  try {
    return JSON.parse(fs.readFileSync(cfgPath, 'utf8')) || {};
  } catch {
    return {};
  }
}

export function resolveDeviceProfile(executablePath, options = {}) {
  const {
    layout = 'mobile', // 'mobile' | 'desktop'
    locale = 'id-ID',
    log = null,
  } = options;

  const fileCfg = loadDeviceConfigOverrides();
  const props = readAllAndroidProps();

  const pickProp = (...keys) => {
    for (const k of keys) {
      if (props[k]) return props[k];
    }
    for (const k of keys) {
      const v = readSingleProp(k);
      if (v) return v;
    }
    return '';
  };

  const isTermuxOrAndroid =
    Boolean(process.env.TERMUX_VERSION) ||
    fs.existsSync('/system/build.prop') ||
    Object.keys(props).length > 0;

  const chromeVer = detectChromeVersion(executablePath);

  const model =
    process.env.DEVICE_MODEL ||
    fileCfg.model ||
    pickProp(
      'ro.product.model',
      'ro.product.vendor.model',
      'ro.product.odm.model',
      'ro.product.system.model',
      'ro.product.marketname'
    ) ||
    (isTermuxOrAndroid ? '2201117TY' : os.hostname());

  const brand =
    process.env.DEVICE_BRAND ||
    fileCfg.brand ||
    pickProp(
      'ro.product.brand',
      'ro.product.vendor.brand',
      'ro.product.manufacturer',
      'ro.product.vendor.manufacturer'
    ) ||
    (isTermuxOrAndroid ? 'Android' : 'Linux');

  const manufacturer =
    fileCfg.manufacturer ||
    pickProp('ro.product.manufacturer', 'ro.product.vendor.manufacturer') ||
    brand;

  const deviceCode =
    fileCfg.device ||
    pickProp('ro.product.device', 'ro.product.vendor.device', 'ro.build.product') ||
    model;

  const androidVersion =
    process.env.ANDROID_VERSION ||
    fileCfg.androidVersion ||
    pickProp('ro.build.version.release', 'ro.build.version.release_or_codename') ||
    '14';

  const buildId =
    fileCfg.buildId ||
    pickProp('ro.build.id', 'ro.system.build.id') ||
    'UKQ1.231003.002';

  const hardwareHint =
    pickProp('ro.soc.model', 'ro.board.platform', 'ro.hardware', 'ro.product.board') || '';

  const abi = pickProp('ro.product.cpu.abi') || (process.arch === 'arm64' ? 'arm64-v8a' : process.arch);

  const densityRaw = Number(pickProp('ro.sf.lcd_density') || 440);
  const deviceScaleFactor = Number(
    Math.min(3.5, Math.max(2, (Number.isFinite(densityRaw) && densityRaw > 0 ? densityRaw : 440) / 160)).toFixed(2)
  );

  const useMobileProfile = layout === 'mobile';

  let viewport = useMobileProfile ? { width: 393, height: 851 } : { width: 1280, height: 900 };
  if (useMobileProfile) {
    const wmSize = readWmSize();
    if (wmSize && wmSize.width > 0 && wmSize.height > 0) {
      const cssW = Math.round(wmSize.width / deviceScaleFactor);
      const cssH = Math.round(wmSize.height / deviceScaleFactor);
      if (cssW >= 340 && cssW <= 540 && cssH >= 640 && cssH <= 1100) {
        viewport = { width: cssW, height: cssH };
      }
    }
  }
  if (Number(fileCfg.viewportWidth) > 0 && Number(fileCfg.viewportHeight) > 0) {
    viewport = {
      width: Number(fileCfg.viewportWidth),
      height: Number(fileCfg.viewportHeight),
    };
  }

  const cpuCount = Math.max(2, Math.min(16, os.cpus()?.length || 8));
  const rawRamGb = Math.round(os.totalmem() / (1024 ** 3));
  const deviceMemory = rawRamGb >= 8 ? 8 : rawRamGb >= 4 ? 4 : 2;

  const deviceTimezone =
    process.env.DEVICE_TIMEZONE ||
    fileCfg.timezoneId ||
    pickProp('persist.sys.timezone') ||
    '';

  const finalLocale = process.env.DEVICE_LOCALE || fileCfg.locale || locale || 'id-ID';
  const baseLang = finalLocale.split(/[-_]/)[0] || 'id';
  const languages = Array.from(new Set([finalLocale, baseLang, 'en-US', 'en']));

  const gpu = inferMobileGpu(hardwareHint, deviceMemory);

  const userAgent = useMobileProfile
    ? `Mozilla/5.0 (Linux; Android ${androidVersion}; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer.major}.0.0.0 Mobile Safari/537.36`
    : `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer.major}.0.0.0 Safari/537.36`;

  const chPlatform = useMobileProfile ? 'Android' : 'Linux';
  const chBrands = [
    { brand: 'Not(A:Brand', version: '99' },
    { brand: 'Google Chrome', version: chromeVer.major },
    { brand: 'Chromium', version: chromeVer.major },
  ];
  const fullVersionList = [
    { brand: 'Not(A:Brand', version: '99.0.0.0' },
    { brand: 'Google Chrome', version: chromeVer.full },
    { brand: 'Chromium', version: chromeVer.full },
  ];

  const secChUaHeader = `"Not(A:Brand";v="99", "Google Chrome";v="${chromeVer.major}", "Chromium";v="${chromeVer.major}"`;
  const extraHTTPHeaders = {
    'Accept-Language': `${finalLocale},${baseLang};q=0.9,en-US;q=0.8,en;q=0.7`,
    'Sec-CH-UA': secChUaHeader,
    'Sec-CH-UA-Mobile': useMobileProfile ? '?1' : '?0',
    'Sec-CH-UA-Platform': `"${chPlatform}"`,
  };

  if (log && typeof log.info === 'function') {
    const summary = useMobileProfile
      ? `${brand} ${model} (Android ${androidVersion}) • Chrome ${chromeVer.major} • ${viewport.width}x${viewport.height}`
      : `Desktop Linux • Chrome ${chromeVer.major} • 1280x900`;
    log.info(`Profil Perangkat: ${summary}`);
  }

  const getContextOptions = (overrides = {}) => {
    const baseOpts = {
      locale: finalLocale,
      userAgent,
      extraHTTPHeaders: {
        ...extraHTTPHeaders,
        ...(overrides.extraHTTPHeaders || {}),
      },
      ...(useMobileProfile
        ? {
            viewport,
            deviceScaleFactor,
            isMobile: true,
            hasTouch: true,
          }
        : {
            viewport: { width: 1280, height: 900 },
          }),
      ...(deviceTimezone ? { timezoneId: deviceTimezone } : {}),
      ...overrides,
    };
    return baseOpts;
  };

  const applyStealth = async (context) => {
    const stealthPayload = {
      isMobile: useMobileProfile,
      platform: useMobileProfile
        ? abi.includes('arm64') || process.arch === 'arm64'
          ? 'Linux aarch64'
          : 'Linux armv8l'
        : 'Linux x86_64',
      languages,
      hardwareConcurrency: cpuCount,
      deviceMemory,
      maxTouchPoints: useMobileProfile ? 5 : 0,
      viewport: useMobileProfile ? viewport : { width: 1280, height: 900 },
      chBrands,
      fullVersionList,
      chPlatform,
      platformVersion: useMobileProfile ? `${androidVersion}.0.0` : '6.1.0',
      model: useMobileProfile ? model : '',
      architecture: abi.includes('arm') || process.arch === 'arm64' ? 'arm' : 'x86',
      bitness: abi.includes('64') || process.arch.includes('64') ? '64' : '32',
      uaFullVersion: chromeVer.full,
      webglVendor: gpu.vendor,
      webglRenderer: gpu.renderer,
    };

    await context.addInitScript((cfg) => {
      // 1. Hilangkan jejak webdriver dari Navigator.prototype
      try {
        Object.defineProperty(Navigator.prototype, 'webdriver', {
          get: () => false,
          configurable: true,
        });
      } catch {
        // Ignore
      }

      // 2. Sinkronkan platform, bahasa, CPU, RAM, sentuhan
      const defineNavProp = (prop, value) => {
        try {
          Object.defineProperty(Navigator.prototype, prop, {
            get: () => value,
            configurable: true,
          });
        } catch {
          // Ignore
        }
      };

      defineNavProp('platform', cfg.platform);
      defineNavProp('languages', cfg.languages);
      defineNavProp('language', cfg.languages[0] || 'id-ID');
      defineNavProp('hardwareConcurrency', cfg.hardwareConcurrency);
      defineNavProp('deviceMemory', cfg.deviceMemory);
      defineNavProp('maxTouchPoints', cfg.maxTouchPoints);

      // 3. Sinkronkan navigator.userAgentData agar bebas dari "HeadlessChrome"
      const uaDataObj = {
        brands: cfg.chBrands,
        mobile: cfg.isMobile,
        platform: cfg.chPlatform,
        toJSON() {
          return {
            brands: this.brands,
            mobile: this.mobile,
            platform: this.platform,
          };
        },
        async getHighEntropyValues(hints) {
          const all = {
            brands: cfg.chBrands,
            mobile: cfg.isMobile,
            platform: cfg.chPlatform,
            platformVersion: cfg.platformVersion,
            architecture: cfg.architecture,
            bitness: cfg.bitness,
            model: cfg.model,
            uaFullVersion: cfg.uaFullVersion,
            fullVersionList: cfg.fullVersionList,
            wow64: false,
          };
          if (!Array.isArray(hints)) return all;
          const res = {
            brands: cfg.chBrands,
            mobile: cfg.isMobile,
            platform: cfg.chPlatform,
          };
          for (const h of hints) {
            if (h in all) res[h] = all[h];
          }
          return res;
        },
      };
      defineNavProp('userAgentData', uaDataObj);

      // 4. Pastikan window.chrome lengkap (tidak kosong seperti headless murni)
      if (!window.chrome) {
        Object.defineProperty(window, 'chrome', {
          value: {},
          configurable: true,
        });
      }
      if (!window.chrome.runtime) {
        window.chrome.runtime = {};
      }
      if (!window.chrome.csi) {
        window.chrome.csi = () => ({ startE: Date.now(), onloadT: Date.now(), pageT: 120, tran: 15 });
      }
      if (!window.chrome.loadTimes) {
        window.chrome.loadTimes = () => ({
          requestTime: Date.now() / 1000,
          startLoadTime: Date.now() / 1000,
          commitLoadTime: Date.now() / 1000,
          finishDocumentLoadTime: Date.now() / 1000,
          finishLoadTime: Date.now() / 1000,
          firstPaintTime: Date.now() / 1000,
          firstPaintAfterLoadTime: 0,
          navigationType: 'Other',
          wasFetchedViaSpdy: true,
          wasNpnNegotiated: true,
          npnNegotiatedProtocol: 'h2',
          wasAlternateProtocolAvailable: false,
          connectionInfo: 'h2',
        });
      }

      // 5. Samakan dimensi screen & outerWidth/outerHeight dengan perangkat
      if (cfg.isMobile) {
        const defineScreen = (prop, val) => {
          try {
            Object.defineProperty(Screen.prototype, prop, {
              get: () => val,
              configurable: true,
            });
          } catch {
            // Ignore
          }
        };
        defineScreen('width', cfg.viewport.width);
        defineScreen('height', cfg.viewport.height);
        defineScreen('availWidth', cfg.viewport.width);
        defineScreen('availHeight', cfg.viewport.height);
        try {
          if (!window.outerWidth) {
            Object.defineProperty(window, 'outerWidth', { get: () => cfg.viewport.width, configurable: true });
          }
          if (!window.outerHeight) {
            Object.defineProperty(window, 'outerHeight', { get: () => cfg.viewport.height, configurable: true });
          }
        } catch {
          // Ignore
        }
      }

      // 6. Masking WebGL jika terdeteksi SwiftShader / software renderer
      const patchWebGlProto = (Proto) => {
        if (!Proto || !Proto.prototype || !Proto.prototype.getParameter) return;
        const origGetParam = Proto.prototype.getParameter;
        Proto.prototype.getParameter = function (param) {
          const val = origGetParam.call(this, param);
          if ((param === 37445 || param === 37446) && typeof val === 'string') {
            if (/swiftshader|llvmpipe|subzero|software/i.test(val)) {
              return param === 37445 ? cfg.webglVendor : cfg.webglRenderer;
            }
          }
          return val;
        };
      };
      if (typeof WebGLRenderingContext !== 'undefined') patchWebGlProto(WebGLRenderingContext);
      if (typeof WebGL2RenderingContext !== 'undefined') patchWebGlProto(WebGL2RenderingContext);

      // 7. Patch permissions.query agar status notifications konsisten
      if (navigator.permissions && navigator.permissions.query) {
        const origQuery = navigator.permissions.query.bind(navigator.permissions);
        navigator.permissions.query = (parameters) => {
          if (parameters && parameters.name === 'notifications') {
            return Promise.resolve({
              state: typeof Notification !== 'undefined' ? Notification.permission : 'prompt',
              onchange: null,
            });
          }
          return origQuery(parameters);
        };
      }
    }, stealthPayload);
  };

  return {
    isAndroid: isTermuxOrAndroid,
    isMobile: useMobileProfile,
    brand,
    manufacturer,
    model,
    deviceCode,
    androidVersion,
    buildId,
    hardwareHint,
    abi,
    chromeMajor: chromeVer.major,
    chromeFull: chromeVer.full,
    userAgent,
    locale: finalLocale,
    timezoneId: deviceTimezone,
    viewport,
    deviceScaleFactor,
    extraHTTPHeaders,
    getContextOptions,
    applyStealth,
  };
}
