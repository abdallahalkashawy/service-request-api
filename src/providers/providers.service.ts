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
   */
  async setAvailability(
    providerId: string,
    isAvailable: boolean,
  ): Promise<AvailabilityView> {
    if (!isAvailable) {
      const activeRequests = await this.prisma.serviceRequest.count({
        where: { providerId, status: RequestStatus.ACCEPTED },
      });

      if (activeRequests > 0) {
        throw new ForbiddenException(
          'Complete your active request before going unavailable',
        );
      }
    }

    const provider = await this.prisma.provider.upsert({
      where: { userId: providerId },
      update: { isAvailable },
      create: { userId: providerId, isAvailable },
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
