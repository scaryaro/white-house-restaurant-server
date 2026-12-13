import { CanActivate, DynamicModule, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';

/**
 * Test stub for @nestjs/throttler.
 *
 * Throttler 6.x still ships CommonJS that `require()`s the ESM-only Nest 12 packages, which Jest's
 * ESM runtime cannot link. The boot test exercises routing/guards/pipes, not rate limiting, so this
 * stub keeps the same decorator/module surface without pulling the incompatible runtime in.
 */
const mark = (): MethodDecorator & ClassDecorator => SetMetadata('throttler:stub', true);

export const Throttle = mark;
export const SkipThrottle = mark;

@Injectable()
export class ThrottlerGuard implements CanActivate {
  canActivate(_context: ExecutionContext): boolean {
    return true;
  }
}

export class ThrottlerModule {
  static forRoot(..._options: unknown[]): DynamicModule {
    return { module: ThrottlerModule, providers: [{ provide: 'THROTTLER_STUB', useValue: true }] };
  }
}
