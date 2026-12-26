import { Role } from '@prisma/client';

/** What a verified access token proves about the caller. */
export interface AuthenticatedUser {
  id: string;
  email: string;
  role: Role;
}

/** Claims carried in the JWT payload. */
export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
}
