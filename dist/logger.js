"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JsonLogger = void 0;
const REDACT = /(password|token|secret|cookie|authorization)/i;
const clean = (v) => (typeof v === 'string' ? v.replace(/(Bearer\s+)[\w.-]+/gi, '$1[redacted]') : v);
class JsonLogger {
    write(level, message, context, extra) {
        const line = { t: new Date().toISOString(), level, context, msg: clean(typeof message === 'string' ? message : JSON.stringify(message)) };
        if (extra && typeof extra === 'string')
            line.trace = extra.split('\n').slice(0, 6).join('\n');
        const out = JSON.stringify(line, (k, v) => (REDACT.test(k) ? '[redacted]' : v));
        (level === 'error' ? process.stderr : process.stdout).write(out + '\n');
    }
    log(m, c) { this.write('info', m, c); }
    error(m, trace, c) { this.write('error', m, c, trace); }
    warn(m, c) { this.write('warn', m, c); }
    debug(m, c) { this.write('debug', m, c); }
    verbose(m, c) { this.write('verbose', m, c); }
    setLogLevels(_l) { }
}
exports.JsonLogger = JsonLogger;
//# sourceMappingURL=logger.js.map