import { describe, expect, it } from 'vitest';
import { mergeChunks, parseSrt, parseVideoId, srtTime, toSrt } from './srt';

describe('transcrição: formatos', () => {
  it('tempo SRT e geração', () => {
    expect(srtTime(3723.456)).toBe('01:02:03,456');
    expect(srtTime(-1)).toBe('00:00:00,000');
    expect(toSrt([{ start: 0, end: 2.5, text: 'Olá' }, { start: 2.5, end: 2.5, text: 'Mundo' }])).toBe('1\n00:00:00,000 --> 00:00:02,500\nOlá\n\n2\n00:00:02,500 --> 00:00:03,000\nMundo\n');
  });
  it('lê SRT do YouTube (tags, linhas múltiplas, vírgula ou ponto)', () => {
    const s = parseSrt('1\n00:00:01,000 --> 00:00:03,500\n<i>Oi</i>\ntudo bem?\n\n2\n00:01:00.250 --> 00:01:02.000\nFim\n');
    expect(s).toEqual([{ start: 1, end: 3.5, text: 'Oi tudo bem?' }, { start: 60.25, end: 62, text: 'Fim' }]);
  });
  it('junta partes somando o deslocamento', () => {
    expect(mergeChunks([{ offset: 0, segments: [{ start: 1, end: 2, text: 'a' }] }, { offset: 600, segments: [{ start: 1, end: 2, text: 'b' }] }])).toEqual([{ start: 1, end: 2, text: 'a' }, { start: 601, end: 602, text: 'b' }]);
  });
  it('extrai o ID do vídeo de vários formatos', () => {
    const id = 'dQw4w9WgXcQ';
    for (const u of [id, `https://www.youtube.com/watch?v=${id}&t=3`, `https://youtu.be/${id}?si=x`, `https://youtube.com/shorts/${id}`, `https://m.youtube.com/embed/${id}`]) expect(parseVideoId(u)).toBe(id);
    for (const u of ['', 'https://evil.com/watch?v=' + id, 'https://youtube.com/watch?v=curto', 'abc']) expect(parseVideoId(u)).toBeNull();
  });
});
