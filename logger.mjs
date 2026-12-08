const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  brightRed: '\x1b[91m',
  brightGreen: '\x1b[92m',
  brightYellow: '\x1b[93m',
  brightCyan: '\x1b[96m',
};

function getTimestamp() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

/**
 * Buat instance logger seragam untuk setiap bot.
 * Format: [HH:mm:ss] [BOT_NAME | target] <simbol> <pesan>
 */
export function createLogger(botName, defaultTarget = 'SYSTEM') {
  let currentTarget = defaultTarget;

  const formatPrefix = (target = currentTarget) => {
    const ts = `${C.dim}[${getTimestamp()}]${C.reset}`;
    const id = `${C.bold}${C.cyan}[${botName} | ${target}]${C.reset}`;
    return `${ts} ${id}`;
  };

  return {
    setTarget(target) {
      currentTarget = target || defaultTarget;
    },
    start(message, target) {
      console.log(`${formatPrefix(target)} ${C.brightCyan}▶${C.reset} ${message}`);
    },
    step(message, target) {
      console.log(`${formatPrefix(target)} ${C.blue}⏳${C.reset} ${message}`);
    },
    ok(message, target) {
      console.log(`${formatPrefix(target)} ${C.brightGreen}✔${C.reset} ${C.green}${message}${C.reset}`);
    },
    fail(message, target) {
      console.error(`${formatPrefix(target)} ${C.brightRed}✖${C.reset} ${C.red}${message}${C.reset}`);
    },
    warn(message, target) {
      console.log(`${formatPrefix(target)} ${C.brightYellow}⚠${C.reset} ${C.yellow}${message}${C.reset}`);
    },
    info(message, target) {
      console.log(`${formatPrefix(target)} ${C.dim}ℹ ${message}${C.reset}`);
    },
  };
}
