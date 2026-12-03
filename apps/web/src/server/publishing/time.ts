/** Fuso horário padrão quando o navegador não informa um (o app é usado no Brasil). */
export const DEFAULT_TIMEZONE = process.env.APP_TIMEZONE || 'America/Sao_Paulo';

export function isValidTimeZone(tz: string | undefined | null): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Quanto o relógio do fuso `tz` está à frente do UTC (em ms) no instante `utcMs`. */
function offsetMs(utcMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Converte o valor de um <input type="datetime-local"> ("2026-11-26T14:30"), que é hora de relógio no fuso do
 * usuário, para o instante UTC correto. Lança erro para formato inválido.
 */
export function zonedToUtc(local: string, tz: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());
  if (!m) throw new Error('Data e hora inválidas.');
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(asUtc);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) throw new Error('Data e hora inválidas.');
  // duas passadas: o deslocamento pode mudar entre o palpite e o resultado (horário de verão)
  let guess = asUtc - offsetMs(asUtc, tz);
  guess = asUtc - offsetMs(guess, tz);
  return new Date(guess);
}

/** "26/11/2026 14:30" no fuso informado (para mensagens de erro/auditoria geradas no servidor). */
export function formatInZone(d: Date, tz: string): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(d);
}

/** "2026-11-26" do instante `d` no fuso `tz` (o "dia" do usuário, não o do servidor). */
export function dayKey(d: Date, tz: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}

/** "HH:MM" é um horário de relógio válido? */
export const isValidClock = (t: string | null | undefined): t is string => !!t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

const pad = (n: number) => String(n).padStart(2, '0');
function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Esse mesmo horário de relógio, `days` dias depois, no fuso `tz` (respeita horário de verão). */
export function addDaysSameClock(at: Date, days: number, tz: string): Date {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(at);
  return zonedToUtc(`${addDaysToKey(dayKey(at, tz), days)}T${clock}`, tz);
}

/** O dia seguinte a `now` (no fuso `tz`) às `clock` ("08:30"), como instante UTC. */
export function nextDayAt(now: Date, tz: string, clock: string): Date {
  return zonedToUtc(`${addDaysToKey(dayKey(now, tz), 1)}T${clock}`, tz);
}
