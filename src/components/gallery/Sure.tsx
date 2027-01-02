'use client';

import { useEffect, useState } from 'react';

/**
 * Кнопка, которую жмут дважды: первый раз она переспрашивает, второй — делает.
 * Не дождалась второго за четыре секунды — забыла. Отдельное окно «вы уверены»
 * ради одного нажатия тяжелее самого действия.
 */
export function Sure({
  ask,
  onSure,
  className,
  disabled,
  label,
  children
}: {
  ask: string;
  onSure: () => void;
  className: string;
  disabled?: boolean;
  /** Для кнопки из одного значка. */
  label?: string;
  children: React.ReactNode;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={armed ? ask : label}
      onClick={() => {
        if (armed) onSure();
        setArmed(!armed);
      }}
      className={armed && label ? 'ps-press h-11 shrink-0 rounded-full bg-loss px-4 text-sm font-semibold lowercase text-surface' : className}
    >
      {armed ? ask : children}
    </button>
  );
}
