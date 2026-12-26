import type { Metadata } from "next";

import { ProjectWorkspace } from "@/components/project/ProjectWorkspace";

export const metadata: Metadata = {
  title: "Свой проект — CodeSage",
  description:
    "Загрузи свой проект: CodeSage собирает скелет, маскирует секреты и ведёт разбор вместе с наставником.",
};

export default function ProjectPage() {
  return <ProjectWorkspace />;
}
