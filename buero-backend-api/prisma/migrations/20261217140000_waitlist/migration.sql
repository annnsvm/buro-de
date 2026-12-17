-- Лист очікування: курси, яких ще немає, і клуб. Акаунт не потрібен, лише пошта.
CREATE TABLE "waitlist_entries" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "course_id" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'uk',
    "source" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "waitlist_entries_email_topic_course_id_key" ON "waitlist_entries"("email", "topic", "course_id");

CREATE INDEX "waitlist_entries_course_id_idx" ON "waitlist_entries"("course_id");

ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
