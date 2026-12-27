import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import "./globals.css";
import { ThemeBoot } from "@/components/app/ThemeBoot";
import { cn } from "@/lib/utils";

const inter = Inter({subsets:['latin'],variable:'--font-sans'});

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "CodeSage — AI-наставник для разработчиков",
    template: "%s · CodeSage",
  },
  description:
    "CodeSage учит читать, проверять и вести код, который пишут нейросети: сократический наставник в песочнице, маскирование секретов и аудит для компаний.",
};

// Тип пропсов пишем инлайном, а не через глобальный `LayoutProps<'/'>`:
// он живёт в сгенерированном `.next/types/routes.d.ts` и на чистом клоне
// (CI, где `tsc` идёт до `next build`) даёт TS2304 «Cannot find name 'LayoutProps'».
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ru"
      className={cn("h-full", "antialiased", geistSans.variable, geistMono.variable, "font-sans", inter.variable)}
    >
      <head>
        {/* Тема до первой отрисовки: без этого сохранённая тёмная схема мигает светлой. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('codesage:theme')==='dark')document.documentElement.classList.add('dark')}catch(e){}",
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeBoot />
        {children}
      </body>
    </html>
  );
}
