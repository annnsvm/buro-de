import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from "class-validator";

export const WAITLIST_TOPICS = ["course", "club"] as const;
export type WaitlistTopic = (typeof WAITLIST_TOPICS)[number];

export class JoinWaitlistDto {
  @ApiProperty({ example: "student@example.com" })
  @IsEmail()
  @IsNotEmpty()
  @MaxLength(255)
  email!: string;

  @ApiProperty({ enum: WAITLIST_TOPICS })
  @IsIn(WAITLIST_TOPICS)
  topic!: WaitlistTopic;

  /** Обов'язковий лише для курсу: клуб один, і чекати його можна без уточнень. */
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((dto: JoinWaitlistDto) => dto.topic === "course")
  @IsUUID()
  courseId?: string;

  @ApiPropertyOptional({ enum: ["uk", "en"], default: "uk" })
  @IsOptional()
  @IsIn(["uk", "en"])
  locale?: "uk" | "en";

  @ApiPropertyOptional({ example: "catalog-card" })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  source?: string;
}
