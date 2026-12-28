//! Десктопная оболочка CodeSage.
//!
//! Зачем она: браузерная песочница умеет только `esbuild-wasm`, поэтому
//! настоящий гейт (`tsc`, `vitest`, `next build`) и полный доступ к диску
//! доступны лишь вне вкладки. В dev окно открывает `pnpm dev` (Next на
//! `localhost:3000`), в сборке оболочка сама поднимает standalone-сервер того
//! же веб-приложения на `127.0.0.1:3100` — статикой оно не отдаётся, у него
//! серверные роуты (`/api/*`).
//!
//! Как устроена сборка (см. `apps/desktop/README.md`):
//! - `apps/desktop/scripts/build-web.mjs` собирает веб в режиме standalone и
//!   кладёт его в `src-tauri/resources/web`, а Node для сайдкара — в
//!   `src-tauri/resources/node`;
//! - окно создаётся здесь, а не в `tauri.conf.json`: так оно открывается
//!   только после того, как сервер начал принимать соединения;
//! - в dev сайдкар не запускается — сервер поднимает `beforeDevCommand`.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::File;
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// Порт локального сервера в собранном приложении (совпадает с `frontendDist`).
const SERVER_PORT: u16 = 3100;
/// Адрес, который открывает окно в сборке.
const SERVER_URL: &str = "http://127.0.0.1:3100";
/// Адрес dev-сервера (совпадает с `devUrl` и `beforeDevCommand`).
const DEV_URL: &str = "http://localhost:3000";

/// Метка окна: по ней же выдаётся `capabilities/default.json`.
const WINDOW_LABEL: &str = "main";
const WINDOW_TITLE: &str = "CodeSage";
const WINDOW_WIDTH: f64 = 1440.0;
const WINDOW_HEIGHT: f64 = 900.0;
const WINDOW_MIN_WIDTH: f64 = 1024.0;
const WINDOW_MIN_HEIGHT: f64 = 700.0;

/// Сколько ждём, пока сервер начнёт принимать соединения (холодный старт).
const SERVER_START_TIMEOUT: Duration = Duration::from_secs(45);
/// Как часто проверяем порт сайдкара.
const SERVER_POLL_INTERVAL: Duration = Duration::from_millis(150);
/// Таймаут одной проверки порта.
const SERVER_CONNECT_TIMEOUT: Duration = Duration::from_millis(300);

/// Имя бинарника Node в ресурсах.
const NODE_BINARY: &str = if cfg!(windows) { "node.exe" } else { "node" };
/// Папка Node в ресурсах (её готовит `scripts/build-web.mjs`).
const NODE_RESOURCE_DIR: &str = "node";
/// Папка веб-приложения в ресурсах.
const WEB_RESOURCE_DIR: &str = "web";
/// Точка входа standalone-сервера Next.
const WEB_ENTRY: &str = "server.js";

/// Дочерний процесс сервера: его надо погасить вместе с окном.
struct ServerProcess(Mutex<Option<Child>>);

fn server_address() -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], SERVER_PORT))
}

/// Порт слушает кто-то живой (`TcpStream`, а не HTTP: ручка сервера нам не нужна).
fn server_ready() -> bool {
    TcpStream::connect_timeout(&server_address(), SERVER_CONNECT_TIMEOUT).is_ok()
}

/// Непустое значение переменной окружения как путь.
fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var(name)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// Node для сайдкара: `CODESAGE_NODE` → ресурс `node/` → `node` из PATH.
fn resolve_node(resource_dir: &Path) -> PathBuf {
    if let Some(path) = env_path("CODESAGE_NODE") {
        return path;
    }
    let bundled = resource_dir.join(NODE_RESOURCE_DIR).join(NODE_BINARY);
    if bundled.is_file() {
        return bundled;
    }
    PathBuf::from(NODE_BINARY)
}

