import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDefined, IsObject, ValidateNested } from 'class-validator';
import { CoordinatesDto } from './coordinates.dto';

export class CreateServiceRequestDto {
  @ApiProperty({ type: CoordinatesDto, description: 'Where to collect from' })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CoordinatesDto)
  pickup!: CoordinatesDto;

  @ApiProperty({ type: CoordinatesDto, description: 'Where to deliver to' })
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CoordinatesDto)
  destination!: CoordinatesDto;
}
