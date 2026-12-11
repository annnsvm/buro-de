import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsIn, IsOptional } from "class-validator";
import { CreateUserDto } from "../../user/dto/create-user.dto";

export class RegisterDto extends CreateUserDto {
  @ApiPropertyOptional({
    enum: ["uk", "en"],
    description: "Locale for verification and welcome emails",
  })
  @IsOptional()
  @IsIn(["uk", "en"])
  locale?: "uk" | "en";

  /**
   * Чи відмічений чекбокс згоди на маркетингові листи.
   *
   * Приходить лише прапорець. Текст, який людина бачила, сервер бере зі свого
   * marketing-consent.ts: присланий браузером рядок доказом бути не може, а саме
   * доказом цей запис і має стати.
   *
   * Поля немає - значить не погодився, так само як невідмічений чекбокс.
   */
  @ApiPropertyOptional({
    description:
      "Згода на маркетингові листи. За замовчуванням false. Текст згоди фіксує сервер.",
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  marketingConsent?: boolean;
}
