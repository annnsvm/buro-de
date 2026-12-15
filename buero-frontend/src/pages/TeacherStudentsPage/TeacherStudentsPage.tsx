import { useCallback, useEffect, useMemo, useState, type FC } from 'react';
import { useAppSelector } from '@/redux/hooks';
import { selectUserRole } from '@/redux/slices/user/userSelectors';
import {
  deleteStudentAccount,
  fetchStudents,
  grantCourseAccess,
  revokeCourseAccess,
  type Student,
  type StudentAccessKind,
} from '@/api/studentsAdmin';
import { fetchCoursesCatalogForTeacher, type TeacherCourseOption } from './teacherCourses';
import { matchesSearch, summarise } from './studentsSummary';

/**
 * The teacher's own screen: who signed up, what they hold, how far they got, and the two
 * buttons that change it.
 *
 * Deliberately plain. It is read by one person, it is not advertising anything, and every
 * hour spent styling it is an hour not spent on what students touch.
 */

const ACCESS_LABEL: Record<StudentAccessKind, string> = {
  purchase: 'Куплено',
  subscription: 'Підписка',
  granted: 'Видано',
  trial: 'Пробний',
};

const ACCESS_STYLE: Record<StudentAccessKind, string> = {
  purchase: 'bg-[#16a34a] text-white',
  subscription: 'bg-[#16a34a] text-white',
  granted: 'bg-[#2563eb] text-white',
  trial: 'bg-[var(--color-surface-section)] text-[var(--color-text-secondary)]',
};

const shortDate = (iso: string): string => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '-' : at.toLocaleDateString('uk-UA');
};

