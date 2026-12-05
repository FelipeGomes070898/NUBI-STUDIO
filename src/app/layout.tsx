import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "SOCIAL MANAGER", description: "Your AI. Your Content. Your Business. Gestão de redes sociais e produção audiovisual com IA." };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
