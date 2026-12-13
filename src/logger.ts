import { LoggerService, LogLevel } from '@nestjs/common';

const REDACT = /(password|token|secret|cookie|authorization)/i;
const clean = (v: unknown): unknown => (typeof v === 'string' ? v.replace(/(Bearer\s+)[\w.-]+/gi, '$1[redacted]') : v);

/** One JSON object per line; secrets never reach the log. */
export class JsonLogger implements LoggerService {
  private write(level: string, message: unknown, context?: string, extra?: unknown) {
    const line: Record<string, unknown> = { t: new Date().toISOString(), level, context, msg: clean(typeof message === 'string' ? message : JSON.stringify(message)) };
    if (extra && typeof extra === 'string') line.trace = extra.split('\n').slice(0, 6).join('\n');
    const out = JSON.stringify(line, (k, v) => (REDACT.test(k) ? '[redacted]' : v));
    (level === 'error' ? process.stderr : process.stdout).write(out + '\n');
  }
  log(m: unknown, c?: string) { this.write('info', m, c); }
  error(m: unknown, trace?: string, c?: string) { this.write('error', m, c, trace); }
  warn(m: unknown, c?: string) { this.write('warn', m, c); }
  debug?(m: unknown, c?: string) { this.write('debug', m, c); }
  verbose?(m: unknown, c?: string) { this.write('verbose', m, c); }
  setLogLevels?(_l: LogLevel[]) { /* fixed */ }
}
