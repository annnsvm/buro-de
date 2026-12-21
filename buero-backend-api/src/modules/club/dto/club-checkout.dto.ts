import { ApiProperty } from "@nestjs/swagger";
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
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

export class ClubRouteDto extends ClubAppDto {
  @ApiProperty({ description: "Answers of the 5-question route test" })
  @IsObject()
  answers!: Record<string, string>;
}

export class ClubProfileDto extends ClubAppDto {
  @ApiProperty({ description: "Who's who questionnaire" })
  @IsObject()
  profile!: Record<string, unknown>;
}

export class ClubRequestDto extends ClubAppDto {
  @ApiProperty({ enum: ["mission", "shop", "reward"] })
  @IsIn(["mission", "shop", "reward"])
  type!: "mission" | "shop" | "reward";

  @ApiProperty({ required: false, description: "Shop item key or level number" })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  item?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(600)
  text?: string;
}
