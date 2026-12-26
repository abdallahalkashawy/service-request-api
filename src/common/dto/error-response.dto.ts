import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** The single error envelope produced by AllExceptionsFilter. */
export class ErrorResponseDto {
  @ApiProperty({ example: 409 })
  statusCode!: number;

  @ApiProperty({ example: 'Conflict' })
  error!: string;

  @ApiProperty({ example: 'Request was accepted by another provider first' })
  message!: string;

  @ApiPropertyOptional({
    description: 'Field-level messages, present on validation failures',
    example: ['pickup.lat must not be greater than 90'],
    type: [String],
  })
  details?: string[];

  @ApiProperty({ example: '/requests/6f1c.../accept' })
  path!: string;

  @ApiProperty({ example: 'POST' })
  method!: string;

  @ApiProperty({ format: 'date-time' })
  timestamp!: string;
}
