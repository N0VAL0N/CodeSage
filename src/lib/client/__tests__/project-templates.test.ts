import { describe, expect, it } from 'vitest';

import {
  PROJECT_TEMPLATES,
  buildTemplateProject,
  normalizeProjectName,
} from '../project-templates';
import { isProjectImportPath } from '../project-files';

describe('project templates', () => {
  it('каждый шаблон состоит из форматов, которые принимает импорт', () => {
    for (const template of PROJECT_TEMPLATES) {
      const project = buildTemplateProject(template.id, 'Тест');

      expect(project.files.length).toBeGreaterThan(0);
      expect(project.files.every((file) => isProjectImportPath(file.path))).toBe(true);
      expect(project.policyMd).toContain('Тест');
    }
  });

  it('React-шаблон содержит точку входа и компонент', () => {
    const project = buildTemplateProject('react-ts', 'Мой проект');
    const paths = project.files.map((file) => file.path);

    expect(paths).toContain('src/main.tsx');
    expect(paths).toContain('src/App.tsx');
    expect(paths).toContain('src/components/Counter.tsx');
    expect(paths).toContain('src/styles.css');
    expect(project.files.find((file) => file.path === 'src/main.tsx')?.content).toContain(
      'import "./styles.css";',
    );
    expect(project.files.find((file) => file.path === 'src/App.tsx')?.content).toContain(
      'Мой проект',
    );
  });

  it('vanilla-шаблоны стартуют с main.ts и main.js', () => {
    expect(buildTemplateProject('vanilla-ts', 'TS').files[0].path).toBe('src/main.ts');
    expect(buildTemplateProject('vanilla-js', 'JS').files[0].path).toBe('src/main.js');
  });

  it('пустые HTML и Python проекты создаются без React', () => {
    const html = buildTemplateProject('html', 'Лендинг');
    const python = buildTemplateProject('python', 'Скрипт');

    expect(html.files.map((file) => file.path)).toEqual(['index.html', 'styles.css']);
    expect(html.files[0].content).toContain('<!doctype html>');
    expect(python.files.map((file) => file.path)).toEqual(['src/main.py']);
    expect(python.files[0].content).toContain('def greet');
    expect(python.files[0].content).toContain('Скрипт');
  });

  it('вычищает опасные символы из имени', () => {
    expect(normalizeProjectName('  <script>alert(1)</script>  ')).toBe('scriptalert(1)/script');
    expect(normalizeProjectName('   ')).toBe('Мой проект');
    expect(normalizeProjectName('x'.repeat(100))).toHaveLength(60);
  });
});
