'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { CodeSageEngine } from '@/lib/ide/engine';
import { processProject } from '@/lib/core/pipeline';
import { generateSmartPlan } from '@/lib/core/agent/plan-generator';
import { runAgent } from '@/lib/core/agent/runner';
import type { AgentMessage } from '@/lib/core/agent/history';
import {
  buildSnapshot,
  clearWorkspace,
  isWorkspacePath,
  loadWorkspace,
  saveWorkspace,
} from '@/lib/ide/persistence';
import {
  ensureFolderPermission,
  isFolderAccessSupported,
  loadFolderHandle,
  pickWorkspaceFolder,
  readFolder,
  saveFolderHandle,
  writeFolder,
  type DirectoryHandleLike,
} from '@/lib/ide/folder-access';
import {
  clearRemoteHistory,
  getAgentSessionId,
  loadContour,
  loadRemoteHistory,
  resetAgentSession,
  saveContour,
} from '@/lib/client/agent-session';
import {
  CONTOURS,
  DEFAULT_CONTOUR,
  getProfile,
  isContourId,
  type ContourId,
} from '@/lib/core/profiles';

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Всё, что есть в песочнице, в виде пар «путь — содержимое» для снимка и папки. */
function dumpWorkspace(engine: CodeSageEngine): Array<[string, string]> {
  return engine.getAllFiles().map((path) => [path, engine.readFileSync(path) ?? '']);
}

