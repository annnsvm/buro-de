import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Briefcase, Heart, MapPin, Search, Send } from 'lucide-react';
import type { ClubCabinetProfile, ClubDirectoryEntry } from '@/api/clubApi';
import { BUTTON, CARD, GHOST_BUTTON, KICKER } from './styles';
import { SectionTitle } from './ui';

const LEVELS = ['A0', 'A1', 'A2', 'B1', 'B2+'];
const LOOKING = ['tandem', 'job', 'friends'] as const;
const FAV_KEY = 'club_app_favorites';

const readFavorites = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};

type Props = {
  profile: ClubCabinetProfile;
  firstName: string | null;
  loadDirectory: () => Promise<ClubDirectoryEntry[]>;
  onSaveProfile: (profile: ClubCabinetProfile) => Promise<void>;
  openTelegram: (url: string) => void;
};

/**
 * «Хто є хто»: анкета (за замовчуванням людину не видно, вмикає сама) і каталог тих,
 * хто відкрив свою анкету. Обрані зберігаються лише на телефоні.
 */
const PeopleTab: React.FC<Props> = ({
  profile,
  firstName,
  loadDirectory,
  onSaveProfile,
  openTelegram,
}) => {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(!profile.filled);
  const [form, setForm] = useState<ClubCabinetProfile>({
    ...profile,
    display_name: profile.display_name ?? firstName,
  });
  const [saving, setSaving] = useState(false);
  const [people, setPeople] = useState<ClubDirectoryEntry[] | null>(null);
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(readFavorites);

  useEffect(() => {
    let cancelled = false;
    void loadDirectory()
      .then((list) => !cancelled && setPeople(list))
      .catch(() => !cancelled && setPeople([]));
    return () => {
      cancelled = true;
    };
  }, [loadDirectory]);

  const cities = useMemo(
    () => Array.from(new Set((people ?? []).map((p) => p.city).filter(Boolean) as string[])).sort(),
    [people],
  );

  const visible = (people ?? []).filter((person) => {
    if (onlyFavorites && !favorites.includes(person.id)) return false;
    if (city && person.city !== city) return false;
    const haystack = [person.name, person.city, person.profession, person.about]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });

  const toggleFavorite = (id: string) => {
    const next = favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id];
    setFavorites(next);
    try {
      localStorage.setItem(FAV_KEY, JSON.stringify(next));
    } catch {
      void 0;
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await onSaveProfile(form);
      setEditing(false);
      setPeople(await loadDirectory());
    } finally {
      setSaving(false);
    }
  };

  const input =
    'mt-1 w-full rounded-2xl border border-black/15 bg-[#fffcfa] px-3 py-2.5 text-base outline-none focus:border-[var(--color-accent-primary)]';

  return (
    <div className="flex flex-col gap-6">
      {editing ? (
        <section className={CARD}>
          <p className={KICKER}>{t('clubCab.people.formTitle')}</p>
          <p className="mt-1 text-sm text-black/60">{t('clubCab.people.formText')}</p>
          <div className="mt-3 flex flex-col gap-3">
            {(
              [
                ['display_name', 'name', 40],
                ['city', 'city', 40],
                ['profession', 'profession', 60],
              ] as const
            ).map(([field, label, max]) => (
              <label key={field} className="text-sm font-semibold">
                {t(`clubCab.people.${label}`)}
                <input
                  className={input}
                  maxLength={max}
                  value={form[field] ?? ''}
                  onChange={(event) => setForm({ ...form, [field]: event.target.value })}
                />
              </label>
            ))}
            <div>
              <p className="text-sm font-semibold">{t('clubCab.people.level')}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {LEVELS.map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={form.german_level === level}
                    onClick={() => setForm({ ...form, german_level: level })}
                    className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${
                      form.german_level === level
                        ? 'border-[var(--color-accent-primary)] bg-[var(--color-accent-primary)] text-white'
                        : 'border-black/15 bg-white'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-sm font-semibold">{t('clubCab.people.looking')}</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {LOOKING.map((item) => {
                  const on = form.looking_for.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setForm({
                          ...form,
                          looking_for: on
                            ? form.looking_for.filter((x) => x !== item)
                            : [...form.looking_for, item],
                        })
                      }
                      className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${
                        on
                          ? 'border-[var(--color-accent-primary)] bg-[var(--color-accent-primary)] text-white'
                          : 'border-black/15 bg-white'
                      }`}
                    >
                      {t(`clubCab.people.lookingFor.${item}`)}
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="text-sm font-semibold">
              {t('clubCab.people.about')}
              <textarea
                className={input}
                rows={2}
                maxLength={160}
                value={form.about ?? ''}
                onChange={(event) => setForm({ ...form, about: event.target.value })}
              />
            </label>
            <label className="flex items-center gap-3 rounded-2xl bg-[#f5ede8] px-3 py-2.5">
              <input
                type="checkbox"
                checked={form.show_in_directory}
                onChange={(event) => setForm({ ...form, show_in_directory: event.target.checked })}
                className="h-5 w-5 accent-[var(--color-accent-primary)]"
              />
              <span>
                <span className="block text-sm font-semibold">{t('clubCab.people.show')}</span>
                <span className="block text-xs text-black/55">{t('clubCab.people.showHint')}</span>
              </span>
            </label>
            <button type="button" disabled={saving} onClick={() => void save()} className={BUTTON}>
              {t('clubCab.people.save')}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-sm font-semibold text-black/50"
            >
              {t('clubCab.people.skip')}
            </button>
          </div>
        </section>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className={GHOST_BUTTON}>
          {t('clubCab.people.edit')}
        </button>
      )}

      <section>
        <SectionTitle>{t('clubCab.people.formTitle')}</SectionTitle>
        <div className="relative">
          <Search
            size={18}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-black/40"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('clubCab.people.search')}
            aria-label={t('clubCab.people.search')}
            className="w-full rounded-full border border-black/10 bg-white py-2.5 pr-3 pl-10 text-base outline-none focus:border-[var(--color-accent-primary)]"
          />
        </div>
        <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
          {['', ...cities].map((item) => (
            <button
              key={item || 'all'}
              type="button"
              onClick={() => setCity(item)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${
                city === item ? 'border-black bg-black text-white' : 'border-black/10 bg-white'
              }`}
            >
              {item || t('clubCab.people.allCities')}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={onlyFavorites}
            onClick={() => setOnlyFavorites(!onlyFavorites)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-semibold ${
              onlyFavorites
                ? 'border-[var(--color-accent-primary)] text-[var(--color-accent-primary)]'
                : 'border-black/10 bg-white'
            }`}
          >
            <Heart size={14} aria-hidden />
            {t('clubCab.people.favorites')}
          </button>
        </div>

        {people && !visible.length ? (
          <p className={`${CARD} mt-3 text-center text-sm text-black/60`}>
            {t('clubCab.people.empty')}
          </p>
        ) : null}
        <ul className="mt-3 flex flex-col gap-2">
          {visible.map((person) => (
            <li key={person.id} className={`${CARD} flex gap-3`}>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#ffd9c9] to-[#f5ede8] text-lg font-bold text-[var(--color-accent-primary)]">
                {person.name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-base font-bold">{person.name}</p>
                  <span className="shrink-0 rounded-full bg-[#f5ede8] px-2 py-0.5 text-[11px] font-bold text-[var(--color-accent-primary)]">
                    {person.level_key}
                  </span>
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-black/55">
                  {person.city ? (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} aria-hidden />
                      {person.city}
                    </span>
                  ) : null}
                  {person.profession ? (
                    <span className="inline-flex items-center gap-1">
                      <Briefcase size={12} aria-hidden />
                      {person.profession}
                    </span>
                  ) : null}
                  {person.german_level ? <span>{person.german_level}</span> : null}
                </p>
                {person.about ? (
                  <p className="mt-1 line-clamp-2 text-sm text-black/75">{person.about}</p>
                ) : null}
                {person.looking_for.length ? (
                  <p className="mt-1 flex flex-wrap gap-1">
                    {person.looking_for.map((item) => (
                      <span
                        key={item}
                        className="rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-semibold"
                      >
                        {t(`clubCab.people.lookingFor.${item}`)}
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-col items-center gap-2">
                <button
                  type="button"
                  aria-pressed={favorites.includes(person.id)}
                  aria-label={t('clubCab.people.favorites')}
                  onClick={() => toggleFavorite(person.id)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-black/5"
                >
                  <Heart
                    size={16}
                    className={
                      favorites.includes(person.id)
                        ? 'fill-[var(--color-accent-primary)] text-[var(--color-accent-primary)]'
                        : ''
                    }
                    aria-hidden
                  />
                </button>
                {person.username ? (
                  <button
                    type="button"
                    aria-label={t('clubCab.people.write')}
                    onClick={() => openTelegram(`https://t.me/${person.username}`)}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-accent-primary)] text-white"
                  >
                    <Send size={15} aria-hidden />
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid grid-cols-2 gap-3">
        {(['zemlyaky', 'birzha'] as const).map((key) => (
          <div key={key} className={CARD}>
            <p className="text-base font-bold">{t(`clubCab.people.${key}`)}</p>
            <p className="mt-1 text-xs text-black/55">{t(`clubCab.people.${key}Text`)}</p>
            <span className="mt-2 inline-block rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-semibold">
              {t('clubApp.soon')}
            </span>
          </div>
        ))}
      </section>
    </div>
  );
};

export default PeopleTab;
