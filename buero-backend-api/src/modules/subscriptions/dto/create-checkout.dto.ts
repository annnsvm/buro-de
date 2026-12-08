import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, IsUrl, IsUUID, MaxLength } from "class-validator";

export class CreateCheckoutDto {
  @ApiProperty({ description: "UUID курсу для підписки" })
  @IsUUID()
  course_id!: string;

  @ApiPropertyOptional({ description: "URL редіректу після успішної оплати" })
  @IsOptional()
  @IsUrl()
  success_url?: string;

  @ApiPropertyOptional({ description: "URL редіректу при скасуванні" })
  @IsOptional()
  @IsUrl()
  cancel_url?: string;

  /**
   * Cookie Meta із браузера студента, щоб серверна подія Purchase мала за що
   * зачепитися: webhook приходить із серверів WayForPay, де їх уже немає.
   *
   * Довжина обмежена, бо значення йде прямо в тіло запиту до Meta, і приймати
   * сюди довільно великий рядок нема потреби.
   */
  @ApiPropertyOptional({
    description: "Значення cookie _fbp для Meta Conversions API",
    example: "fb.1.1699999999999.1234567890",
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  fbp?: string;

  @ApiPropertyOptional({
    description: "Значення cookie _fbc для Meta Conversions API",
    example: "fb.1.1699999999999.IwAR2abc",
  })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  fbc?: string;
}
