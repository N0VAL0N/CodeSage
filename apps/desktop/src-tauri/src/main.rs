//! Десктопная оболочка CodeSage.
//!
//! Зачем она: браузерная песочница умеет только `esbuild-wasm`, поэтому
//! настоящий гейт (`tsc`, `vitest`, `next build`) и полный доступ к диску
//! доступны лишь вне вкладки. В dev окно открывает `pnpm dev` (Next на
//! `localhost:3000`), в сборке оболочка сама поднимает `next start` из
//! Node-сайдкара на `127.0.0.1:3100` — статикой это приложение не отдаётся,
//! у него серверные роуты (`/api/*`).
//!
//! Каркас не собирался: пути к Node и `.next` зависят от платформы и способа
//! упаковки, это первая задача при реальной сборке (см. `apps/desktop/README.md`).

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::{Child, Command};
use std::sync::Mutex;

use tauri::{Manager, RunEvent};

/// Порт локального Next-сервера в собранном приложении (совпадает с `frontendDist`).
const SERVER_PORT: &str = "3100";
/// Адрес, который открывает окно в сборке.
const SERVER_URL: &str = "http://127.0.0.1:3100";

/// Дочерний процесс `next start`: его надо погасить вместе с окном.
struct ServerProcess(Mutex<Option<Child>>);

/// Запуск локального сервера приложения.
///
/// `CODESAGE_NODE` переопределяет путь к Node (по умолчанию ищем `node` в PATH,
/// а архив из `download-node-mirror.js` кладём рядом при упаковке).
fn start_app_server() -> Option<Child> {
    let node = std::env::var("CODESAGE_NODE").unwrap_or_else(|_| "node".to_string());
    println!("[CodeSage] Локальный сервер: {SERVER_URL}");
    let web_dir = std::env::var("CODESAGE_WEB_DIR").unwrap_or_else(|_| "web".to_string());

    match Command::new(node)
        .args(["node_modules/next/dist/bin/next", "start", "-p", SERVER_PORT])
        .current_dir(&web_dir)
        .spawn()
    {
        Ok(child) => Some(child),
        Err(error) => {
            eprintln!("[CodeSage] Не удалось запустить локальный сервер: {error}");
            None
        }
    }
}

fn main() {
    let app = tauri::Builder::default()
        .setup(|app| {
            // В dev сервер поднимает `beforeDevCommand`; в сборке — сайдкар.
            let child = if cfg!(debug_assertions) {
                None
            } else {
                start_app_server()
            };
            app.manage(ServerProcess(Mutex::new(child)));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("не удалось собрать окно CodeSage");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<ServerProcess>() {
                if let Ok(mut guard) = state.0.lock() {
                    if let Some(child) = guard.as_mut() {
                        let _ = child.kill();
                    }
                }
            }
        }
    });
}