export default function Playground() {
  const [logs, setLogs] = useState<string[]>([]);
  const [status, setStatus] = useState('idle');
  const [files, setFiles] = useState<string[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string>('');
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  
  const [action, setAction] = useState('init_react');
  const [inputPrompt, setInputPrompt] = useState('');
  const [folderName, setFolderName] = useState<string | null>(null);
  const [memoryCount, setMemoryCount] = useState(0);
  const [facts, setFacts] = useState<string[]>([]);
  const [contour, setContour] = useState<ContourId>(DEFAULT_CONTOUR);

  const engineRef = useRef<CodeSageEngine | null>(null);
  const folderRef = useRef<DirectoryHandleLike | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const historyRef = useRef<AgentMessage[]>([]);

  const addLog = (text: string) => setLogs((prev) => [...prev, text]);
  const refreshFiles = () => { if (engineRef.current) setFiles(engineRef.current.getAllFiles()); };

  /** Один движок на страницу: восстановление снимка и работа агента идут через него. */
  const getEngine = useCallback((): CodeSageEngine => {
    if (!engineRef.current) {
      engineRef.current = new CodeSageEngine((s) => {
        if (s.error) setLogs((prev) => [...prev, `[Err]: ${s.error}`]);
      });
    }
    return engineRef.current;
  }, []);

  /** Снимок в localStorage: перезагрузка вкладки больше не стирает проект. */
  const persistWorkspace = useCallback((engine: CodeSageEngine, reason: string) => {
    const { snapshot, skipped } = buildSnapshot(dumpWorkspace(engine));
    const count = Object.keys(snapshot.files).length;
    const saved = saveWorkspace(snapshot);

    setLogs((prev) => [
      ...prev,
      saved
        ? `💾 ${reason}: ${count} файлов сохранено в браузере`
        : `⚠️ ${reason}: localStorage недоступен или переполнен (${count} файлов только в памяти)`,
      ...(skipped.length > 0 ? [`⚠️ Не вошли в снимок: ${skipped.slice(0, 5).join(', ')}`] : []),
    ]);
  }, []);

  /** Подтягивает облачную память сессии — после перезагрузки диалог продолжается. */
  const refreshMemory = useCallback(async () => {
    const sessionId = sessionIdRef.current;
    if (!sessionId) return;

    const remote = await loadRemoteHistory(sessionId);
    historyRef.current = remote.messages;
    setMemoryCount(remote.messages.length);
    setFacts(remote.facts);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const restore = async () => {
      const snapshot = loadWorkspace();
      if (snapshot) {
        const engine = getEngine();
        const entries = Object.entries(snapshot.files);
        for (const [path, content] of entries) {
          await engine.writeFile(path, content);
        }
        if (cancelled) return;

        setFiles(engine.getAllFiles());
        setLogs((prev) => [...prev, `♻️ Проект восстановлен из браузера: ${entries.length} файлов`]);
      }

      sessionIdRef.current = getAgentSessionId();
      const savedContour = loadContour();
      if (savedContour) setContour(savedContour);
      await refreshMemory();
      if (cancelled) return;

      if (historyRef.current.length > 0) {
        setLogs((prev) => [...prev, `🧠 Память сессии: ${historyRef.current.length} сообщений`]);
      }

      const handle = await loadFolderHandle();
      if (cancelled || !handle) return;

      folderRef.current = handle;
      setFolderName(handle.name);
      setLogs((prev) => [...prev, `📁 Папка «${handle.name}» помнится: доступ спросим при сохранении`]);
    };

    void restore();
    return () => { cancelled = true; };
  }, [getEngine, refreshMemory]);

  const handleOpenFolder = async () => {
    if (!isFolderAccessSupported()) {
      addLog('⚠️ Браузер не поддерживает доступ к папкам (нужен Chrome или Edge).');
      return;
    }

    const handle = await pickWorkspaceFolder();
    if (!handle) {
      addLog('Открытие папки отменено.');
      return;
    }

    if (!(await ensureFolderPermission(handle, 'readwrite'))) {
      addLog('❌ Браузер не выдал разрешение на запись в папку.');
      return;
    }

    const { files: incoming, skipped } = await readFolder(handle);
    const engine = getEngine();
    const entries = Object.entries(incoming);

    for (const [path, content] of entries) {
      await engine.writeFile(path, content);
    }

    folderRef.current = handle;
    setFolderName(handle.name);
    await saveFolderHandle(handle);
    refreshFiles();
    persistWorkspace(engine, 'Импорт папки');

    addLog(
      `📂 «${handle.name}»: загружено ${entries.length} файлов` +
        (skipped.length > 0 ? `, пропущено ${skipped.length}` : ''),
    );
  };

  const handleSaveFolder = async () => {
    const handle = folderRef.current;
    if (!handle) {
      addLog('⚠️ Сначала открой папку на компьютере.');
      return;
    }

    if (!(await ensureFolderPermission(handle, 'readwrite'))) {
      addLog('❌ Нет разрешения на запись — браузер спросит его при следующем сохранении.');
      return;
    }

    const engine = getEngine();
    const files = Object.fromEntries(
      dumpWorkspace(engine).filter(([path]) => isWorkspacePath(path)),
    );
    const { written, failed } = await writeFolder(handle, files);

    addLog(
      `💾 Записано в «${handle.name}»: ${written.length} файлов` +
        (failed.length > 0 ? `, ошибок ${failed.length}: ${failed.slice(0, 3).join(', ')}` : ''),
    );
  };

  const handleNewChat = async () => {
    const previous = sessionIdRef.current;
    sessionIdRef.current = resetAgentSession();
    historyRef.current = [];
    setMemoryCount(0);
    setFacts([]);

    if (previous) await clearRemoteHistory(previous);
    addLog('🧠 Начат новый диалог: прошлая память сессии очищена.');
  };

  const handleClearWorkspace = () => {
    clearWorkspace();
    setLogs((prev) => [...prev, '🧹 Снимок в браузере удалён (файлы в памяти вкладки остались).']);
  };

  /**
   * Смена контура — только явным действием: сервер по нему выбирает промпт и
   * список инструментов, а внутри контура кэш-префикс остаётся неизменным.
   */
  const handleContourChange = (next: string) => {
    if (!isContourId(next)) return;

    setContour(next);
    saveContour(next);
    const profile = getProfile(next);
    addLog(`🎛️ Контур «${profile.title}»: ${profile.disabledNote}`);
  };

  useEffect(() => {
    const loadFile = async () => {
      if (activeFile && engineRef.current) {
        const content = await engineRef.current.readFile(activeFile);
        if (content) setFileContent(content);
      }
    };
    loadFile();
  }, [activeFile]);

  const handleGeneratePlan = async () => {
    if (!inputPrompt.trim()) {
      addLog('⚠️ Введите задачу для генерации плана.');
      return;
    }
    addLog('--- ЗАПРОС ПЛАНА ---');
    addLog('Думаем...');
    
    try {
      const payload = { cachePrefix: 'Ты — архитектор. Составь план.', dynamicPart: '', estimatedTokens: 100 };
      const plan = await generateSmartPlan(payload, inputPrompt);
      
      addLog(`✅ План готов (${plan.length} шагов):`);
      plan.forEach((step) => addLog(`  Шаг ${step.seq}: ${step.title} — ${step.instruction}`));
    } catch (error: unknown) {
      addLog(`❌ Ошибка плана: ${toMessage(error)}`);
    }
  };

  const handleRun = async () => {
    setStatus('running');
    setLogs([]);
    setPreviewHtml(null);
    addLog('Инициализация...');

    try {
      const engine = getEngine();
      await engine.init();
      
      if (action === 'init_react') {
        addLog('Создание структуры React-проекта...');
        
        // 1. package.json
        await engine.writeFile('package.json', JSON.stringify({
          name: "codesage-app", version: "1.0.0",
          dependencies: { react: "^18.0.0", "react-dom": "^18.0.0" }
        }, null, 2));

        // 2. README.md
        await engine.writeFile('README.md', '# CodeSage Project\nСоздано автоматически.');

        // 3. index.html
        await engine.writeFile('index.html', `<!DOCTYPE html><html><body><div id="root"></div></body></html>`);

        // 4. App.tsx
        await engine.writeFile('src/App.tsx', `export default function App() {\n  return <h1 style={{color: 'blue'}}>Инициализация React!</h1>;\n}`);
        
        // 5. main.tsx (точка входа)
        await engine.writeFile('src/main.tsx', `import React from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App';\n\nconst root = createRoot(document.getElementById('root')!);\nroot.render(<App />);`);
        
        refreshFiles();
        persistWorkspace(engine, 'Новый проект');

        
        addLog('Сборка проекта (esbuild-wasm)...');
        const html = await engine.getPreviewHtml();
        if (html) {
          setPreviewHtml(html);
          addLog('✅ React-проект собран и запущен.');
        } else {
          const err = engine.getStatus().error || 'Ошибка';
          addLog(`❌ Ошибка сборки: ${err}`);
          setPreviewHtml(`<html><body style="color:red; padding:20px; font-family:monospace;"><h2>Ошибка</h2><p>${err}</p></body></html>`);
        }
        setStatus('idle');
        return;
      }

      // Логика для "Редактировать код"
      addLog('Анализ файлов...');
      const filesToAnalyze = engine.getAllFiles().map(p => ({ path: p, content: engine.readFileSync(p) || '' }));
      const analyzed = await processProject({ files: filesToAnalyze });
      if (analyzed.blocked) throw new Error('Заблокировано: ' + analyzed.blockReason);
      
      const payload = analyzed.payload!;
      addLog('Агент думает над патчем...');
      
      const agentResult = await runAgent({
        engine,
        payload,
        userMessage: inputPrompt,
        onChunk: (chunk) => addLog(`[Агент]: ${chunk}`),
        history: historyRef.current,
        sessionId: sessionIdRef.current ?? undefined,
        contour,
      });

      // Патчи применяет сам runner: файл берётся из заголовка блока (формат Cline).
      if (agentResult.applied.length > 0) {
        refreshFiles();
        for (const patch of agentResult.applied) {
          addLog(patch.ok ? `✅ Патч применён: ${patch.filePath}` : `❌ ${patch.filePath}: ${patch.error}`);
        }

        const touchedActive = agentResult.applied.some(
          (patch) => patch.ok && patch.filePath === activeFile,
        );
        if (activeFile && touchedActive) {
          setFileContent(engine.readFileSync(activeFile) ?? '');
        }
      }

      persistWorkspace(engine, 'Правки агента');
      await refreshMemory();
      addLog(`🧠 В памяти сессии ${historyRef.current.length} сообщений`);

      const html = await engine.getPreviewHtml();
      if (html) setPreviewHtml(html);

    } catch (error: unknown) {
      addLog(`[КРИТИЧЕСКАЯ ОШИБКА]: ${toMessage(error)}`);
    } finally {
      setStatus('idle');
    }
  };

  return (
    <div className="flex flex-col h-screen bg-[#1e1e1e] text-gray-300 font-sans">
      <header className="p-3 bg-[#252526] border-b border-[#3c3c3c] flex flex-wrap justify-between items-center gap-3">
        <h1 className="text-xl font-bold text-white">CodeSage: Ядро + UI</h1>
        
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-gray-400">
            🧠 память: {memoryCount} сообщ.{facts.length > 0 ? `, фактов: ${facts.length}` : ''}
          </span>

          <span className="text-xs text-gray-400">
            📁 {folderName ? `папка «${folderName}»` : 'папка не подключена'}
          </span>

          <button onClick={handleOpenFolder} className="px-3 py-1.5 bg-[#3c3c3c] hover:bg-[#4a4a4a] text-white rounded text-sm">
            Открыть папку
          </button>

          <button onClick={handleSaveFolder} className="px-3 py-1.5 bg-[#3c3c3c] hover:bg-[#4a4a4a] text-white rounded text-sm">
            Сохранить в папку
          </button>

          <button onClick={handleNewChat} className="px-3 py-1.5 bg-[#3c3c3c] hover:bg-[#4a4a4a] text-white rounded text-sm">
            Новый чат
          </button>

          <button onClick={handleClearWorkspace} className="px-3 py-1.5 bg-[#3c3c3c] hover:bg-[#4a4a4a] text-white rounded text-sm">
            Сбросить снимок
          </button>


          <select
            value={contour}
            onChange={(e) => handleContourChange(e.target.value)}
            title={getProfile(contour).disabledNote}
            aria-label="Контур агента"
            className="bg-[#3c3c3c] text-white p-2 rounded text-sm outline-none"
          >
            {CONTOURS.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.title}
              </option>
            ))}
          </select>

          <select value={action} onChange={(e) => setAction(e.target.value)} className="bg-[#3c3c3c] text-white p-2 rounded text-sm outline-none">
            <option value="init_react">Инициализация React</option>
            <option value="edit_code">Редактировать код</option>
          </select>

          {action === 'edit_code' && (
            <input type="text" placeholder="Что изменить?" value={inputPrompt} onChange={(e) => setInputPrompt(e.target.value)} className="bg-[#3c3c3c] text-white p-2 rounded text-sm w-64 outline-none" />
          )}

          <button onClick={handleGeneratePlan} disabled={status === 'running' || !inputPrompt.trim()} className="px-4 py-1.5 bg-gray-600 hover:bg-gray-500 text-white rounded disabled:opacity-50">
            Создать план
          </button>

          <button onClick={handleRun} disabled={status === 'running'} className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded disabled:opacity-50">
            {status === 'running' ? 'Работаем...' : action === 'init_react' ? 'Создать проект' : 'Запустить Агента'}
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <div className="w-64 bg-[#252526] border-r border-[#3c3c3c] flex flex-col">
          <div className="p-2 text-xs font-bold text-gray-400 uppercase">Проводник</div>
          <div className="flex-1 overflow-y-auto p-2 text-sm">
            {files.map((f) => {
              const parts = f.split('/');
              const isFile = parts[parts.length - 1].includes('.');
              const indent = (parts.length - 1) * 16;
              return (
                <div key={f} onClick={() => { if (isFile) setActiveFile(f); }} style={{ paddingLeft: `${indent}px` }} className={`py-1 cursor-pointer hover:bg-[#2a2d2e] truncate ${activeFile === f ? 'bg-[#37373d] text-white' : ''} ${isFile ? 'text-gray-300' : 'text-blue-400 font-bold'}`}>
                  {isFile ? '📄 ' : '📁 '}{parts[parts.length - 1]}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex-1 flex flex-col border-r border-[#3c3c3c]">
          {activeFile ? (
            <>
              <div className="bg-[#1e1e1e] p-2 text-sm text-blue-400">{activeFile}</div>
              <Editor height="100%" defaultLanguage="typescript" theme="vs-dark" value={fileContent} options={{ readOnly: true, minimap: { enabled: false } }} />
            </>
          ) : (
            <div className="flex items-center justify-center h-full text-gray-500">Выберите файл</div>
          )}
        </div>

        <div className="w-1/3 flex flex-col bg-white border-l border-[#3c3c3c]">
          <div className="bg-[#252526] p-2 text-xs font-bold text-gray-400 uppercase border-b border-[#3c3c3c]">Предпросмотр</div>
          {previewHtml ? (
            <iframe srcDoc={previewHtml} className="w-full flex-1 border-none" sandbox="allow-scripts" title="Preview" />
          ) : (
            <div className="flex items-center justify-center h-full text-gray-500">Здесь появится результат</div>
          )}
        </div>
      </div>

      <div className="h-64 bg-[#1e1e1e] border-t border-[#3c3c3c] flex flex-col">
        <div className="bg-[#252526] p-2 text-xs font-bold text-gray-400 uppercase border-b border-[#3c3c3c]">Логи</div>
        <div className="flex-1 overflow-y-auto p-3 font-mono text-xs whitespace-pre-wrap text-green-400">
          {logs.map((log, i) => <div key={i}>{log}</div>)}
        </div>
      </div>
    </div>
  );
}