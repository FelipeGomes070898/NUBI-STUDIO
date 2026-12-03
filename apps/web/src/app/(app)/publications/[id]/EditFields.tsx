'use client';
import { useEffect, useState } from 'react';

/** Data e hora no fuso do navegador: o servidor só sabe o instante (UTC). */
export function WhenField({ iso, disabled }: { iso: string; disabled?: boolean }) {
  const [value, setValue] = useState('');
  const [tz, setTz] = useState('');
  useEffect(() => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    setValue(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`);
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, [iso]);
  return (
    <>
      <input type="hidden" name="timezone" value={tz} />
      <label>Data e hora de sair
        <input type="datetime-local" name="when" value={value} onChange={(e) => setValue(e.target.value)} required disabled={disabled || !value} />
      </label>
    </>
  );
}
