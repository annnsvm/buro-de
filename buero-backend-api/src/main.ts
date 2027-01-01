import "reflect-metadata";
import {
  BadRequestException,
  ClassSerializerInterceptor,
  Logger,
  ValidationPipe,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ConfigService } from "@nestjs/config";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { configureHttp } from "./common/http/configure-http";
import { readBunnyConfig } from "./storage/bunny-storage";
import { mediaUrlReplacer } from "./storage/media-path";
import { AUTH_ERROR } from "./modules/auth/auth-error-codes";

async function bootstrap() {
  const logger = new Logger("Bootstrap");
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  const configService = app.get(ConfigService);

  /**
   * Render serves this behind its own proxy, so without this `req.ip` is the balancer's
   * address - the same one for every visitor. Two things quietly depend on getting it
   * right: the throttler, which was counting "five registrations a minute" for everybody
   * together rather than per person, and the IP stored as proof of marketing consent,
   * which has to be the address that actually ticked the box.
   *
   * `1`, not `true`: trust exactly one hop. `true` believes whatever X-Forwarded-For
   * says, and anyone can send that header.
   */
  app.getHttpAdapter().getInstance().set("trust proxy", 1);

  /**
   * Files moved from Cloudinary to Bunny; the addresses in the database did not. Every answer
   * is corrected on its way out instead, so nothing in the database has to be rewritten and
   * taking the BUNNY_* settings away puts the old addresses back.
   */
  const bunny = readBunnyConfig((key) => configService.get<string>(key));
  const cloudName = configService.get<string>("CLOUDINARY_CLOUD_NAME");
  if (bunny && cloudName) {
    app
      .getHttpAdapter()
      .getInstance()
      .set("json replacer", mediaUrlReplacer(cloudName, bunny.cdnUrl));
  }
  logger.log(`Media storage: ${bunny ? "Bunny" : "Cloudinary"}`);

  /**
   * Never fall back to `origin: true` - with `credentials: true` that reflects whatever
   * Origin the request carries. In production CORS_ORIGIN is required (see requiredEnv);
   * locally we allow only the dev front-end origins.
   */
  const DEV_CORS_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"];
  const corsOrigin = configService.get<string>("CORS_ORIGIN");
  const allowedOrigins = corsOrigin
    ? corsOrigin.split(",").map((origin) => origin.trim()).filter(Boolean)
    : DEV_CORS_ORIGINS;
  logger.log(`CORS allowed origins: ${allowedOrigins.join(", ")}`);

  /**
   * Before everything else, because a body too large is refused before any route runs and that
   * refusal still has to be readable by the browser that sent it.
   */
  configureHttp(app, allowedOrigins);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      /**
       * A refused body says so by name, not only in a sentence.
       *
       * class-validator writes its messages for whoever is reading them in English -
       * "Password must be at least 9 characters" - and the frontend used to put that
       * straight in front of a student who is studying German through Ukrainian. With a
       * code on the body the client can say it in the reader's language instead; the
       * messages stay for the log and for Swagger.
       */
      exceptionFactory: (errors) =>
        new BadRequestException({
          code: AUTH_ERROR.validationFailed,
          message: errors.flatMap((error) =>
            Object.values(error.constraints ?? {})
          ),
        }),
    })
  );

  const reflector = app.get(Reflector);
  app.useGlobalInterceptors(
    new ClassSerializerInterceptor(reflector, {
      enableImplicitConversion: true,
    })
  );

  app.use(cookieParser());

  const isProduction = configService.get<string>("NODE_ENV") === "production";
  app.useGlobalFilters(new AllExceptionsFilter(isProduction));

  const requiredEnv = [
    "DATABASE_URL",
    "JWT_ACCESS_SECRET",
    "JWT_REFRESH_SECRET",
    "WAYFORPAY_MERCHANT_ACCOUNT",
    "WAYFORPAY_MERCHANT_SECRET",
    "WAYFORPAY_MERCHANT_DOMAIN",
    "WAYFORPAY_SERVICE_URL",
    /**
     * Required in production: without it CORS falls back to reflecting any Origin,
     * which combined with credentialed cookies would let any site issue authenticated
     * requests on behalf of a logged-in user.
     */
    ...(isProduction ? (["CORS_ORIGIN"] as const) : []),
  ] as const;
  const optionalEnv = [
    "PORT",
    "NODE_ENV",
    "JWT_ACCESS_EXPIRES_IN",
    "JWT_REFRESH_EXPIRES_IN",
    "COOKIE_DOMAIN",
    "COOKIE_SECURE",
    ...(isProduction ? ([] as const) : (["CORS_ORIGIN"] as const)),
    "WAYFORPAY_CURRENCY",
    "WAYFORPAY_RETURN_URL",
    /**
     * Optional on purpose: without it everything except the writing check still works, and the
     * check itself says plainly that it is not configured. Making it required would stop the
     * whole application from starting over one feature.
     */
    "ANTHROPIC_API_KEY",
    "LLM_WRITING_MODEL",
    "LLM_WRITING_EFFORT",
    "LLM_WRITING_MAX_OUTPUT_TOKENS",
    "LLM_WRITING_THINKING_HEADROOM",
    "LLM_WRITING_COOLDOWN_SECONDS",
    "LLM_WRITING_DAILY_LIMIT",
    "LLM_WRITING_MONTHLY_BUDGET_CHECKS",
    "LLM_WRITING_COPIED_SHARE",
  ] as const;

  const missing = requiredEnv.filter((key) => !configService.get(key));
  if (missing.length) {
    logger.error(`Missing required env: ${missing.join(", ")}`);
    throw new Error(`Missing required env: ${missing.join(", ")}`);
  }
  requiredEnv.forEach((key) => logger.log(`Env ${key}: configured`));
  optionalEnv.forEach((key) => {
    const value = configService.get(key);
    logger.log(`Env ${key}: ${value != null && value !== "" ? "configured" : "default/empty"}`);
  });

  const port = configService.get<number>("PORT") ?? 3000;

  app.setGlobalPrefix("api");

  const swaggerConfig = new DocumentBuilder()
    .setTitle("Buero.de API")
    .setDescription("API платформи вивчення німецької мови")
    .setVersion("1.0")
    .addTag("auth", "Реєстрація, логін, refresh, logout")
    .addTag("users", "Профіль поточного користувача")
    .addTag(
      "courses",
      "Курси: каталог (лише опубліковані), один курс по id (з модулями та матеріалами), CRUD для вчителів. Ієрархія Course → Module → Material."
    )
    .addTag("course-modules", "Модулі курсу: CRUD у контексті курсу")
    .addTag("course-materials", "Матеріали модуля: CRUD у контексті курсу та модуля")
    .addTag("subscriptions", "Купівля курсів через WayForPay та доступи")
    .addTag("payments", "Історія платежів")
    .addTag("health", "Перевірка стану сервера")
    .addTag(
      "lesson-requests",
      "Запити на заняття: студент створює, вчитель приймає/відхиляє та виставляє статус після прийняття"
    )
    .addBearerAuth(
      { type: "http", scheme: "bearer", bearerFormat: "JWT", in: "header" },
      "access_token"
    )
    .addCookieAuth("access_token")
    .build();
  /**
   * Swagger documents the entire API surface, including teacher-only routes. Keep it off
   * in production so it is not a free map of the backend for anyone who finds /api-docs.
   */
  if (!isProduction) {
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("api-docs", app, document);
  }

  await app.listen(port);
  logger.log(`Backend is running on http://localhost:${port}`);
  if (!isProduction) {
    logger.log(`Swagger docs: http://localhost:${port}/api-docs`);
  }
}

bootstrap();
