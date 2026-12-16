"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
require("reflect-metadata");
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const swagger_1 = require("@nestjs/swagger");
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const helmet_1 = __importDefault(require("helmet"));
const app_module_1 = require("./app.module");
const config_1 = require("./config");
const logger_1 = require("./logger");
const storage_service_1 = require("./storage/storage.service");
const path = __importStar(require("path"));
async function bootstrap() {
    (0, config_1.secret)('JWT_ACCESS_SECRET');
    (0, config_1.secret)('JWT_SOCKET_SECRET');
    (0, config_1.secret)('FILE_SIGNING_SECRET');
    if ((0, config_1.isProd)() && (0, config_1.allowedOrigins)().length === 0) {
        throw new Error('ALLOWED_ORIGINS must be the exact public web origin in production, e.g. https://your-app.vercel.app');
    }
    const logger = new logger_1.JsonLogger();
    const app = await core_1.NestFactory.create(app_module_1.AppModule, { logger });
    app.disable('x-powered-by');
    app.set('trust proxy', 1);
    app.use((0, helmet_1.default)({
        contentSecurityPolicy: false,
        hsts: (0, config_1.isProd)() ? { maxAge: 15552000, includeSubDomains: false } : false,
        crossOriginResourcePolicy: { policy: 'cross-origin' },
    }));
    app.use((_req, res, next) => {
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
        next();
    });
    app.use((req, res, next) => {
        const started = process.hrtime.bigint();
        res.on('finish', () => {
            const ms = Number(process.hrtime.bigint() - started) / 1e6;
            if (ms >= 1000)
                logger.warn(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(0)}ms`, 'SlowRequest');
        });
        next();
    });
    app.use((0, cookie_parser_1.default)());
    app.enableCors({
        origin: (origin, cb) => cb(null, !origin || (0, config_1.allowedOrigins)().includes(origin)),
        credentials: true,
        allowedHeaders: ['Content-Type', 'X-Requested-With', 'X-Chat-Token'],
    });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new common_1.ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    if ((process.env.STORAGE_DRIVER || 'local') === 'local') {
        app.useStaticAssets(path.join((0, storage_service_1.uploadRoot)(), 'public'), { prefix: '/api/v1/media', maxAge: '30d', index: false });
    }
    if (!(0, config_1.isProd)() || process.env.SWAGGER === 'true') {
        const doc = swagger_1.SwaggerModule.createDocument(app, new swagger_1.DocumentBuilder().setTitle('White House API').setVersion('1').addCookieAuth('wh_access').build());
        swagger_1.SwaggerModule.setup('api/docs', app, doc);
    }
    app.enableShutdownHooks();
    await app.listen(Number(process.env.PORT) || 4000);
}
bootstrap();
//# sourceMappingURL=main.js.map