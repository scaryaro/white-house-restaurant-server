import { Controller, ForbiddenException, Get, NotFoundException, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Response } from 'express';
import { StorageService, EXT_MIME, assertSafeKey, verifySignedKey } from '../storage/storage.service';

/** Serves private proof files (local driver only) through short-lived signed links. */
@ApiExcludeController()
@SkipThrottle()
@Controller('files')
export class FilesController {
  constructor(private storage: StorageService) {}

  @Get('view')
  async view(@Query('key') key: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res() res: Response) {
    if (!this.storage.isLocal) throw new NotFoundException();
    assertSafeKey(key || '');
    if (!verifySignedKey(key, Number(exp), sig)) throw new ForbiddenException('Link expired');
    const ext = key.split('.').pop() || '';
    try {
      const buf = await this.storage.readPrivateLocal(key);
      res.setHeader('Content-Type', EXT_MIME[ext] || 'application/octet-stream');
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.setHeader('Content-Disposition', 'inline');
      res.send(buf);
    } catch {
      throw new NotFoundException();
    }
  }
}
