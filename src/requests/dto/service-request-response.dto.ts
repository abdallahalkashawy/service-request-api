import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RequestStatus } from '@prisma/client';
import { CoordinatesDto } from './coordinates.dto';

/** Documentation-only mirror of ServiceRequestView. */
export class ServiceRequestResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  customerId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Null until a provider accepts',
  })
  providerId!: string | null;

  @ApiProperty({ enum: RequestStatus, enumName: 'RequestStatus' })
  status!: RequestStatus;

  @ApiProperty({ type: CoordinatesDto })
  pickup!: CoordinatesDto;

  @ApiProperty({ type: CoordinatesDto })
  destination!: CoordinatesDto;

  @ApiProperty({ format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: Date;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  acceptedAt!: Date | null;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  completedAt!: Date | null;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  cancelledAt!: Date | null;
}
