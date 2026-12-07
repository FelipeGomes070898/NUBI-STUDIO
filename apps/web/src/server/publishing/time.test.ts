import { describe, expect, it } from 'vitest';
import { addDaysSameClock, dayKey, formatInZone, isValidClock, isValidTimeZone, nextDayAt, zonedToUtc } from './time';

describe('zonedToUtc', () => {
  it('Brasília (UTC-3, sem horário de verão): 14:30 local = 17:30 UTC', () => {
    expect(zonedToUtc('2026-11-26T14:30', 'America/Sao_Paulo').toISOString()).toBe('2026-11-26T17:30:00.000Z');
  });
  it('Rondônia (UTC-4)', () => {
    expect(zonedToUtc('2026-11-26T09:00', 'America/Porto_Velho').toISOString()).toBe('2026-11-26T13:00:00.000Z');
  });
  it('vira o dia corretamente (23:30 local → 02:30 UTC do dia seguinte)', () => {
    expect(zonedToUtc('2026-11-26T23:30', 'America/Sao_Paulo').toISOString()).toBe('2026-11-27T02:30:00.000Z');
  });
  it('respeita horário de verão (Nova York: verão UTC-4, inverno UTC-5)', () => {
    expect(zonedToUtc('2026-07-01T12:00', 'America/New_York').toISOString()).toBe('2026-07-01T16:00:00.000Z');
    expect(zonedToUtc('2026-01-15T12:00', 'America/New_York').toISOString()).toBe('2026-01-15T17:00:00.000Z');
  });
  it('UTC e fusos com meia hora (Índia +5:30)', () => {
    expect(zonedToUtc('2026-11-26T10:00', 'UTC').toISOString()).toBe('2026-11-26T10:00:00.000Z');
    expect(zonedToUtc('2026-11-26T10:00', 'Asia/Kolkata').toISOString()).toBe('2026-11-26T04:30:00.000Z');
  });
  it('rejeita formato e datas impossíveis', () => {
    for (const bad of ['', '2026-11-26', '26/11/2026 10:00', '2026-02-30T10:00', '2026-11-26T25:00', '2026-11-26T10:60']) {
      expect(() => zonedToUtc(bad, 'UTC')).toThrow(/inválidas/);
    }
  });
});

describe('fuso', () => {
  it('valida nomes IANA', () => {
    expect(isValidTimeZone('America/Sao_Paulo')).toBe(true);
    expect(isValidTimeZone('Marte/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(undefined)).toBe(false);
  });
  it('formata no fuso pedido (ida e volta)', () => {
    const d = zonedToUtc('2026-11-26T14:30', 'America/Sao_Paulo');
    expect(formatInZone(d, 'America/Sao_Paulo')).toBe('26/11/2026, 14:30');
  });
});

describe('dia seguinte às 8h30 (fuso do usuário)', () => {
  const SP = 'America/Sao_Paulo';
  it('dayKey usa o dia do usuário: 01:30 UTC ainda é "ontem" em Brasília', () => {
    expect(dayKey(new Date('2026-12-05T01:30:00Z'), SP)).toBe('2026-12-04');
    expect(dayKey(new Date('2026-12-05T04:00:00Z'), SP)).toBe('2026-12-05');
  });
  it('nextDayAt: amanhã 08:30 de Brasília = 11:30 UTC; às 23h30 locais "amanhã" continua sendo o dia seguinte local', () => {
    expect(nextDayAt(new Date('2026-12-03T15:00:00Z'), SP, '08:30').toISOString()).toBe('2026-12-04T11:30:00.000Z');
    expect(nextDayAt(new Date('2026-12-04T02:30:00Z'), SP, '08:30').toISOString()).toBe('2026-12-04T11:30:00.000Z'); // 23:30 do dia 3 em Brasília
    expect(nextDayAt(new Date('2026-12-31T20:00:00Z'), SP, '08:30').toISOString()).toBe('2027-01-01T11:30:00.000Z'); // vira o ano
  });
  it('addDaysSameClock mantém o horário de relógio e isValidClock valida HH:MM', () => {
    const at = new Date('2026-12-04T11:30:00Z');
    expect(addDaysSameClock(at, 3, SP).toISOString()).toBe('2026-12-07T11:30:00.000Z');
    expect(isValidClock('08:30')).toBe(true);
    expect(isValidClock('24:00')).toBe(false);
    expect(isValidClock('8:30')).toBe(false);
    expect(isValidClock(null)).toBe(false);
  });
});
