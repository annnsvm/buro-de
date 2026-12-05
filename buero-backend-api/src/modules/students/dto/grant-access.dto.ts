import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsUUID } from "class-validator";

export class GrantAccessDto {
  @ApiProperty({
    description: "Пошта, з якою студент зареєстрований",
    example: "student@example.com",
  })
  @IsEmail({}, { message: "Невірна адреса пошти" })
  email!: string;

  @ApiProperty({ description: "UUID курсу" })
  @IsUUID(undefined, { message: "course_id має бути UUID" })
  course_id!: string;
}
