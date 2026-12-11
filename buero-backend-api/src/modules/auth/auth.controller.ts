import {
  Controller,
  Post,
  Body,
  Res,
  Req,
  Ip,
  HttpStatus,
  HttpCode,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiBearerAuth,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { LoginDto } from "./dto/login.dto";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { VerifyRegistrationDto } from "./dto/verify-registration.dto";
import { ResendRegistrationCodeDto } from "./dto/resend-registration-code.dto";
import { CookieService } from "./cookie.service";
import { UserService } from "../user/user.service";
import { PasswordResetService } from "./password-reset.service";
import { RegistrationService } from "./registration.service";
import { ForgotPasswordDto } from "./dto/forgot-password.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { Response, Request } from "express";
import { RegisterDto } from "./dto/register.dto";
import { JwtAuthGuard } from "./guards/jwt-auth.guard";
import { CurrentUser } from "./decorators/current-user.decorator";
import { AUTH_ERROR, notFound, unauthorized } from "./auth-error-codes";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly cookieService: CookieService,
    private readonly userService: UserService,
    private readonly registrationService: RegistrationService,
    private readonly passwordResetService: PasswordResetService,
  ) {}

  @Post("register")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Почати реєстрацію",
    description:
      "Надіслати 6-значний код на email. Користувача ще не створено. Дублікат email → 409.",
  })
  @ApiBody({ type: RegisterDto })
  @ApiResponse({ status: 200, description: "Код надіслано, потрібна перевірка email" })
  @ApiResponse({ status: 400, description: "Невалідні дані (email, пароль, role)" })
  @ApiResponse({ status: 409, description: "Email вже зареєстрований" })
  @ApiResponse({ status: 429, description: "Too Many Requests - перевищено ліміт спроб" })
  async register(@Body() dto: RegisterDto, @Ip() ip: string) {
    return this.registrationService.startRegistration(dto, ip);
  }

  @Post("verify-registration")
  @Throttle({ default: { limit: 8, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: "Підтвердити реєстрацію",
    description:
      "Перевірити код з email, створити користувача і увійти: cookie access_token, refresh_token, тіло { user }.",
  })
  @ApiBody({ type: VerifyRegistrationDto })
  @ApiResponse({ status: 201, description: "Користувача створено, токени в cookie" })
  @ApiResponse({ status: 400, description: "Невірний або прострочений код" })
  @ApiResponse({ status: 429, description: "Too Many Requests" })
  async verifyRegistration(
    @Body() dto: VerifyRegistrationDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.registrationService.verifyRegistration(dto.email, dto.code);
    const accessToken = this.userService.signAccessToken(user.id, user.role);
    const refreshToken = await this.userService.createRefreshToken(user.id);
    this.cookieService.setAuthCookies(res, accessToken, refreshToken);
    res.status(HttpStatus.CREATED).json({ user });
  }

  @Post("resend-registration-code")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Надіслати код реєстрації ще раз",
  })
  @ApiBody({ type: ResendRegistrationCodeDto })
  @ApiResponse({ status: 200, description: "Новий код надіслано" })
  @ApiResponse({ status: 400, description: "Занадто часті запити" })
  @ApiResponse({ status: 404, description: "Немає незавершеної реєстрації" })
  async resendRegistrationCode(@Body() dto: ResendRegistrationCodeDto) {
    return this.registrationService.resendCode(dto.email);
  }

  @Post("forgot-password")
  /** Tighter than login: this one sends mail, and the limit is what stops it being a cannon. */
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Попросити код для нового пароля",
    description:
      "Надсилає 6-значний код на пошту акаунта. Якщо акаунта з такою поштою немає - " +
      "404 ACCOUNT_NOT_FOUND: ту саму інформацію /auth/register і так віддає відкрито " +
      "(409), тому ховати її тут означало лише вводити в оману того, хто помилився " +
      "адресою. Від зловживання роут захищає ліміт 3 запити на хвилину. Код дійсний " +
      "15 хвилин; доки його не використано, старий пароль працює далі.",
  })
  @ApiBody({ type: ForgotPasswordDto })
  @ApiResponse({ status: 200, description: "Код надіслано" })
  @ApiResponse({ status: 400, description: "Код уже надсилали менш як хвилину тому (CODE_TOO_SOON)" })
  @ApiResponse({ status: 404, description: "Немає акаунта з такою поштою (ACCOUNT_NOT_FOUND)" })
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.passwordResetService.request(dto.email, dto.locale);
  }

  @Post("reset-password")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Задати новий пароль за кодом",
    description:
      "Перевіряє код і встановлює новий пароль. Усі активні сесії відкликаються: той, " +
      "хто відновлює пароль, може робити це саме тому, що акаунтом користується хтось " +
      "інший. 5 невдалих спроб - код згорає.",
  })
  @ApiBody({ type: ResetPasswordDto })
  @ApiResponse({ status: 200, description: "Пароль змінено" })
  @ApiResponse({ status: 400, description: "Невірний або прострочений код" })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.passwordResetService.reset(dto.email, dto.code, dto.new_password);
  }

  @Post("login")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Вхід",
    description: "Перевірка email + password, видача access та refresh у cookie, тіло { user }.",
  })
  @ApiBody({ type: LoginDto })
  @ApiResponse({ status: 200, description: "Успішний вхід, токени в cookie" })
  @ApiResponse({ status: 401, description: "Невірний пароль (WRONG_PASSWORD)" })
  @ApiResponse({ status: 404, description: "Немає акаунта з такою поштою (ACCOUNT_NOT_FOUND)" })
  @ApiResponse({ status: 429, description: "Too Many Requests - перевищено ліміт спроб" })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const user = await this.userService.findUserByEmailWithPassword(dto.email);
    /**
     * The two failures are told apart on purpose.
     *
     * The usual reason to blur them is to stop the route being used to learn who has an
     * account - but `POST /auth/register` answers that same question openly with a 409, so
     * there is nothing here left to protect. What it cost was real: someone who signed up
     * with a different address, or mistyped this one, was told their password was wrong and
     * went off to reset a password that worked fine.
     */
    if (!user) {
      throw notFound(
        AUTH_ERROR.accountNotFound,
        "No account uses this email address",
      );
    }
    const valid = await this.userService.validatePassword(user, dto.password);
    if (!valid) {
      throw unauthorized(AUTH_ERROR.wrongPassword, "Invalid credentials");
    }
    const accessToken = this.userService.signAccessToken(user.id, user.role);
    const refreshToken = await this.userService.createRefreshToken(user.id);
    this.cookieService.setAuthCookies(res, accessToken, refreshToken);
    const userWithoutPassword = await this.userService.findUserById(user.id);
    if (!userWithoutPassword) throw new UnauthorizedException();
    res.status(HttpStatus.OK).json({ user: userWithoutPassword });
  }

  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Оновлення токенів",
    description:
      "Refresh_token з cookie. Ротація: новий access + новий refresh, старий ревокається. Токени тільки в cookie.",
  })
  @ApiResponse({ status: 200, description: "Нові токени в cookie, тіло { user }" })
  @ApiResponse({ status: 401, description: "Відсутній або невалідний refresh token" })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refresh_token;
    if (!token) throw new UnauthorizedException("Refresh token not found");
    const record = await this.userService.findRefreshToken(token);
    if (!record) throw new UnauthorizedException("Invalid refresh token");
    await this.userService.revokeRefreshToken(token);
    const user = await this.userService.findUserById(record.userId);
    if (!user) throw new UnauthorizedException("User not found");
    const accessToken = this.userService.signAccessToken(user.id, user.role);
    const refreshToken = await this.userService.createRefreshToken(user.id);
    this.cookieService.setAuthCookies(res, accessToken, refreshToken);
    res.status(HttpStatus.OK).json({ user });
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Вихід",
    description: "Ревок refresh-токена в БД, очищення cookie. 200 з порожнім тілом.",
  })
  @ApiResponse({ status: 200, description: "Вихід виконано" })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.refresh_token;
    if (token) await this.userService.revokeRefreshToken(token);
    this.cookieService.clearAuthCookies(res);
    res.status(HttpStatus.OK).send();
  }

  @Post("change-password")
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth("access_token")
  @ApiOperation({
    summary: "Зміна пароля",
    description:
      "Потрібен JWT (cookie access_token або Bearer). Перевіряється поточний пароль; усі refresh-токени відкликаються; видаються нові access і refresh у cookie. Тіло { user }.",
  })
  @ApiBody({ type: ChangePasswordDto })
  @ApiResponse({
    status: 200,
    description: "Пароль змінено, нові токени в cookie, тіло { user }",
  })
  @ApiResponse({ status: 400, description: "Новий пароль збігається з поточним" })
  @ApiResponse({ status: 401, description: "Невірний поточний пароль або немає JWT" })
  @ApiResponse({ status: 404, description: "Користувач не знайдено" })
  @ApiResponse({ status: 429, description: "Too Many Requests" })
  async changePassword(
    @CurrentUser("id") userId: string,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.userService.changePassword(
      userId,
      dto.current_password,
      dto.new_password,
    );
    const accessToken = this.userService.signAccessToken(user.id, user.role);
    const refreshToken = await this.userService.createRefreshToken(user.id);
    this.cookieService.setAuthCookies(res, accessToken, refreshToken);
    res.status(HttpStatus.OK).json({ user });
  }
}
