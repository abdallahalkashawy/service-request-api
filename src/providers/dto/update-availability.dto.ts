import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class UpdateAvailabilityDto {
  @ApiProperty({
    example: true,
    description: 'Only available providers may accept requests',
  })
  @IsBoolean({ message: 'isAvailable must be a boolean' })
  isAvailable!: boolean;
}