const TeacherStudentsPage: FC = () => {
  const role = useAppSelector(selectUserRole);

  const [students, setStudents] = useState<Student[]>([]);
  const [courses, setCourses] = useState<TeacherCourseOption[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [search, setSearch] = useState('');

  const [grantEmail, setGrantEmail] = useState('');
  const [grantCourseId, setGrantCourseId] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [rows, courseOptions] = await Promise.all([
        fetchStudents(),
        fetchCoursesCatalogForTeacher(),
      ]);
      setStudents(rows);
      setCourses(courseOptions);
      setGrantCourseId((current) => current || courseOptions[0]?.id || '');
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    if (role !== 'teacher') return;
    void load();
  }, [role, load]);

  const visible = useMemo(
    () => students.filter((student) => matchesSearch(student, search)),
    [students, search],
  );
  const summary = useMemo(() => summarise(students), [students]);

  /**
   * Said plainly rather than hidden behind a redirect. The real lock is on the server -
   * every route here answers 403 to anyone but a teacher - so this is a courtesy, and a
   * blank page would only look broken.
   */
  if (role !== 'teacher') {
    return (
      <main className="min-h-screen bg-[var(--color-soapstone-base)] px-4 pt-32 pb-16">
        <p className="mx-auto max-w-2xl text-center text-lg text-[var(--color-text-secondary)]">
          Ця сторінка тільки для викладача.
        </p>
      </main>
    );
  }

  const handleGrant = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !grantEmail.trim() || !grantCourseId) return;
    setBusy(true);
    setNotice(null);
    setProblem(null);
    try {
      const out = await grantCourseAccess(grantEmail.trim(), grantCourseId);
      const title = courses.find((c) => c.id === grantCourseId)?.title ?? 'Курс';
      setNotice(
        out.promoted_from_trial
          ? `«${title}» відкрито повністю для ${grantEmail.trim()} - був пробний доступ. Лист надіслано.`
          : `«${title}» відкрито для ${grantEmail.trim()}. Лист надіслано.`,
      );
      setGrantEmail('');
      await load();
    } catch (error) {
      const message =
        (error as { response?: { data?: { message?: string } } })?.response?.data
          ?.message ?? 'Не вдалося відкрити курс';
      setProblem(Array.isArray(message) ? message.join('. ') : String(message));
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (student: Student, courseId: string, title: string) => {
    if (busy) return;
    /**
     * Asked before, not after. This takes a course away from somebody who may have paid
     * for it, and the row it happens on is one line in a long table - easy to hit by
     * accident, and nothing on screen would say which one went.
     */
    const sure = window.confirm(
      `Забрати «${title}» у ${student.email}?\n\nПрогрес залишиться: якщо повернути доступ, усе пройдене буде на місці.`,
    );
    if (!sure) return;

    setBusy(true);
    setNotice(null);
    setProblem(null);
    try {
      await revokeCourseAccess(student.id, courseId);
      setNotice(`«${title}» забрано у ${student.email}.`);
      await load();
    } catch {
      setProblem('Не вдалося забрати доступ');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (student: Student) => {
    if (busy) return;
    /**
     * Питаємо двічі й називаємо адресу вголос. Це не "забрати курс", який можна
     * повернути одним кліком: акаунт зникає цілком, а рядок у таблиці - це один
     * рядок серед багатьох, і промахнутися по сусідньому легко.
     */
    const sure = window.confirm(
      `Видалити акаунт ${student.email}?\n\n` +
        'Людина більше не зайде, а пошта звільниться - з неї можна буде ' +
        'зареєструватися наново. Оплати і прогрес лишаться в базі.',
    );
    if (!sure) return;

    setBusy(true);
    setNotice(null);
    setProblem(null);
    try {
      const out = await deleteStudentAccount(student.id);
      setNotice(`Акаунт видалено. Пошта ${out.freed_email} вільна.`);
      await load();
    } catch (error) {
      const message =
        (error as { response?: { data?: { message?: string } } })?.response?.data
          ?.message ?? 'Не вдалося видалити акаунт';
      setProblem(Array.isArray(message) ? message.join('. ') : String(message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[var(--color-soapstone-base)] px-4 pt-28 pb-16 sm:px-6">
      <div className="mx-auto w-full max-w-6xl">
        <h1 className="text-2xl font-semibold text-[var(--color-neutral-darkest)]">
          Студенти
        </h1>

        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Зареєстровано', summary.registered],
            ['Мають курс', summary.withAnyCourse],
            ['Платили', summary.buyers],
            ['Тільки безкоштовно', summary.onlyFree],
          ].map(([label, value]) => (
            <div
              key={String(label)}
              className="rounded-xl border border-[var(--color-border-default)] bg-white px-4 py-3"
            >
              <dt className="text-xs text-[var(--color-text-secondary)]">{label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-[var(--color-neutral-darkest)]">
                {value}
              </dd>
            </div>
          ))}
        </dl>

        <form
          onSubmit={handleGrant}
          className="mt-6 flex flex-col gap-2 rounded-xl border border-[var(--color-border-default)] bg-white p-4 sm:flex-row sm:items-end"
        >
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-xs text-[var(--color-text-secondary)]">
              Пошта студента
            </span>
            <input
              id="grant-email"
              type="email"
              required
              value={grantEmail}
              onChange={(e) => setGrantEmail(e.target.value)}
              placeholder="student@example.com"
              autoCapitalize="off"
              autoCorrect="off"
              className="rounded-lg border border-[var(--color-border-default)] px-3 py-2 text-base"
            />
          </label>
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-xs text-[var(--color-text-secondary)]">Курс</span>
            <select
              id="grant-course"
              value={grantCourseId}
              onChange={(e) => setGrantCourseId(e.target.value)}
              className="rounded-lg border border-[var(--color-border-default)] px-3 py-2 text-base"
            >
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={busy || !grantCourseId}
            className="shrink-0 rounded-full bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--color-text-on-accent)] disabled:opacity-45"
          >
            {busy ? 'Хвилинку...' : 'Відкрити курс'}
          </button>
        </form>

        {notice ? (
          <p className="mt-3 text-sm text-[#16a34a]" role="status">
            {notice}
          </p>
        ) : null}
        {problem ? (
          <p className="mt-3 text-sm text-[var(--color-error)]" role="alert">
            {problem}
          </p>
        ) : null}

        <input
          id="students-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Пошук за поштою, імʼям або курсом"
          className="mt-6 w-full rounded-lg border border-[var(--color-border-default)] px-3 py-2 text-base"
        />

        {status === 'loading' ? (
          <p className="mt-8 text-[var(--color-text-secondary)]">Завантаження...</p>
        ) : status === 'error' ? (
          <p className="mt-8 text-[var(--color-error)]">Не вдалося завантажити список.</p>
        ) : visible.length === 0 ? (
          <p className="mt-8 text-[var(--color-text-secondary)]">
            {students.length === 0 ? 'Поки нікого немає.' : 'Нічого не знайдено.'}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--color-text-secondary)]">
                  <th className="py-2 pr-3 font-medium">Студент</th>
                  <th className="py-2 pr-3 font-medium">Зареєстрований</th>
                  <th className="py-2 font-medium">Курси</th>
                  <th className="py-2 pl-3 font-medium">
                    <span className="sr-only">Дії з акаунтом</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((student) => (
                  <tr
                    key={student.id}
                    className="border-t border-[var(--color-border-default)] align-top"
                  >
                    <td className="py-3 pr-3">
                      <span className="block font-medium text-[var(--color-neutral-darkest)]">
                        {student.email}
                      </span>
                      {student.name ? (
                        <span className="block text-xs text-[var(--color-text-secondary)]">
                          {student.name}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-[var(--color-text-secondary)]">
                      {shortDate(student.registered_at)}
                    </td>
                    <td className="py-3">
                      {student.courses.length === 0 ? (
                        <span className="text-[var(--color-text-secondary)]">-</span>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {student.courses.map((course) => (
                            <li
                              key={course.course_id}
                              className="flex flex-wrap items-center gap-2"
                            >
                              <span className="font-medium text-[var(--color-neutral-darkest)]">
                                {course.course_title}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ACCESS_STYLE[course.access]}`}
                              >
                                {ACCESS_LABEL[course.access]}
                              </span>
                              <span className="tabular-nums text-xs text-[var(--color-text-secondary)]">
                                {course.completed_materials} / {course.total_materials} (
                                {course.completion_percent}%)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleRevoke(
                                    student,
                                    course.course_id,
                                    course.course_title,
                                  )
                                }
                                disabled={busy}
                                className="rounded-full border border-[var(--color-border-default)] px-2.5 py-0.5 text-xs text-[var(--color-text-secondary)] hover:border-[var(--color-error)] hover:text-[var(--color-error)] disabled:opacity-45"
                              >
                                Забрати
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleDelete(student)}
                        disabled={busy}
                        className="rounded-full border border-[var(--color-border-default)] px-2.5 py-0.5 text-xs text-[var(--color-text-secondary)] hover:border-[var(--color-error)] hover:text-[var(--color-error)] disabled:opacity-45"
                      >
                        Видалити акаунт
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
};

export default TeacherStudentsPage;
