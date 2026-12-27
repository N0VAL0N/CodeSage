import { Footer } from "@/landing/components/chrome/Footer";
import { Header } from "@/landing/components/chrome/Header";

// Инлайн-тип вместо глобального `LayoutProps` (он генерируется только сборкой).
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main className="flex flex-1 flex-col">{children}</main>
      <Footer />
    </>
  );
}
