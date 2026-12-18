import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from 'src/generated/prisma/enums';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import type { UserWithoutPassword } from '../user/types/user-response.type';
import { voiceAnswerMulterOptions } from './multer-voice-answer.config';
import { VoiceService } from './voice.service';

@ApiTags('practice')
@Controller('practice/voice')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.student)
@ApiBearerAuth('access_token')
export class VoiceController {
  constructor(private readonly voiceService: VoiceService) {}

  @Get('materials/:materialId')
  @ApiOperation({
    summary: 'Усні завдання практики',
    description:
      'Усі усні завдання блоку Sprechen однієї практики: умова, персонаж, критерії, спроби і ' +
      'кожна попередня відповідь із розшифровкою. Критерії показуються до запису: оцінювання ' +
      'за списком, якого студент не бачив, виглядає свавільним.',
  })
  @ApiParam({ name: 'materialId', description: 'UUID матеріалу типу practice' })
  @ApiResponse({ status: 200, description: 'Завдання блоку і стан спроб' })
  @ApiResponse({ status: 403, description: 'Немає доступу до модуля' })
  @ApiResponse({ status: 404, description: 'Матеріал не знайдено' })
  getPracticeTasks(
    @CurrentUser() user: UserWithoutPassword,
    @Param('materialId') materialId: string,
  ) {
    return this.voiceService.getPracticeTasks(materialId, user.id, user.role);
  }

  @Post(':elementId/submit')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file', voiceAnswerMulterOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Надіслати усну відповідь на перевірку',
    description:
      'Повертає одне з чотирьох: checked - оцінку за кожним критерієм, розшифровку і репліку ' +
      'персонажа; needs_more - у записі замало слів, не та мова або тиша, і спроба НЕ ' +
      'зараховується; blocked - спроби вичерпано, триває пауза, або спрацював запобіжник, і ' +
      'тоді завдання переходить у самоперевірку; unavailable - впало розпізнавання або ' +
      'перевірник, і спроба теж не зараховується.',
  })
  @ApiParam({ name: 'elementId', description: 'UUID усного завдання практики' })
  @ApiResponse({ status: 200, description: 'Результат перевірки' })
  @ApiResponse({ status: 400, description: 'Завдання не усне, або запис порожній чи завеликий' })
  submit(
    @CurrentUser() user: UserWithoutPassword,
    @Param('elementId') elementId: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('Запис не надіслано');
    }
    return this.voiceService.submit(elementId, user.id, user.role, file);
  }
}
