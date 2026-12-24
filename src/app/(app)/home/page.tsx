import type { Metadata } from "next";

import { HomeScreen } from "@/components/app/HomeScreen";

export const metadata: Metadata = {
  title: "Главная",
  description: "Аккаунт, классы и недельная квота токенов CodeSage.",
};

export default function HomePage() {
  return <HomeScreen />;
}
