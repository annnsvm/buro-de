import { ApiProperty } from "@nestjs/swagger";
import { IsEmail, IsIn, IsNotEmpty, IsString, MaxLength } from "class-validator";
import { CLUB_PLANS, type ClubPlan } from "../club-pricing";

export class ClubCheckoutDto {
  @ApiProperty({ example: "student@example.com" })
  @IsEmail()
  @IsNotEmpty()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ enum: CLUB_PLANS, example: "quarter" })
  @IsIn(CLUB_PLANS)
  plan!: ClubPlan;
}

export class ClubCheckoutStatusDto {
  @ApiProperty({ example: "club-bd-1767600000000-1a2b3c4d" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  order_reference!: string;
}

export class ClubAppDto {
  @ApiProperty({ description: "Telegram.WebApp.initData as it is" })
  @IsString()
  @IsNotEmpty()
  @MaxLength(4096)
  init_data!: string;
}
