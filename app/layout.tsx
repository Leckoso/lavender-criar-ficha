import "./globals.css";
export const metadata = { title: "Lavender — Criar Ficha", description: "Crie seu personagem de Lavender — Cinco Portões, Um Pacto." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
