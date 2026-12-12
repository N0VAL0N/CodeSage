import type { Metadata } from "next";

import { NewProjectScreen } from "@/components/project/NewProjectScreen";

export const metadata: Metadata = {
  title: "Новый проект",
  description: "Импорт папки с кодом: скелет собирается в браузере, секреты маскируются.",
};

export default function NewProjectPage() {
  return <NewProjectScreen />;
}
