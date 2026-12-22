import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const isDev = process.env.NEXT_PUBLIC_APP_ENV === "dev";

export const metadata: Metadata = {
  title: isDev ? "[TEST] eNestWork" : "eNestWork",
  ...(isDev && { robots: { index: false, follow: false } }),
  description: "eNestWork · Immobilier",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {isDev && <div className="bg-amber-200 text-black text-center py-1 text-sm">
          TEST · Copie de données réelles · Modifications limitées à DEV · Invitations de collègues et validations d’agence envoyées par e-mail réel · IA désactivée
        </div>}
        {children}
      </body>
    </html>
  );
}
