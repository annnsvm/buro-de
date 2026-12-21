import React from 'react';

export const SectionTitle: React.FC<{ children: React.ReactNode; aside?: React.ReactNode }> = ({
  children,
  aside,
}) => (
  <div className="mb-3 flex items-end justify-between gap-3 px-1">
    <h2 className="font-[family-name:var(--font-heading)] text-xl leading-tight font-semibold">
      {children}
    </h2>
    {aside}
  </div>
);

export const Bar: React.FC<{ value: number; max: number; label?: string }> = ({
  value,
  max,
  label,
}) => {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div
      className="h-2.5 overflow-hidden rounded-full bg-[#f5ede8]"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
    >
      <div
        className="h-full rounded-full bg-gradient-to-r from-[var(--color-accent-primary)] to-[#ffb08f]"
        style={{ width: `${Math.max(share > 0 ? 6 : 0, share * 100)}%` }}
      />
    </div>
  );
};
