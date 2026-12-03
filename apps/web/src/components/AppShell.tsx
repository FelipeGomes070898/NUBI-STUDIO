'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

/** Moldura do app: no computador o menu fica fixo na lateral; no celular vira uma gaveta aberta pelo botão ☰ da barra de cima. */
export function AppShell({ menu, children }: { menu: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]); // trocou de tela: fecha a gaveta
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);

  return (
    <div className={`layout${open ? ' menuOpen' : ''}`}>
      <header className="topbar">
        <button type="button" className="menuBtn" aria-label={open ? 'Fechar menu' : 'Abrir menu'} aria-expanded={open} aria-controls="sidebar" onClick={() => setOpen((o) => !o)}>{open ? '✕' : '☰'}</button>
        <span className="logo">◈ Social Manager <small>2.0</small></span>
      </header>
      <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" />
      <aside id="sidebar">{menu}</aside>
      <section className="main">{children}</section>
    </div>
  );
}
