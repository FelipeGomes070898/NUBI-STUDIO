import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "AI YouTube Studio", description: "Criação e gestão de canais do YouTube com IA" };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
