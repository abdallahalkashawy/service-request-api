import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';
import { ErrorResponseDto } from '../dto/error-response.dto';

const DESCRIPTIONS: Record<number, string> = {
  400: 'Validation failed, or a path parameter is not a UUID',
  401: 'Missing, malformed or expired bearer token',
  403: 'Wrong role for this endpoint, or the provider is unavailable',
  404: 'Not found, or the caller is not a party to this request',
  409: 'Conflicts with the current state (already assigned, invalid transition)',
};

/**
 * Documents the shared error envelope for the given status codes, so each
 * controller lists only the codes it can actually return.
 */
export function ApiErrorResponses(
  ...statuses: (400 | 401 | 403 | 404 | 409)[]
) {
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({
        status,
        description: DESCRIPTIONS[status],
        type: ErrorResponseDto,
      }),
    ),
  );
}
