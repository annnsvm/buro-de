import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
} from "class-validator";

import { ADS_CONSENT } from "../payment-fulfillment.service";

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

  /**
   * Що студент відповів на банер cookie.
   *
   * Без цього банер ні на що не впливав би: cookie Meta після відмови справді
   * не ставляться, але серверна подія Purchase несе ще й хеш email, і її треба
   * спинити тут. У Meta йде лише "granted"; відсутнє значення - теж ні.
   *
   * "denied" і "unanswered" розрізняються навмисно, щоб було видно, скільки
   * продажів втрачено через свідому відмову, а скільки через те, що банер
   * просто проґавили. Поводимося з ними однаково.
   */
  @ApiPropertyOptional({
    description:
      'Відповідь на банер cookie. У Meta надсилається лише "granted"',
    enum: Object.values(ADS_CONSENT),
    example: ADS_CONSENT.granted,
  })
  @IsOptional()
  @IsIn(Object.values(ADS_CONSENT))
  ads_consent?: string;
}
