'use client';
import { upload } from '@vercel/blob/client';
import { useState } from 'react';
import { LANGUAGES } from '@/server/ai/language';
import { transcribeAction } from './actions';

export function UploadForm() {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [url, setUrl] = useState('');
  async function pick(f: File | undefined) {
    setErr(''); setUrl('');
    if (!f) return;
    if (f.size > 150 * 1024 * 1024) { setErr('Arquivo grande demais (máx. 150 MB).'); return; }
    setBusy('Enviando o arquivo…');
    try {
      const b = await upload(`transcribe/${f.name.replace(/[^\w.\-]+/g, '_')}`, f, { access: 'public', handleUploadUrl: '/api/blob/upload', clientPayload: 'audio', contentType: f.type || 'video/mp4' });
      setUrl(b.url);
    } catch (e) { setErr((e as Error).message || 'Falha no envio.'); }
    setBusy('');
  }
  return (
    <form action={transcribeAction} className="card stack" onSubmit={(e) => { if (!url) e.preventDefault(); }}>
      <h3>Transcrever um arquivo</h3>
      <p className="dim" style={{ fontSize: 13 }}>Envie um vídeo ou áudio (MP4, MOV, MP3, WAV, M4A…, até 150 MB). O sistema extrai o áudio e transcreve com um modelo Whisper da Central de IA, com tempos e legenda .srt.</p>
      <input type="file" accept="video/*,audio/*" onChange={(e) => pick(e.target.files?.[0])} />
      <input type="hidden" name="url" value={url} />
      <div className="row">
        <label>Título<input name="title" maxLength={150} placeholder="ex.: Entrevista 12/12" /></label>
        <label>Idioma falado<select name="language" defaultValue=""><option value="">Detectar sozinho</option>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
      </div>
      {busy && <small className="dim">{busy}</small>}
      {err && <small style={{ color: 'var(--err)' }}>{err}</small>}
      <div><button disabled={!url || !!busy}>{url ? 'Transcrever' : 'Escolha um arquivo'}</button> <small className="dim">Pode levar alguns minutos em arquivos longos.</small></div>
    </form>
  );
}
