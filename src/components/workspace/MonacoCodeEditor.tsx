"use client";

import Editor, { loader, type OnMount } from "@monaco-editor/react";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import {
  getEditorSettingsSnapshot,
  getServerEditorSettingsSnapshot,
  subscribeEditorSettings,
} from "@/lib/client/editor-settings";
import { monacoLanguageForPath } from "@/lib/client/editor-language";
import {
  EXTERNAL_DIAGNOSTIC_CODES,
  REACT_TYPE_STUB,
} from "@/lib/client/editor-diagnostics";
import { getServerThemeSnapshot, getThemeSnapshot, subscribeTheme } from "@/lib/client/theme";

let monacoConfigured = false;
let monacoDiagnosticsConfigured = false;

function configureMonaco(): void {
  if (monacoConfigured || typeof window === "undefined") return;
  // Monaco раздаётся из public/monaco/vs (scripts/sync-wasm.js): редактор
  // работает без CDN и не тянет 17 МБ в бандл Next.js.
  loader.config({ paths: { vs: "/monaco/vs" } });
  monacoConfigured = true;
}

type MonacoInstance = Parameters<OnMount>[1];

/**
 * Без node_modules ссылки на react/react-dom светились красным. Игнорируем
 * только коды «не найден модуль» и подкладываем лёгкие типы React — JSX и хуки
 * перестают ругаться, а настоящие ошибки в коде остаются видны.
 */
function configureDiagnostics(monaco: MonacoInstance): void {
  if (monacoDiagnosticsConfigured) return;
  const ts = monaco.languages.typescript;
  if (!ts) return;

  const options = {
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    allowNonTsExtensions: true,
    esModuleInterop: true,
    allowJs: true,
    skipLibCheck: true,
  };

  for (const defaults of [ts.typescriptDefaults, ts.javascriptDefaults]) {
    defaults.setCompilerOptions(options);
    defaults.setDiagnosticsOptions({
      noSemanticValidation: false,
      noSyntaxValidation: false,
      diagnosticCodesToIgnore: [...EXTERNAL_DIAGNOSTIC_CODES],
    });
    defaults.addExtraLib(REACT_TYPE_STUB, "file:///codesage/react-stub.d.ts");
  }

  monacoDiagnosticsConfigured = true;
}

interface MonacoCodeEditorProps {
  fileName: string;
  value: string;
  onChange: (value: string) => void;
  readOnly: boolean;
  /** Строка, к которой нужно перейти (F12 / результат поиска). */
  revealLine?: number | null;
  revealNonce?: number;
  onGoToDefinition?: (word: string) => void;
  onOpenProjectSearch?: () => void;
  onFormat?: () => void;
  onSave?: () => void;
}

/**
 * Monaco в обёртке воркспейса.
 *
 * Настройки читаются из `editor-settings` (шрифт, таб, перенос, minimap, тема),
 * а клавиши F12 / Ctrl+Shift+F / Shift+Alt+F / Ctrl+S отдаются наверх, чтобы
 * редактор не знал про индекс символов, поиск по проекту и сохранение.
 */
export function MonacoCodeEditor({
  fileName,
  value,
  onChange,
  readOnly,
  revealLine,
  revealNonce,
  onGoToDefinition,
  onOpenProjectSearch,
  onFormat,
  onSave,
}: MonacoCodeEditorProps) {
  configureMonaco();

  const settings = useSyncExternalStore(
    subscribeEditorSettings,
    getEditorSettingsSnapshot,
    getServerEditorSettingsSnapshot,
  );
  const pageTheme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const actionsRef = useRef({ onGoToDefinition, onOpenProjectSearch, onFormat, onSave });

  useEffect(() => {
    actionsRef.current = { onGoToDefinition, onOpenProjectSearch, onFormat, onSave };
  }, [onFormat, onGoToDefinition, onOpenProjectSearch, onSave]);

  const monacoTheme =
    settings.theme === "auto"
      ? pageTheme === "dark"
        ? "vs-dark"
        : "vs"
      : settings.theme === "dark"
        ? "vs-dark"
        : "vs";

  const options = useMemo(
    () => ({
      readOnly,
      fontSize: settings.fontSize,
      wordWrap: settings.wordWrap ? ("on" as const) : ("off" as const),
      minimap: { enabled: settings.minimap && !readOnly },
      lineNumbersMinChars: 3,
      scrollBeyondLastLine: false,
      automaticLayout: true,
      fontFamily:
        "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, \"Liberation Mono\", monospace",
      fontLigatures: true,
      padding: { top: 12, bottom: 12 },
      smoothScrolling: true,
      cursorBlinking: "smooth" as const,
      renderWhitespace: "selection" as const,
      tabSize: settings.tabSize,
      insertSpaces: true,
    }),
    [readOnly, settings.fontSize, settings.minimap, settings.tabSize, settings.wordWrap],
  );

  const syncModelOptions = useCallback(() => {
    const model = editorRef.current?.getModel();
    model?.updateOptions({ tabSize: settings.tabSize, insertSpaces: true });
  }, [settings.tabSize]);

  const handleMount: OnMount = useCallback(
    (instance, monaco) => {
      editorRef.current = instance;
      configureDiagnostics(monaco);
      syncModelOptions();

      instance.addAction({
        id: "codesage.goToDefinition",
        label: "Перейти к определению",
        keybindings: [monaco.KeyCode.F12],
        run: () => {
          const position = instance.getPosition();
          if (!position) return;
          const word = instance.getModel()?.getWordAtPosition(position)?.word;
          if (word) actionsRef.current.onGoToDefinition?.(word);
        },
      });

      instance.addAction({
        id: "codesage.projectSearch",
        label: "Поиск по проекту",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyF],
        run: () => actionsRef.current.onOpenProjectSearch?.(),
      });

      instance.addAction({
        id: "codesage.format",
        label: "Форматировать документ",
        keybindings: [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF],
        run: () => actionsRef.current.onFormat?.(),
      });

      instance.addAction({
        id: "codesage.save",
        label: "Сохранить снимок",
        keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
        run: () => actionsRef.current.onSave?.(),
      });
    },
    [syncModelOptions],
  );

  useEffect(() => {
    syncModelOptions();
  }, [fileName, syncModelOptions]);

  useEffect(() => {
    if (!revealLine || !editorRef.current) return;

    const target = revealLine;
    const focus = () => {
      const instance = editorRef.current;
      const model = instance?.getModel();
      if (!instance || !model || model.isDisposed()) return;
      const line = Math.min(Math.max(1, target), model.getLineCount());
      instance.revealLineInCenter(line);
      instance.setPosition({ lineNumber: line, column: 1 });
      instance.focus();
    };

    // После смены файла Monaco создаёт модель чуть позже эффекта.
    const frame = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(frame);
  }, [fileName, revealLine, revealNonce]);

  return (
    <div className="flex min-h-[24rem] flex-1 flex-col overflow-hidden rounded-2xl border border-border/60">
      <Editor
        height="100%"
        language={monacoLanguageForPath(fileName)}
        path={fileName}
        value={value}
        theme={monacoTheme}
        options={options}
        onChange={(next) => onChange(next ?? "")}
        onMount={handleMount}
        loading={
          <p className="p-4 font-mono text-xs text-muted-foreground">Загружаю редактор…</p>
        }
      />
    </div>
  );
}
