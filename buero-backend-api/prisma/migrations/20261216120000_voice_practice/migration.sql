-- Усне завдання з перевіркою ШІ: новий тип елемента, спроби і витрати на них.
--
-- Усе тут - додавання. Нічого не видаляється, не перейменовується і не переписується,
-- тож міграцію безпечно накотити до того, як її почне читати код.
--
-- `ALTER TYPE ... ADD VALUE` стоїть в одному файлі з `CREATE TABLE` навмисно: нове
-- значення не використовується жодним DDL нижче, а саме це Postgres і вимагає, щоб
-- пустити його в транзакцію. Той самий прийом уже їздив на прод у
-- 20260929120000_writing_submissions і 20261029120000_schreiben_block_and_audio_file.
--
-- Чого тут немає і не повинно з'явитися: стовпця з посиланням на аудіо. Обіцянка
-- студентові - "запис видаляється одразу після перевірки" - тримається тим, що
-- зберігати його нікуди. Секунди і хеш лишаються, щоб було видно витрати; сам звук - ні.

-- CreateEnum
CREATE TYPE "VoiceSubmissionStatus" AS ENUM ('transcribing', 'stt_failed', 'too_quiet', 'too_few_words', 'not_german', 'checking', 'check_failed', 'checked');

-- AlterEnum
ALTER TYPE "PracticeElementKind" ADD VALUE 'voice';

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "voice_checks_per_task" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "practice_elements" ADD COLUMN     "voice_persona" TEXT;

-- CreateTable
CREATE TABLE "voice_submissions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "course_material_id" TEXT NOT NULL,
    "practice_element_id" TEXT NOT NULL,
    "status" "VoiceSubmissionStatus" NOT NULL,
    "transcript" TEXT,
    "audio_seconds" INTEGER,
    "audio_bytes" INTEGER NOT NULL,
    "audio_hash" TEXT NOT NULL,
    "stt_provider" TEXT,
    "stt_model" TEXT,
    "assessment" JSONB,
    "score" INTEGER,
    "max_score" INTEGER,
    "reply_text" TEXT,
    "reply_tts_chars" INTEGER NOT NULL DEFAULT 0,
    "model" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_write_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "failure_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "voice_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "voice_check_grants" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "course_material_id" TEXT NOT NULL,
    "practice_element_id" TEXT NOT NULL,
    "extra" INTEGER NOT NULL,
    "reason" TEXT,
    "granted_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "voice_check_grants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "voice_submissions_user_id_practice_element_id_created_at_idx" ON "voice_submissions"("user_id", "practice_element_id", "created_at");

-- CreateIndex
CREATE INDEX "voice_submissions_user_id_status_created_at_idx" ON "voice_submissions"("user_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "voice_submissions_created_at_idx" ON "voice_submissions"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "voice_submissions_user_id_practice_element_id_audio_hash_key" ON "voice_submissions"("user_id", "practice_element_id", "audio_hash");

-- CreateIndex
CREATE INDEX "voice_check_grants_user_id_course_material_id_practice_elem_idx" ON "voice_check_grants"("user_id", "course_material_id", "practice_element_id");

-- AddForeignKey
ALTER TABLE "voice_submissions" ADD CONSTRAINT "voice_submissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_submissions" ADD CONSTRAINT "voice_submissions_course_material_id_fkey" FOREIGN KEY ("course_material_id") REFERENCES "course_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_submissions" ADD CONSTRAINT "voice_submissions_practice_element_id_fkey" FOREIGN KEY ("practice_element_id") REFERENCES "practice_elements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_check_grants" ADD CONSTRAINT "voice_check_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_check_grants" ADD CONSTRAINT "voice_check_grants_course_material_id_fkey" FOREIGN KEY ("course_material_id") REFERENCES "course_materials"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_check_grants" ADD CONSTRAINT "voice_check_grants_practice_element_id_fkey" FOREIGN KEY ("practice_element_id") REFERENCES "practice_elements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_check_grants" ADD CONSTRAINT "voice_check_grants_granted_by_id_fkey" FOREIGN KEY ("granted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

