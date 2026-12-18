import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import type { StringValue } from "ms";
import { APP_GUARD } from "@nestjs/core";
import { AuthModule } from "./modules/auth/auth.module";
import { UserModule } from "./modules/user/user.module";
import { WayForPayModule } from "./modules/wayforpay/wayforpay.module";
import { MetaAdsModule } from "./modules/meta-ads/meta-ads.module";
import { CoursesModule } from './modules/courses/courses.module';
import { CourseModulesModule } from './modules/course-modules/course-modules.module';
import { CourseMaterialsModule } from './modules/course-materials/course-materials.module';
import { MaterialAttachmentsModule } from './modules/material-attachments/material-attachments.module';
import { HealthModule } from "./health/health.module";
import { PrismaModule } from "./prisma/prisma.module";
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { ProgressQuizModule } from './modules/progress-quiz/progress-quiz.module';
import { PracticeModule } from './modules/practice/practice.module';
import { WritingModule } from './modules/writing/writing.module';
import { VoiceModule } from './modules/voice/voice.module';
import { YoutubeModule } from './modules/youtube/youtube.module';
import { VocabularyModule } from './modules/vocabulary/vocabulary.module';
import { LessonNotesModule } from './modules/lesson-notes/lesson-notes.module';
import { LessonRequestsModule } from './modules/lesson-requests/lesson-requests.module';
import { ContactModule } from './modules/contact/contact.module';
import { WaitlistModule } from './modules/waitlist/waitlist.module';
import { ClubModule } from './modules/club/club.module';
import { StudentsModule } from "./modules/students/students.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ThrottlerModule.forRootAsync({
      useFactory: (config: ConfigService) => {
        const ttlSec = Number(config.get("THROTTLE_TTL")) || 60;
        const limit = Number(config.get("THROTTLE_LIMIT")) || 100;
        const e2e = config.get<string>("E2E_TEST") === "true";
        return {
          /** У e2e (`E2E_TEST=true`) не застосовувати rate limit (у т.ч. @Throttle на auth). */
          skipIf: () => e2e,
          throttlers: [
            { name: "default", ttl: ttlSec * 1000, limit },
          ],
        };
      },
      inject: [ConfigService],
    }),
    PrismaModule,
    WayForPayModule,
    MetaAdsModule,
    HealthModule,
    CoursesModule,
    StudentsModule,
    CourseModulesModule,
    CourseMaterialsModule,
    MaterialAttachmentsModule,
    UserModule,
    AuthModule,
    JwtModule.registerAsync({
      global: true,
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>("JWT_ACCESS_SECRET"),
        signOptions: {
          expiresIn: (config.get<string>("JWT_ACCESS_EXPIRES_IN") ??
            "30m") as StringValue,
        },
      }),
      inject: [ConfigService],
    }),
    SubscriptionsModule,
    ProgressQuizModule,
    PracticeModule,
    WritingModule,
    VoiceModule,
    YoutubeModule,
    VocabularyModule,
    LessonNotesModule,
    LessonRequestsModule,
    ContactModule,
    WaitlistModule,
    ClubModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}

