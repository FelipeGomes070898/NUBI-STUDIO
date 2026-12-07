'use client';
import { useState } from 'react';

/** Campo de senha/chave com botão para mostrar ou esconder o que foi digitado. */
export function PasswordInput(props: { name: string; autoComplete?: string; required?: boolean; minLength?: number; autoFocus?: boolean; disabled?: boolean; placeholder?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="pwWrap">
      <input {...props} type={shown ? 'text' : 'password'} spellCheck={false} autoCapitalize="off" />
      <button type="button" className="pwToggle" onClick={() => setShown((s) => !s)} aria-pressed={shown} aria-label={shown ? 'Esconder' : 'Mostrar'} disabled={props.disabled}>
        {shown ? 'Esconder' : 'Mostrar'}
      </button>
    </span>
  );
}
