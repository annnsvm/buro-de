import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { JoinWaitlistDto } from "./dto/join-waitlist.dto";
import { WaitlistService } from "./waitlist.service";

@ApiTags("waitlist")
@Controller("waitlist")
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: "Join a waitlist",
    description:
      "Remembers an email for a course that is not out yet, or for the club, so we can write on the day it opens.",
  })
  @ApiResponse({ status: 200, description: "joined or already_joined" })
  @ApiResponse({ status: 400, description: "Validation error" })
  @ApiResponse({ status: 404, description: "Course not found" })
  join(@Body() dto: JoinWaitlistDto) {
    return this.waitlist.join(dto);
  }
}