/// Папка с `server.js`: `CODESAGE_WEB_DIR` → `resources/web/apps/web` (корень
/// трассировки — корень монорепо) → `resources/web`.
fn resolve_web_dir(resource_dir: &Path) -> PathBuf {
    if let Some(path) = env_path("CODESAGE_WEB_DIR") {
        return path;
    }
    let nested = resource_dir.join(WEB_RESOURCE_DIR).join("apps").join("web");
    if nested.join(WEB_ENTRY).is_file() {
        return nested;
    }
    resource_dir.join(WEB_RESOURCE_DIR)
}

/// Лог сайдкара: без консоли (`windows_subsystem`) это единственный след ошибок.
fn server_log_file(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_log_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("server.log"))
}

/// Ждём готовности порта: окно не должно открываться на «connection refused».
fn wait_for_server() -> bool {
    let deadline = Instant::now() + SERVER_START_TIMEOUT;
    while Instant::now() < deadline {
        if server_ready() {
            return true;
        }
        std::thread::sleep(SERVER_POLL_INTERVAL);
    }
    false
}

fn shutdown_server(handle: &AppHandle) {
    if let Some(state) = handle.try_state::<ServerProcess>() {
        if let Ok(mut guard) = state.0.lock() {
            if let Some(child) = guard.as_mut() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}

/// Сборка: поднимаем standalone-сервер из ресурсов и ждём готовности порта.
fn start_app_server(app: &AppHandle) -> Option<Child> {
    // Второй экземпляр приложения не должен падать на занятом порту: если он уже
    // слушает, просто открываем окно на него.
    if server_ready() {
        println!("[CodeSage] Порт {SERVER_PORT} уже слушает — используем запущенный сервер.");
        return None;
    }

    let resource_dir = app.path().resource_dir().unwrap_or_else(|_| PathBuf::from("."));
    let node = resolve_node(&resource_dir);
    let web_dir = resolve_web_dir(&resource_dir);

    println!(
        "[CodeSage] Сервер: {} {WEB_ENTRY} в {}",
        node.display(),
        web_dir.display()
    );

    let mut command = Command::new(&node);
    command
        .arg(WEB_ENTRY)
        .current_dir(&web_dir)
        .env("PORT", SERVER_PORT.to_string())
        .env("HOSTNAME", "127.0.0.1")
        .env("NODE_ENV", "production");

    // Вывод сервера не теряем: без консоли он уйдёт в лог-файл.
    let log_path = server_log_file(app);
    if let Some(path) = log_path.as_deref() {
        println!("[CodeSage] Лог сервера: {}", path.display());
    }
    match log_path.as_ref().and_then(|path| File::create(path).ok()) {
        Some(file) => {
            let stderr = file.try_clone().ok();
            command.stdout(Stdio::from(file));
            if let Some(stderr) = stderr {
                command.stderr(Stdio::from(stderr));
            }
        }
        None => {
            command.stdout(Stdio::null()).stderr(Stdio::null());
        }
    }

    let child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            eprintln!("[CodeSage] Не удалось запустить сервер ({}): {error}", node.display());
            return None;
        }
    };

    if !wait_for_server() {
        eprintln!(
            "[CodeSage] Сервер не ответил на {SERVER_URL} за {} с — окно откроется, но страница не загрузится.",
            SERVER_START_TIMEOUT.as_secs()
        );
    }

    Some(child)
}

fn main() {
    let app = tauri::Builder::default()
        .setup(|app| {
            // В dev сервер поднимает `beforeDevCommand` (`pnpm --dir ../web run dev`);
            // в сборке — сайдкар рядом с окном.
            let child = if cfg!(debug_assertions) {
                None
            } else {
                start_app_server(app.handle())
            };
            app.manage(ServerProcess(Mutex::new(child)));

            // Окно создаём здесь, а не в `tauri.conf.json`: так оно открывается
            // только после старта сервера и не мигает ошибкой соединения.
            let url = if cfg!(debug_assertions) { DEV_URL } else { SERVER_URL };
            WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::External(url.parse()?))
                .title(WINDOW_TITLE)
                .inner_size(WINDOW_WIDTH, WINDOW_HEIGHT)
                .min_inner_size(WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT)
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("не удалось собрать окно CodeSage");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            shutdown_server(handle);
        }
    });
}


