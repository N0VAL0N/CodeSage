import { Footer } from "@/landing/components/chrome/Footer";
import { Header } from "@/landing/components/chrome/Header";

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <Header />
      <main className="flex flex-1 flex-col">{children}</main>
      <Footer />
    </>
  );
}
