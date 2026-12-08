import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";

export class SyncCheckoutDto {
  @ApiProperty({
    description: "orderReference, який повернув WayForPay",
    example: "bd-1755600000000-1a2b3c4d",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  order_reference!: string;
}

/**
 * Дані для події Purchase у Meta Ads.
 *
 * Приходять рівно один раз на замовлення - у тій відповіді, яка першою побачила
 * оплату підтвердженою. Далі поле відсутнє, щоб перезавантаження сторінки успіху
 * не надсилало подію вдруге.
 */
export class SyncCheckoutPurchaseDto {
  @ApiProperty({ description: "Сума оплати", example: 49.9 })
  value!: number;

  @ApiProperty({
    description: "Валюта оплати, ISO 4217 у верхньому регістрі",
    example: "EUR",
  })
  currency!: string;

  @ApiProperty({
    description: "orderReference - використовується як eventID для дедуплікації в Meta",
    example: "bd-1755600000000-1a2b3c4d",
  })
  order_reference!: string;
}

export class SyncCheckoutResultDto {
  @ApiProperty({ description: "Чи підтверджена оплата", example: true })
  ok!: boolean;

  @ApiProperty({ description: "Статус платежу", example: "paid" })
  status!: string;

  @ApiProperty({
    description:
      "Присутнє тільки тоді, коли цю оплату ще не звітували в рекламу. Відсутнє для pending, failed і для повторних запитів.",
    type: SyncCheckoutPurchaseDto,
    required: false,
  })
  purchase?: SyncCheckoutPurchaseDto;
}

export type SyncCheckoutResult = {
  ok: boolean;
  status: string;
  purchase?: { value: number; currency: string; order_reference: string };
};
