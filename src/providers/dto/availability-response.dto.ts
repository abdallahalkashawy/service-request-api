import { ApiProperty } from '@nestjs/swagger';

export class AvailabilityResponseDto {
  @ApiProperty({ format: 'uuid' })
  providerId!: string;

  @ApiProperty()
  isAvailable!: boolean;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: Date;
}
