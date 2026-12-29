import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RequestStatus, Role, ServiceRequest } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import { CreateServiceRequestDto } from './dto/create-service-request.dto';
import { ListRequestsDto } from './dto/list-requests.dto';
import {
  ServiceRequestView,
  toServiceRequestView,
} from './service-request.view';

@Injectable()
export class RequestsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    customerId: string,
    dto: CreateServiceRequestDto,
  ): Promise<ServiceRequestView> {
    const request = await this.prisma.serviceRequest.create({
      data: {
        customerId,
        status: RequestStatus.PENDING,
        pickupLat: new Prisma.Decimal(dto.pickup.lat),
        pickupLng: new Prisma.Decimal(dto.pickup.lng),
        destinationLat: new Prisma.Decimal(dto.destination.lat),
        destinationLng: new Prisma.Decimal(dto.destination.lng),
      },
    });

    return toServiceRequestView(request);
  }

  /**
   * What a caller is allowed to see:
   *   customer            -> only their own requests
   *   available provider  -> their own, plus the open (PENDING) queue
   *   unavailable provider-> only their own
   * A caller can never read a request belonging to an unrelated user.
   *
   * The queue carries customers' pickup and destination coordinates, so a
   * provider who is not open for work has no business reading it. This is a
   * read, so a slightly stale availability flag only changes what one listing
   * shows; accept() is where availability is actually enforced, under a lock.
   */
  async listFor(
    user: AuthenticatedUser,
    query: ListRequestsDto,
  ): Promise<ServiceRequestView[]> {
    const visibility: Prisma.ServiceRequestWhereInput =
      user.role === Role.CUSTOMER
        ? { customerId: user.id }
        : await this.providerVisibility(user.id);

    const requests = await this.prisma.serviceRequest.findMany({
      where: query.status
        ? { AND: [visibility, { status: query.status }] }
        : visibility,
      orderBy: { createdAt: 'desc' },
      take: query.limit,
      skip: query.offset,
    });

    return requests.map(toServiceRequestView);
  }

  /**
   * Claim a pending request for a provider.
   *
   * The checks below produce helpful messages, but they are NOT what makes
   * this safe — on their own they are reads that could be stale by the time
   * the write lands. Correctness rests on three things in PostgreSQL:
   *
   *   1. The provider's own row is locked FOR UPDATE before anything else.
   *      PATCH /providers/me/availability takes the same lock, so "accept" and
   *      "go unavailable" can no longer interleave — without it both committed
   *      happily and left an unavailable provider holding an active request.
   *      It also serialises one provider accepting two requests at once.
   *   2. The UPDATE is conditional (`status = 'PENDING' AND provider_id IS
   *      NULL`) and a single statement, so it is atomic. Of two racing accepts
   *      exactly one changes a row; the other sees rowCount = 0 and gets 409.
   *   3. The partial unique index `one_active_request_per_provider` rejects a
   *      provider's second ACCEPTED row, whatever the application believes.
   *
   * Both locking paths take the provider row FIRST and service_requests
   * second, so the lock order is consistent and they cannot deadlock.
   */
  async accept(
    requestId: string,
    providerId: string,
  ): Promise<ServiceRequestView> {
    const claimed = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ is_available: boolean }[]>`
        SELECT is_available
          FROM providers
         WHERE user_id = ${providerId}::uuid
           FOR UPDATE`;

      // No provider row at all is treated exactly like "not available".
      if (!locked[0]?.is_available) {
        throw new ForbiddenException(
          'Set your availability to available before accepting requests',
        );
      }

      const existing = await tx.serviceRequest.findUnique({
        where: { id: requestId },
      });

      if (!existing) {
        throw new NotFoundException('Service request not found');
      }

      if (existing.status !== RequestStatus.PENDING) {
        throw new ConflictException(
          'Request is no longer pending and cannot be accepted',
        );
      }

      const activeRequests = await tx.serviceRequest.count({
        where: { providerId, status: RequestStatus.ACCEPTED },
      });

      if (activeRequests > 0) {
        throw new ConflictException(
          'You already have an active request; complete it before accepting another',
        );
      }

      let claimedRows: number;
      try {
        claimedRows = await tx.$executeRaw`
          UPDATE service_requests
             SET provider_id = ${providerId}::uuid,
                 status      = 'ACCEPTED'::"RequestStatus",
                 accepted_at = now(),
                 updated_at  = now()
           WHERE id          = ${requestId}::uuid
             AND status      = 'PENDING'::"RequestStatus"
             AND provider_id IS NULL`;
      } catch (error) {
        if (isUniqueViolation(error)) {
          // one_active_request_per_provider fired: the provider picked up
          // another request between the count above and this write.
          throw new ConflictException(
            'You already have an active request; complete it before accepting another',
          );
        }

        throw error;
      }

      if (claimedRows === 0) {
        throw new ConflictException(
          'Request was accepted by another provider first',
        );
      }

      return tx.serviceRequest.findUniqueOrThrow({ where: { id: requestId } });
    });

    return toServiceRequestView(claimed);
  }

  /** Only the assigned provider may complete, and only from ACCEPTED. */
  async complete(
    requestId: string,
    providerId: string,
  ): Promise<ServiceRequestView> {
    const { count } = await this.prisma.serviceRequest.updateMany({
      where: {
        id: requestId,
        providerId,
        status: RequestStatus.ACCEPTED,
      },
      data: {
        status: RequestStatus.COMPLETED,
        completedAt: new Date(),
      },
    });

    if (count === 0) {
      const existing = await this.findOrThrow(requestId);

      if (existing.status === RequestStatus.PENDING) {
        throw new ConflictException(
          'Request must be accepted before it can be completed',
        );
      }

      if (existing.providerId !== providerId) {
        // Assigned to someone else: do not confirm that it exists.
        throw new NotFoundException('Service request not found');
      }

      throw new ConflictException(
        `Cannot complete a request that is ${existing.status}`,
      );
    }

    return toServiceRequestView(await this.findOrThrow(requestId));
  }

  /** Only the requesting customer may cancel, and only while PENDING. */
  async cancel(
    requestId: string,
    customerId: string,
  ): Promise<ServiceRequestView> {
    const { count } = await this.prisma.serviceRequest.updateMany({
      where: {
        id: requestId,
        customerId,
        status: RequestStatus.PENDING,
      },
      data: {
        status: RequestStatus.CANCELLED,
        cancelledAt: new Date(),
      },
    });

    if (count === 0) {
      const existing = await this.findOrThrow(requestId);

      if (existing.customerId !== customerId) {
        // Someone else's request: do not confirm that it exists.
        throw new NotFoundException('Service request not found');
      }

      throw new ConflictException(
        `Cannot cancel a request that is ${existing.status}`,
      );
    }

    return toServiceRequestView(await this.findOrThrow(requestId));
  }

  /** Pending requests are visible to a provider only while they are available. */
  private async providerVisibility(
    providerId: string,
  ): Promise<Prisma.ServiceRequestWhereInput> {
    const provider = await this.prisma.provider.findUnique({
      where: { userId: providerId },
    });

    return provider?.isAvailable
      ? { OR: [{ providerId }, { status: RequestStatus.PENDING }] }
      : { providerId };
  }

  private async findOrThrow(requestId: string): Promise<ServiceRequest> {
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Service request not found');
    }

    return request;
  }
}

/**
 * True for a PostgreSQL unique violation, whether Prisma reports it through its
 * own error code (P2002) or as a failed raw query carrying SQLSTATE 23505.
 */
function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  if (error.code === 'P2002') {
    return true;
  }

  const meta = error.meta as { code?: string; message?: string } | undefined;

  return meta?.code === '23505' || /23505/.test(meta?.message ?? '');
}
