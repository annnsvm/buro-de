import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';
import { UserModule } from '../user/user.module';
import { CourseMaterialsModule } from '../course-materials/course-materials.module';
import { VoiceController } from './voice.controller';
import { VoiceService } from './voice.service';

/**
 * The spoken task.
 *
 * `AuthModule` and `UserModule` are here because the controller's guards depend on them: leaving
 * them out compiles and passes every unit test, then fails at boot.
 *
 * `CloudinaryModule` is deliberately absent, and that absence is the student's privacy promise
 * written into the dependency graph. A spoken answer is transcribed from the buffer in the
 * request and goes nowhere else; this module has no way to upload a file even by mistake. A test
 * asserts it, so nobody adds the import later in good faith.
 */
@Module({
  imports: [PrismaModule, AuthModule, UserModule, CourseMaterialsModule],
  controllers: [VoiceController],
  providers: [VoiceService],
  exports: [VoiceService],
})
export class VoiceModule {}
