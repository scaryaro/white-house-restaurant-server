import 'dotenv/config';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { allowedOrigins, isProd, secret } from './config';
import { JsonLogger } from './logger';
import { uploadRoot } from './storage/storage.service';
import * as path from 'path';

async function bootstrap() {
  // fail fast on weak secrets in production
  secret('JWT_ACCESS_SECRET'); secret('JWT_SOCKET_SECRET'); secret('FILE_SIGNING_SECRET');
  if (isProd() && allowedOrigins().length === 0) {
    throw new Error('ALLOWED_ORIGINS must be the exact public web origin in production, e.g. https://your-app.vercel.app');
  }

  const logger = new JsonLogger();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger });
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({
    // The API only serves JSON/media; page CSP is owned by the web app.
    contentSecurityPolicy: false,
    // HSTS is meaningful only behind HTTPS; the proxy may extend it to includeSubDomains.
    hsts: isProd() ? { maxAge: 15552000, includeSubDomains: false } : false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    next();
  });
  // Log requests that stall so a slow proxy, database or CPU shows up in production logs.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      if (ms >= 1000) logger.warn(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${ms.toFixed(0)}ms`, 'SlowRequest');
    });
    next();
  });
  app.use(cookieParser());
  app.enableCors({
    origin: (origin, cb) => cb(null, !origin || allowedOrigins().includes(origin)),
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-Requested-With', 'X-Chat-Token'],
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));

  if ((process.env.STORAGE_DRIVER || 'local') === 'local') {
    app.useStaticAssets(path.join(uploadRoot(), 'public'), { prefix: '/api/v1/media', maxAge: '30d', index: false });
  }
  if (!isProd() || process.env.SWAGGER === 'true') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('White House API').setVersion('1').addCookieAuth('wh_access').build());
    SwaggerModule.setup('api/docs', app, doc);
  }
  app.enableShutdownHooks();
  // No explicit host: binds dual-stack when available (Windows resolves localhost to ::1 first,
  // and an IPv4-only listener makes the proxy pay a ~2s connect timeout on every request).
  await app.listen(Number(process.env.PORT) || 4000);
}
bootstrap();
