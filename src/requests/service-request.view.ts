import { Prisma, RequestStatus, ServiceRequest } from '@prisma/client';

export interface ServiceRequestView {
  id: string;
  customerId: string;
  providerId: string | null;
  status: RequestStatus;
  pickup: { lat: number; lng: number };
  destination: { lat: number; lng: number };
  createdAt: Date;
  updatedAt: Date;
  acceptedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
}

/**
 * Prisma returns DECIMAL columns as Decimal objects, which serialize to JSON
 * strings. Clients want numbers, so coordinates are converted here — the one
 * place that knows the storage format.
 */
export function toServiceRequestView(
  request: ServiceRequest,
): ServiceRequestView {
  const toNumber = (value: Prisma.Decimal): number => value.toNumber();

  return {
    id: request.id,
    customerId: request.customerId,
    providerId: request.providerId,
    status: request.status,
    pickup: {
      lat: toNumber(request.pickupLat),
      lng: toNumber(request.pickupLng),
    },
    destination: {
      lat: toNumber(request.destinationLat),
      lng: toNumber(request.destinationLng),
    },
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    acceptedAt: request.acceptedAt,
    completedAt: request.completedAt,
    cancelledAt: request.cancelledAt,
  };
}
