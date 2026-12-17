import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { randomUUID } from 'crypto';
import { allowedOrigins, secret } from '../config';
import { normalizeCode, normalizePhone, sha256 } from '../common/util';
import { PrismaService } from '../prisma/prisma.service';

type VoiceCall = {
  id: string; conversationId: string; customerSocketId: string; adminSocketId?: string;
  status: 'RINGING' | 'ACTIVE'; timer?: ReturnType<typeof setTimeout>;
};

@Injectable()
@WebSocketGateway({
  cors: { origin: (origin: string | undefined, cb: (e: Error | null, ok?: boolean) => void) =>
    cb(null, !origin || allowedOrigins().includes(origin)), credentials: true },
})
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: Server;
  private readonly voiceCalls = new Map<string, VoiceCall>();
  private readonly activeVoiceCallByConversation = new Map<string, string>();
  private readonly voiceCallCooldowns = new Map<string, number>();
  constructor(private jwt: JwtService, private prisma: PrismaService) {}

  async handleConnection(client: Socket) {
    const token = client.handshake.auth?.token as string | undefined;
    if (token) {
      try {
        const p = await this.jwt.verifyAsync(token, { secret: secret('JWT_SOCKET_SECRET') });
        if (p.typ !== 'socket' || typeof p.sub !== 'string') throw new Error('bad token');
        client.data.voiceRole = 'admin';
        client.data.adminUserId = p.sub;
        await client.join('admins');
        client.emit('admin:ready');
        return;
      } catch {
        client.disconnect(true);
        return;
      }
    }

    const callAuth = client.handshake.auth?.call as { conversationId?: string; token?: string } | undefined;
    if (callAuth?.conversationId && callAuth.token) {
      let conversation: { id: string } | null = null;
      try {
        conversation = await this.prisma.conversation.findFirst({
          where: { id: callAuth.conversationId, tokenHash: sha256(callAuth.token) }, select: { id: true },
        });
      } catch { client.disconnect(true); return; }
      if (!conversation) { client.disconnect(true); return; }
      client.data.voiceRole = 'customer';
      client.data.conversationId = conversation.id;
      await client.join(`voice-customer:${conversation.id}`);
      client.emit('assistant:call:ready');
    }
  }

  @SubscribeMessage('track')
  async onTrack(@MessageBody() body: { code?: string; phone?: string }, @ConnectedSocket() client: Socket) {
    const d = client.data as { tries?: number; windowStart?: number };
    const now = Date.now();
    if (!d.windowStart || now - d.windowStart > 60_000) { d.windowStart = now; d.tries = 0; }
    if ((d.tries = (d.tries || 0) + 1) > 10) return { ok: false };
    const code = normalizeCode(body?.code || '');
    const phone = normalizePhone(body?.phone || '');
    if (!code || !phone) return { ok: false };
    const order = await this.prisma.order.findFirst({ where: { code, phone }, select: { code: true } });
    if (!order) return { ok: false };
    client.join(`order:${order.code}`);
    return { ok: true };
  }

  @SubscribeMessage('assistant:call:start')
  async startVoiceCall(@ConnectedSocket() client: Socket) {
    if (client.data.voiceRole !== 'customer' || !client.data.conversationId) return { ok: false, message: 'Call session is not authorized.' };
    const conversationId = client.data.conversationId as string;
    const now = Date.now();
    const previousCallAt = this.voiceCallCooldowns.get(conversationId);
    if (previousCallAt && now - previousCallAt < 20_000) return { ok: false, message: 'Please wait a moment before trying again.' };
    if (this.activeVoiceCallByConversation.has(conversationId)) return { ok: false, message: 'A call is already active for this chat.' };
    this.voiceCallCooldowns.set(conversationId, now);
    const cooldown = setTimeout(() => { if (this.voiceCallCooldowns.get(conversationId) === now) this.voiceCallCooldowns.delete(conversationId); }, 20_000);
    cooldown.unref?.();
    const id = randomUUID();
    const call: VoiceCall = { id, conversationId, customerSocketId: client.id, status: 'RINGING' };
    call.timer = setTimeout(() => this.finishVoiceCall(id, 'missed'), 45_000);
    call.timer.unref?.();
    this.voiceCalls.set(id, call);
    this.activeVoiceCallByConversation.set(conversationId, id);
    await client.join(`voice-call:${id}`);
    this.server?.to('admins').emit('assistant:call:incoming', { callId: id, conversationId, createdAt: new Date().toISOString() });
    return { ok: true, callId: id };
  }

  @SubscribeMessage('assistant:call:accept')
  async acceptVoiceCall(@MessageBody() body: { callId?: string }, @ConnectedSocket() client: Socket) {
    if (client.data.voiceRole !== 'admin' || !body?.callId) return { ok: false, message: 'Staff sign-in is required.' };
    const call = this.voiceCalls.get(body.callId);
    if (!call || call.status !== 'RINGING') return { ok: false, message: 'This call is no longer available.' };
    call.status = 'ACTIVE';
    call.adminSocketId = client.id;
    if (call.timer) clearTimeout(call.timer);
    await client.join(`voice-call:${call.id}`);
    this.server?.to(call.customerSocketId).emit('assistant:call:accepted', { callId: call.id });
    this.server?.to('admins').emit('assistant:call:taken', { callId: call.id, bySocketId: client.id });
    return { ok: true };
  }

  @SubscribeMessage('assistant:call:decline')
  declineVoiceCall(@MessageBody() body: { callId?: string }, @ConnectedSocket() client: Socket) {
    if (client.data.voiceRole !== 'admin' || !body?.callId) return { ok: false };
    const call = this.voiceCalls.get(body.callId);
    if (!call || call.status !== 'RINGING') return { ok: false };
    this.server?.to(call.customerSocketId).emit('assistant:call:declined', { callId: call.id });
    this.finishVoiceCall(call.id, 'declined');
    return { ok: true };
  }

  @SubscribeMessage('assistant:call:offer')
  relayVoiceOffer(@MessageBody() body: { callId?: string; description?: unknown }, @ConnectedSocket() client: Socket) {
    return this.relayVoiceSignal('assistant:call:offer', body, client, 'description');
  }

  @SubscribeMessage('assistant:call:answer')
  relayVoiceAnswer(@MessageBody() body: { callId?: string; description?: unknown }, @ConnectedSocket() client: Socket) {
    return this.relayVoiceSignal('assistant:call:answer', body, client, 'description');
  }

  @SubscribeMessage('assistant:call:ice')
  relayVoiceIce(@MessageBody() body: { callId?: string; candidate?: unknown }, @ConnectedSocket() client: Socket) {
    return this.relayVoiceSignal('assistant:call:ice', body, client, 'candidate');
  }

  @SubscribeMessage('assistant:call:end')
  endVoiceCallFromClient(@MessageBody() body: { callId?: string }, @ConnectedSocket() client: Socket) {
    if (!body?.callId) return { ok: false };
    const call = this.voiceCalls.get(body.callId);
    if (!call || (call.customerSocketId !== client.id && call.adminSocketId !== client.id)) return { ok: false };
    this.finishVoiceCall(call.id, 'ended', client.id);
    return { ok: true };
  }

  handleDisconnect(client: Socket) {
    for (const call of this.voiceCalls.values()) {
      if (call.customerSocketId === client.id || call.adminSocketId === client.id) this.finishVoiceCall(call.id, 'disconnected', client.id);
    }
  }

  private relayVoiceSignal(event: string, body: { callId?: string; description?: unknown; candidate?: unknown }, client: Socket, field: 'description' | 'candidate') {
    if (!body?.callId || !body[field]) return { ok: false };
    const call = this.voiceCalls.get(body.callId);
    const customer = client.data.voiceRole === 'customer' && call?.customerSocketId === client.id;
    const staff = client.data.voiceRole === 'admin' && call?.adminSocketId === client.id;
    if (!call || call.status !== 'ACTIVE' || (!customer && !staff)) return { ok: false };
    const signal = body[field] as Record<string, unknown>;
    if (typeof signal !== 'object' || signal === null) return { ok: false };
    if (field === 'description' && (!['offer', 'answer'].includes(String(signal.type)) || typeof signal.sdp !== 'string')) return { ok: false };
    if (field === 'candidate' && typeof signal.candidate !== 'string') return { ok: false };
    const serialized = JSON.stringify(body[field]);
    if (serialized.length > 100_000) return { ok: false };
    client.to(`voice-call:${call.id}`).emit(event, { callId: call.id, [field]: body[field] });
    return { ok: true };
  }

  private finishVoiceCall(callId: string, reason: string, endingSocketId?: string) {
    const call = this.voiceCalls.get(callId);
    if (!call) return;
    if (call.timer) clearTimeout(call.timer);
    this.server?.to(`voice-call:${call.id}`).emit('assistant:call:ended', { callId: call.id, reason, endingSocketId });
    this.server?.to('admins').emit('assistant:call:ended', { callId: call.id, reason, endingSocketId });
    this.server?.in(`voice-call:${call.id}`).socketsLeave(`voice-call:${call.id}`);
    this.activeVoiceCallByConversation.delete(call.conversationId);
    this.voiceCalls.delete(call.id);
  }

  emitAdmin(event: string, payload: unknown) { this.server?.to('admins').emit(event, payload); }
  emitOrder(code: string, payload: unknown) { this.server?.to(`order:${code}`).emit('order:update', payload); }
}
