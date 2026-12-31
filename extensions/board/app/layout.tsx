import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/nunito";
import "@fontsource-variable/fredoka";
import "@fontsource-variable/vazirmatn";
import "./globals.css";

export const metadata: Metadata = {
  title: "mrc-board — Personal Kanban",
  description: "Your tiny, joyful task & bug board: lists, cards, agents, and drag & drop.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

// Applies the saved theme + language before first paint to avoid a flash.
const bootScript = `(function(){try{var t=localStorage.getItem('mrc-board-theme');if(t==='dark'){document.documentElement.classList.add('dark');}var l=localStorage.getItem('mrc-board-lang');if(l==='fa'){document.documentElement.lang='fa';document.documentElement.dir='rtl';}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body className="font-sans">{children}</body>
    </html>
  );
}
