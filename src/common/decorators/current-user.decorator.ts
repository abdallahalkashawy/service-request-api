import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { AuthenticatedUser } from '../types/authenticated-user';

/**
 * Injects the caller that JwtAuthGuard attached to the request.
 * Only usable on routes behind the guard.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedUser }>();

    if (!request.user) {
      throw new Error(
        'CurrentUser used on a route that is not protected by JwtAuthGuard',
      );
    }

    return request.user;
  },
);
