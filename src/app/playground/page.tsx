'use client';

import { useState, useRef, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import { CodeSageEngine } from '@/lib/ide/engine';
import { processProject } from '@/lib/core/pipeline';
import { generateSmartPlan } from '@/lib/core/agent/plan-generator';
import { runAgent } from '@/lib/core/agent/runner';

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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
  
  const engineRef = useRef<CodeSageEngine | null>(null);
  const addLog = (text: string) => setLogs((prev) => [...prev, text]);
  const refreshFiles = () => { if (engineRef.current) setFiles(engineRef.current.getAllFiles()); };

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
      if (!engineRef.current) {
        engineRef.current = new CodeSageEngine((s) => { if (s.error) addLog(`[Err]: ${s.error}`); });
        await engineRef.current.init();
      }
      const engine = engineRef.current;
      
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
      <header className="p-3 bg-[#252526] border-b border-[#3c3c3c] flex justify-between items-center">
        <h1 className="text-xl font-bold text-white">CodeSage: Ядро + UI</h1>
        
        <div className="flex items-center gap-4">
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