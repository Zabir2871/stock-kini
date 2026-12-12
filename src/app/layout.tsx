import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui";
import { TipLayer } from "@/components/Tip";

export const metadata: Metadata = {
  title: "Stock Kini",
  description: "Practice trading on the Dhaka Stock Exchange with real prices and fictional money.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#17324d" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1521" },
  ],
};

const themeScript = `try{var t=localStorage.getItem('sk_theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {children}
        <Toaster />
        <TipLayer />
      </body>
    </html>
  );
}
