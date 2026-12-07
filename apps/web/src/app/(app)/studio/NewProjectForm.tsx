'use client';
import { useActionState, useEffect, useMemo, useState } from 'react';
import { allowedClipSeconds, MAX_PROMPT_CHARS, parseScript, planDurations, planScript } from '@/server/studio/prompts';
import Link from 'next/link';
import { DEFAULT_LANGUAGE, LANGUAGES } from '@/server/ai/language';
import { allowUnpricedModelsAction, createProjectAction, type StudioState } from './actions';

export interface FormGroup { id: string; name: string; format: string; characterId: string | null; aspect: string | null }
export interface FormAccount { id: string; name: string; platform: string; characterId: string | null; groupCharacterId: string | null; aspect: string | null }
export interface FormCharacter { id: string; name: string }

const PRESETS = [10, 20, 30, 45, 60];
const DOC_PRESETS = [60, 180, 300, 480, 600, 900, 1200];
const fmtMin = (sec: number) => (sec < 120 ? `${sec}s` : `${sec / 60} min`);

export interface FormStyle { key: string; label: string; description: string; avg: number }

export function NewProjectForm({ groups, accounts, characters, video, readiness, clipSeconds, maxSeconds: aiMaxSeconds, docMaxSeconds, styles }: {
  groups: FormGroup[]; accounts: FormAccount[]; characters: FormCharacter[]; video: { model: string; perSecond: number } | null; readiness: Array<{ task: string; label: string; ok: boolean; model?: string }>; clipSeconds: number[]; maxSeconds: number; docMaxSeconds: number; styles: FormStyle[];
}) {
  const [state, action, pending] = useActionState<StudioState, FormData>(createProjectAction, {});
  const [prompt, setPrompt] = useState('');
  const [target, setTarget] = useState(''); // '' | g:<id> | a:<id>
  const [character, setCharacter] = useState('');
  const [mode, setMode] = useState<'AI' | 'DOC'>('AI');
  const [sourceMode, setSourceMode] = useState('MIXED');
  const [styleKey, setStyleKey] = useState('documentary');
  const [voice, setVoice] = useState('none');
  const isDoc = mode === 'DOC';
  const maxSeconds = isDoc ? docMaxSeconds : aiMaxSeconds;
  const [seconds, setSeconds] = useState('10');
  const [aspect, setAspect] = useState('');
  const [autoCast, setAutoCast] = useState(true);
  const [unpricedOk, setUnpricedOk] = useState(false);
  const [publishMode, setPublishMode] = useState('NEXT_DAY');
  const [publishAt, setPublishAt] = useState('');
  const [tz, setTz] = useState('');
  useEffect(() => setTz(Intl.DateTimeFormat().resolvedOptions().timeZone), []);

  const group = target.startsWith('g:') ? groups.find((g) => g.id === target.slice(2)) : undefined;
  const account = target.startsWith('a:') ? accounts.find((a) => a.id === target.slice(2)) : undefined;
  // de onde vem o personagem: perfil/canal > grupo (o mesmo critério do servidor)
  const fixedId = account ? (account.characterId ?? account.groupCharacterId) : group?.characterId ?? null;
  const groupChar = characters.find((c) => c.id === fixedId);
  const fixedFrom = account ? (account.characterId ? `do perfil ${account.name}` : 'do grupo do perfil') : group ? `do grupo ${group.name}` : '';
  const allowed = clipSeconds.length ? clipSeconds : allowedClipSeconds();
  // Roteiro pronto (CENA 01 … Duração: 10 segundos): cenas e durações vêm do texto
  const script = useMemo(() => {
    const parsed = isDoc ? null : parseScript(prompt);
    return parsed ? { parsed, ...planScript(parsed, allowed) } : null;
  }, [prompt, allowed, isDoc]);
  const n = script ? script.totalSeconds : Number(seconds);
  const valid = Number.isFinite(n) && n >= (isDoc ? 20 : 3) && n <= maxSeconds;
  const docStyle = styles.find((x) => x.key === styleKey) ?? styles[0];
  const docScenes = isDoc && valid && docStyle ? Math.max(1, Math.round(n / docStyle.avg)) : 0;
  const durations = useMemo(() => (!valid ? [] : script ? script.durations : planDurations(n, allowed)), [n, valid, script, allowed]);
  const total = durations.reduce((a, b) => a + b, 0);
  const cost = video ? total * video.perSecond : null;
  // o que o tipo de vídeo exige: Veo precisa de modelo de vídeo; vídeo longo só de texto (imagem/narração só se escolhidos)
  const needed = isDoc ? ['SCRIPT', 'CAPTION', ...(sourceMode === 'AI' ? ['IMAGE'] : []), ...(voice === 'tts' ? ['NARRATION'] : [])] : ['SCRIPT', 'CAPTION', 'IMAGE', 'VIDEO'];
  const shown = readiness.filter((r) => needed.includes(r.task));
  const missing = shown.filter((r) => !r.ok);
  const savedAspect = account?.aspect ?? group?.aspect ?? null;
  const effectiveAspect = aspect || savedAspect || (group?.format === 'HORIZONTAL_16_9' ? '16:9' : '9:16');

  return (
    <form action={action} className="stack">
      {missing.length > 0 && (
        <div className="flash flashErr" role="alert">
          <strong>Falta ativar uma IA para gerar vídeos.</strong> Ainda não há modelo ativo para: {missing.map((m) => m.label).join(', ')}.
          {' '}Em <Link href="/ai">Central de IA</Link> conecte um provedor (Claude, Google Gemini/Veo, Grok ou ChatGPT) com a chave de API, clique em sincronizar, <strong>marque os modelos</strong> que quer usar (texto/roteiro, imagem e vídeo) e informe o preço de cada um.
          {missing.some((m) => m.task === 'IMAGE') && <><br /><strong>Imagem (thumbnail e personagem):</strong> com a chave do Google, clique em <em>Sincronizar</em> de novo na Central de IA e ative um modelo de imagem (ex.: <code>gemini-2.5-flash-image</code> ou um <code>imagen-…</code>) marcando <strong>Imagem</strong>. Modelos só de texto, como o Gemini Flash Lite, não geram imagem.</>}
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {shown.map((r) => <li key={r.task}>{r.ok ? '✓' : '✗'} {r.label}{r.ok ? <span className="dim"> — {r.model}</span> : ' — sem modelo ativo'}</li>)}
          </ul>
        </div>
      )}
      {state.error && missing.length === 0 && (
        <div className="flash flashErr" role="alert">
          {state.error}
          {/preço cadastrado/.test(state.error) && (
            <div style={{ marginTop: 8 }}>
              {unpricedOk
                ? <strong>Pronto: modelos sem preço liberados. Clique em &quot;Gerar vídeo&quot; de novo.</strong>
                : <><button type="button" className="secondary small" onClick={async () => { await allowUnpricedModelsAction(); setUnpricedOk(true); }}>Não preciso controlar este custo: liberar modelos sem preço</button>
                  <small className="dim" style={{ display: 'block', marginTop: 4 }}>O preço serve só para mostrar o custo máximo e reservar saldo. Sem ele o vídeo é gerado normalmente, mas o gasto desse modelo não é descontado nem limitado pelo sistema. Dá para desfazer em Custos.</small></>}
            </div>
          )}
        </div>
      )}
      <input type="hidden" name="mode" value={mode} />
      <div className="row">
        <label>Tipo de vídeo
          <select value={mode} onChange={(e) => { const m = e.target.value as 'AI' | 'DOC'; setMode(m); setSeconds(m === 'DOC' ? '300' : '10'); }}>
            <option value="AI">Cenas de vídeo de IA (Veo): vídeos curtos com personagem</option>
            <option value="DOC">Vídeo longo (documentário): imagens e vídeos da internet + IA, escrito pelo Claude</option>
          </select>
        </label>
        <label>Idioma do vídeo
          <select name="language" defaultValue={DEFAULT_LANGUAGE}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select>
          <small className="dim">Roteiro, narração, títulos, descrição e a pesquisa na Wikipédia saem neste idioma.</small>
        </label>
      </div>
      {isDoc && (
        <div className="card" style={{ background: 'var(--panel2)' }}>
          <small className="dim">O Claude pesquisa o tema (Wikipédia), escreve o roteiro em capítulos e, para cada cena, o sistema busca um vídeo ou foto real e livre de bancos como NASA, Wikimedia, Pexels e Pixabay (com crédito na descrição). Não gera vídeo de IA, então é barato e serve para vídeos longos. Funciona só com o Claude: sem narração, o texto aparece na tela. Com chave grátis em <code>PEXELS_API_KEY</code> e <code>PIXABAY_API_KEY</code> a busca acha muito mais.</small>
          <input type="hidden" name="sourceMode" value={sourceMode} /><input type="hidden" name="style" value={styleKey} /><input type="hidden" name="voice" value={voice} />
          <div className="row" style={{ marginTop: 10 }}>
            <label>De onde vêm as imagens e vídeos
              <select value={sourceMode} onChange={(e) => setSourceMode(e.target.value)}>
                <option value="MIXED">Internet; se não achar, imagem de IA (recomendado)</option>
                <option value="STOCK">Só da internet (sem IA de imagem)</option>
                <option value="AI">Só imagens de IA</option>
              </select>
            </label>
            <label>Estilo de edição
              <select value={styleKey} onChange={(e) => setStyleKey(e.target.value)}>
                {styles.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </select>
              {docStyle && <small className="dim">{docStyle.description}</small>}
            </label>
            <label>Narração
              <select value={voice} onChange={(e) => setVoice(e.target.value)}>
                <option value="none">Sem narração (texto na tela)</option>
                <option value="tts">Narração por IA (precisa de modelo de voz ativo)</option>
              </select>
            </label>
          </div>
        </div>
      )}
      <label>{isDoc ? 'Tema ou roteiro do vídeo' : 'Ideia do vídeo ou roteiro pronto (o prompt)'}
        <textarea name="prompt" required minLength={5} maxLength={MAX_PROMPT_CHARS} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={isDoc ? 'Ex.: Como nascem e morrem as estrelas: do gás cósmico à supernova, para quem nunca estudou astronomia.\n\nOu cole o roteiro/narração que você já escreveu: o Claude mantém o seu texto e escolhe a mídia de cada cena.' : 'Ex.: O Luciano encontra um foguete abandonado no quintal e decola até a Lua, desviando de asteroides.\n\nOu cole um roteiro pronto, com "CENA 01 — …", "Duração: 10 segundos." em cada cena: o sistema usa as suas cenas, falas e durações.'} style={{ minHeight: 160 }} />
        <small className="dim">{prompt.length.toLocaleString('pt-BR')} / {MAX_PROMPT_CHARS.toLocaleString('pt-BR')} caracteres</small>
      </label>
      {script && (
        <div className="flash flashOk">
          <strong>Roteiro reconhecido:</strong> {script.parsed.scenes.length} cenas · {script.totalSeconds}s no total ({new Set(script.parsed.scenes.map((sc) => sc.seconds)).size === 1 ? `${script.parsed.scenes.length} × ${script.parsed.scenes[0]!.seconds}s` : `${script.parsed.scenes.map((sc) => sc.seconds).join('s, ')}s`}) · {script.durations.length} clipes de vídeo.
          A duração vem do roteiro e o texto das cenas (incluindo as falas) é respeitado.
          {script.parsed.extraVideos && <> <strong>O texto tem mais de um vídeo: só o primeiro será gerado; gere os outros um de cada vez.</strong></>}
        </div>
      )}
      <div className="row">
        <label>Para qual perfil, canal ou grupo?
          <select name="target" value={target} onChange={(e) => { setTarget(e.target.value); setCharacter(''); }}>
            <option value="">{isDoc ? '— nenhum —' : '— nenhum (escolher o personagem abaixo) —'}</option>
            {groups.length > 0 && <optgroup label="Grupos">{groups.map((g) => <option key={g.id} value={`g:${g.id}`}>{g.name}</option>)}</optgroup>}
            {accounts.length > 0 && <optgroup label="Perfis e canais">{accounts.map((a) => <option key={a.id} value={`a:${a.id}`}>{a.name} · {a.platform}</option>)}</optgroup>}
          </select>
        </label>
        {!isDoc && <label>Personagem
          <select name="characterId" value={character} onChange={(e) => setCharacter(e.target.value)}>
            <option value="">{groupChar ? `Fixo ${fixedFrom}: ${groupChar.name}` : target ? 'Sem personagem fixo aqui (cadastre em Personagens)' : 'Nenhum (escolha um destino ou um personagem)'}</option>
            <option value="none">Sem personagem</option>
            {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>}
        <label>Formato
          <select name="aspect" value={aspect} onChange={(e) => setAspect(e.target.value)}>
            <option value="">Automático ({effectiveAspect === '9:16' ? 'vertical 9:16' : 'horizontal 16:9'})</option>
            <option value="9:16">Vertical 9:16</option>
            <option value="16:9">Horizontal 16:9</option>
          </select>
        </label>
      </div>
      <input type="hidden" name="timezone" value={tz} />
      <div className="row">
        <label>Quando postar quando o vídeo ficar pronto
          <select name="publishMode" value={target ? publishMode : 'NONE'} disabled={!target} onChange={(e) => setPublishMode(e.target.value)}>
            <option value="NEXT_DAY">Dia seguinte, no horário padrão (recomendado)</option>
            <option value="AT">Escolher a data e a hora</option>
            <option value="NONE">Não agendar (eu decido depois)</option>
          </select>
          {!target && <small className="dim">Escolha o perfil, canal ou grupo acima para deixar o vídeo agendado (grupo = todas as contas dele).</small>}
        </label>
        {target && publishMode === 'NEXT_DAY' && <label>Horário
          <input type="time" name="publishTime" defaultValue="08:30" required />
        </label>}
        {target && publishMode === 'AT' && <label>Data e hora da postagem
          <input type="datetime-local" name="publishAt" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} required />
        </label>}
      </div>
      {target && publishMode !== 'NONE' && <small className="dim" style={{ marginTop: -6 }}>Quando o vídeo terminar, com título, descrição, tags e hashtags prontos, ele já entra no <Link href="/calendar">Calendário</Link> {group ? 'em todas as contas conectadas do grupo' : 'neste perfil/canal'}. Uma postagem por dia por conta: se o dia já estiver ocupado, vai para o próximo livre. Você muda o horário e os textos até 1 hora antes de sair.</small>}
      {!isDoc && <label className="inline" style={{ alignItems: 'flex-start' }}>
        <input type="checkbox" name="autoCast" checked={autoCast} onChange={(e) => setAutoCast(e.target.checked)} />
        <span>Criar os personagens do roteiro automaticamente
          <small className="dim" style={{ display: 'block' }}>A IA de texto lê o roteiro, reaproveita os personagens que você já tem (pelo nome) e cria os novos (descrição, idade e imagem de referência). Eles ficam salvos em Personagens, no perfil/canal/grupo escolhido, para os próximos vídeos. Custa um pouco mais (1 chamada de texto + até 3 imagens).</small>
        </span>
      </label>}
      <div className="row">
        <label>Duração (segundos){script ? ' — definida pelo roteiro' : ''}
          <input name="seconds" type="number" min={isDoc ? 20 : 3} max={maxSeconds} value={script ? String(script.totalSeconds) : seconds} onChange={(e) => setSeconds(e.target.value)} required readOnly={!!script} />
        </label>
        {!script && (
          <div className="noflex" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {(isDoc ? DOC_PRESETS : PRESETS).filter((p) => p <= maxSeconds).map((p) => <button type="button" key={p} className={Number(seconds) === p ? 'small' : 'secondary small'} onClick={() => setSeconds(String(p))}>{isDoc ? fmtMin(p) : `${p}s`}</button>)}
          </div>
        )}
      </div>

      <div className="card" style={{ background: 'var(--panel2)' }}>
        {isDoc ? (
          !valid ? <small>{`A duração do vídeo longo deve ficar entre 20 segundos e ${fmtMin(maxSeconds)}.`}</small> : (
            <small>
              <strong style={{ color: 'var(--text)' }}>~{docScenes} cenas</strong> de cerca de {docStyle?.avg}s = ~{fmtMin(n)}. Cada cena usa um vídeo ou foto real da internet (ou imagem de IA, se não achar) e o texto na tela{voice === 'tts' ? ' com narração por IA' : ''}. O tempo final varia um pouco{voice === 'tts' ? ' conforme a fala' : ''}. O custo máximo é calculado e conferido com o seu saldo antes de começar.
            </small>
          )
        ) : !valid ? <small>{script ? `O roteiro soma ${script.totalSeconds}s e o máximo por vídeo é ${maxSeconds}s: divida em dois vídeos.` : `A duração deve ficar entre 3 e ${maxSeconds} segundos.`}</small> : (
          <small>
            <strong style={{ color: 'var(--text)' }}>{durations.length} clipe(s)</strong> de {durations.length > 12 ? `${durations.slice(0, 12).join('s + ')}s + …` : `${durations.join('s + ')}s`} = {total}s gerados{total > n ? <>; o vídeo final é cortado em exatos <strong style={{ color: 'var(--text)' }}>{n}s</strong></> : <>: o vídeo final tem exatos <strong style={{ color: 'var(--text)' }}>{n}s</strong></>}.{' '}
            {video && cost !== null
              ? <>Custo máximo do vídeo: <strong style={{ color: 'var(--text)' }}>US$ {cost.toFixed(2)}</strong> ({video.model} a US$ {video.perSecond}/s), mais centavos de roteiro, textos e thumbnail.</>
              : <span style={{ color: 'var(--warn)' }}>Cadastre um modelo de vídeo (Google Gemini/Veo) com preço em Central de IA para ver e controlar o custo.</span>}
          </small>
        )}
      </div>

      <div><button disabled={pending || !valid || missing.length > 0}>{pending ? 'Criando…' : 'Gerar vídeo'}</button> <small>O saldo é verificado antes de começar; o gasto só acontece cena a cena.</small></div>
    </form>
  );
}
