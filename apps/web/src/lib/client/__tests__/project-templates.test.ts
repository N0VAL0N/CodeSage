import { describe, expect, it } from 'vitest';

import {
  PROJECT_TEMPLATES,
  STARTER_STYLES,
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

  it('шаблон «Лендинг» стартует с готовой дизайн-системой и секциями', () => {
    const project = buildTemplateProject('landing', 'Алексия');
    const paths = project.files.map((file) => file.path);
    const app = project.files.find((file) => file.path === 'src/App.tsx')?.content ?? '';
    const styles = project.files.find((file) => file.path === 'src/styles.css')?.content ?? '';

    expect(paths).toEqual(['src/main.tsx', 'src/styles.css', 'src/App.tsx']);
    expect(project.files.find((file) => file.path === 'src/main.tsx')?.content).toContain(
      'import "./styles.css";',
    );
    expect(app).toContain('Алексия');
    expect(app).toContain('className="hero"');
    expect(app).toContain('className="hero-visual"');
    expect(app).toContain('<details');
    expect(styles).toContain(STARTER_STYLES);
    expect(styles).toContain('.orb');
    expect(styles).toContain('prefers-reduced-motion');
  });

  it('стартовые стили задают токены, адаптивную сетку и тёмную тему', () => {
    expect(STARTER_STYLES).toContain('--accent:');
    expect(STARTER_STYLES).toContain('--container:');
    expect(STARTER_STYLES).toContain('repeat(auto-fit, minmax(240px, 1fr))');
    expect(STARTER_STYLES).toContain('prefers-color-scheme: dark');
    expect(STARTER_STYLES).toContain('prefers-reduced-motion: reduce');
    expect(STARTER_STYLES).toContain('radial-gradient(circle, var(--accent-soft)');
  });

  it('пустые HTML и Python проекты создаются без React', () => {
    const html = buildTemplateProject('html', 'Лендинг');
    const python = buildTemplateProject('python', 'Скрипт');

    expect(html.files.map((file) => file.path)).toEqual(['index.html', 'styles.css']);
    expect(html.files[0].content).toContain('<!doctype html>');
    expect(html.files[0].content).toContain('class="hero"');
    expect(html.files[1].content).toBe(STARTER_STYLES);
    expect(python.files.map((file) => file.path)).toEqual(['src/main.py']);
    expect(python.files[0].content).toContain('def greet');
    expect(python.files[0].content).toContain('Скрипт');
  });

  it('вычищает опасные символы из имени', () => {
    expect(normalizeProjectName('  <script>alert(1)</script>  ')).toBe('scriptalert(1)/script');
    expect(normalizeProjectName('   ')).toBe('Мой проект');
    expect(normalizeProjectName('x'.repeat(100))).toHaveLength(60);
  });

  it('«Пустой» шаблон — только README с именем проекта', () => {
    const project = buildTemplateProject('empty', 'Чистый лист');

    expect(project.files.map((file) => file.path)).toEqual(['README.md']);
    expect(project.files[0].content).toContain('Чистый лист');
  });

  it('ТГ-бот: chat содержит grammY, тесты и CI-пайплайн', () => {
    const project = buildTemplateProject('tg-bot-chat', 'Бот-эхо');
    const byPath = new Map(project.files.map((file) => [file.path, file.content]));

    expect([...byPath.keys()]).toEqual(
      expect.arrayContaining([
        'package.json',
        'src/bot.js',
        'src/reply.js',
        'test/reply.test.js',
        '.github/workflows/ci.yml',
      ]),
    );
    expect(byPath.get('package.json')).toContain('grammy');
    expect(byPath.get('src/bot.js')).toContain('BOT_TOKEN');
    expect(byPath.get('src/reply.js')).toContain('export function buildReply');
    // Имя проекта экранируется: кавычка не должна ломать сгенерированный JS.
    const quoted = buildTemplateProject('tg-bot-chat', 'Бот "кавычки"');
    const reply = quoted.files.find((file) => file.path === 'src/reply.js')?.content ?? '';
    expect(reply).toContain('\\"кавычки\\"');
    expect(byPath.get('.github/workflows/ci.yml')).toContain('npm test');
  });

  it('ТГ-бот: мини-приложение подключает SDK Telegram и публикуется на Pages', () => {
    const project = buildTemplateProject('tg-bot-app', 'Мини-апп');
    const byPath = new Map(project.files.map((file) => [file.path, file.content]));

    expect(byPath.get('index.html')).toContain('telegram-web-app.js');
    expect(byPath.get('src/app.js')).toContain('Telegram.WebApp');
    expect(byPath.get('styles.css')).toContain(STARTER_STYLES);
    expect(byPath.get('.github/workflows/pages.yml')).toContain('actions/deploy-pages');
    // `${{ … }}` в YAML — не интерполяция шаблона, а текст для GitHub Actions.
    expect(byPath.get('.github/workflows/pages.yml')).toContain('${{ steps.deployment.outputs.page_url }}');
  });

  it('APK-шаблон готовит Capacitor-обёртку и сборку в GitHub Actions', () => {
    const project = buildTemplateProject('apk', 'Моё приложение');
    const byPath = new Map(project.files.map((file) => [file.path, file.content]));

    expect([...byPath.keys()]).toEqual(
      expect.arrayContaining([
        'www/index.html',
        'www/styles.css',
        'www/app.js',
        'capacitor.config.json',
        'package.json',
        '.github/workflows/android.yml',
      ]),
    );

    const config = JSON.parse(byPath.get('capacitor.config.json') ?? '{}') as {
      appName?: string;
      webDir?: string;
    };
    expect(config.webDir).toBe('www');
    expect(config.appName).toBe('Моё приложение');

    const workflow = byPath.get('.github/workflows/android.yml') ?? '';
    expect(workflow).toContain('npx cap add android');
    expect(workflow).toContain('./gradlew assembleDebug');
    expect(workflow).toContain('actions/upload-artifact');
    expect(byPath.get('package.json')).toContain('@capacitor/android');
  });
});
