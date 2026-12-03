// Minimal levelled logger. Reads process.env directly so it can be imported
// from anywhere (including config modules) without circular imports.
const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

function currentLevel() {
  const configured = process.env.LOG_LEVEL;
  if (configured && configured in LEVELS) return configured;
  return process.env.NODE_ENV === 'test' ? 'warn' : 'info';
}

function write(level, args) {
  if (LEVELS[level] > LEVELS[currentLevel()]) return;
  const prefix = `[${new Date().toISOString()}] ${level.toUpperCase()}`;
  const sink = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  sink(prefix, ...args);
}

export const logger = {
  error: (...args) => write('error', args),
  warn: (...args) => write('warn', args),
  info: (...args) => write('info', args),
  debug: (...args) => write('debug', args),
};
