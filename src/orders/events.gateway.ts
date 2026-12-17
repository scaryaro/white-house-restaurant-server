import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { allowedOrigins, secret } from '../config';
import { normalizeCode, normalizePhone } from '../common/util';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
@WebSocketGateway({
  cors: { origin: (origin: string | undefined, cb: (e: Error | null, ok?: boolean) => void) =>
    cb(null, !origin || allowedOrigins().includes(origin)), credentials: true },
})
export class EventsGateway implements OnGatewayConnection {
  @WebSocketServer() server: Server;
  constructor(private jwt: JwtService, private prisma: PrismaService) {}

  async handleConnection(client: Socket) {
    const token = client.handshake.auth?.token as string | undefined;
    if (!token) return; // anonymous sockets may only use `track`
    try {
      const p = await this.jwt.verifyAsync(token, { secret: secret('JWT_SOCKET_SECRET') });
      if (p.typ !== 'socket') throw new Error('bad token');
      await client.join('admins');
      client.emit('admin:ready');
    } catch {
      client.disconnect(true);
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

  emitAdmin(event: string, payload: unknown) { this.server?.to('admins').emit(event, payload); }
  emitOrder(code: string, payload: unknown) { this.server?.to(`order:${code}`).emit('order:update', payload); }
}
