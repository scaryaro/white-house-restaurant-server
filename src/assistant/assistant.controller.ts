import {
  Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, AdminArea, CurrentUser } from '../common/auth';
import { Response } from 'express';
import { AssistantService } from './assistant.service';
import { CustomerMessageDto, StaffReplyDto } from './assistant.dto';

@ApiTags('assistant')
@Controller('assistant/conversations')
export class AssistantController {
  constructor(private assistant: AssistantService) {}

  @Post()
  create() { return this.assistant.createConversation(); }

  @Post(':id/messages') @HttpCode(200)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiHeader({ name: 'x-chat-token', required: true })
  async message(
    @Param('id') id: string,
    @Headers('x-chat-token') token: string | undefined,
    @Body() body: CustomerMessageDto,
    @Res() response: Response,
  ) {
    await this.assistant.assertAccess(id, token);
    response.status(200);
    response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    response.setHeader('Cache-Control', 'no-cache, no-transform');
    response.setHeader('Connection', 'keep-alive');
    response.setHeader('X-Accel-Buffering', 'no');
    response.flushHeaders();

    const abort = new AbortController();
    response.on('close', () => { if (!response.writableEnded) abort.abort(); });
    const send = (event: string, payload: unknown) => {
      if (!response.writableEnded && !response.destroyed) response.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };
    try {
      const result = await this.assistant.handleMessage(id, token, body.content, (text) => send('token', { text }), abort.signal);
      send('done', result);
    } catch {
      send('error', { message: 'This chat could not be completed. Please contact the store team.' });
    } finally {
      if (!response.writableEnded) response.end();
    }
  }

  @Get(':id') @ApiHeader({ name: 'x-chat-token', required: true })
  history(@Param('id') id: string, @Headers('x-chat-token') token: string | undefined) {
    return this.assistant.history(id, token);
  }
}

@ApiTags('admin/assistant')
@AdminArea()
@Controller('admin/assistant/conversations')
export class AdminAssistantController {
  constructor(private assistant: AssistantService) {}

  @Get() list(@Query('status') status?: string) {
    return this.assistant.adminList(status);
  }

  @Get(':id') detail(@Param('id') id: string) { return this.assistant.adminDetail(id); }

  @Post(':id/take-over') @HttpCode(200)
  takeOver(@Param('id') id: string, @CurrentUser() staff: AuthUser) { return this.assistant.takeOver(id, staff); }

  @Post(':id/reply') @HttpCode(200)
  reply(@Param('id') id: string, @Body() body: StaffReplyDto, @CurrentUser() staff: AuthUser) {
    return this.assistant.staffReply(id, body.content, staff);
  }

  @Post(':id/close') @HttpCode(200)
  close(@Param('id') id: string) { return this.assistant.close(id); }
}
