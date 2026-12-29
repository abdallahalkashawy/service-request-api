import { ForbiddenException, Injectable } from '@nestjs/common';
import { RequestStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AvailabilityView {
  providerId: string;
  isAvailable: boolean;
  updatedAt: Date;
}

@Injectable()
export class ProvidersService {
  constructor(private readonly prisma: PrismaService) {}

  async getAvailability(providerId: string): Promise<AvailabilityView> {
    const provider = await this.prisma.provider.upsert({
      where: { userId: providerId },
      update: {},
      create: { userId: providerId },
    });

    return this.toView(provider);
  }

  /**
   * Flip the caller's own availability. Going unavailable while holding an
   * active request is refused: the customer is already waiting on it.
   *
   * The whole thing runs in one transaction that locks the provider's row
   * FOR UPDATE first, because the accept path reads this same row. Without
   * the lock the two were invisible to each other: an accept and a "go
   * unavailable" fired together both returned 200 and left an unavailable
   * provider holding an ACCEPTED request — write skew across two tables,
   * which neither the partial unique index nor the CHECK constraint can see.
   * Accept takes the provider row before service_requests too, so the lock
   * order matches and the two cannot deadlock.
   */
  async setAvailability(
    providerId: string,
    isAvailable: boolean,
  ): Promise<AvailabilityView> {
    const provider = await this.prisma.$transaction(async (tx) => {
      // Make sure there is a row to lock before locking it: FOR UPDATE on a
      // row that does not exist locks nothing at all.
      await tx.provider.upsert({
        where: { userId: providerId },
        update: {},
        create: { userId: providerId },
      });

      await tx.$queryRaw`
        SELECT 1 FROM providers WHERE user_id = ${providerId}::uuid FOR UPDATE`;

      if (!isAvailable) {
        const activeRequests = await tx.serviceRequest.count({
          where: { providerId, status: RequestStatus.ACCEPTED },
        });

        if (activeRequests > 0) {
          throw new ForbiddenException(
            'Complete your active request before going unavailable',
          );
        }
      }

      return tx.provider.update({
        where: { userId: providerId },
        data: { isAvailable },
      });
    });

    return this.toView(provider);
  }

  private toView(provider: {
    userId: string;
    isAvailable: boolean;
    updatedAt: Date;
  }): AvailabilityView {
    return {
      providerId: provider.userId,
      isAvailable: provider.isAvailable,
      updatedAt: provider.updatedAt,
    };
  }
}
