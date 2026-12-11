#!/bin/bash
echo "=== Подготовка окружения для десктопной версии CodeSage ==="

# Проверяем наличие Rust (нужен для Tauri)
if ! command -v cargo &> /dev/null; then
    echo "Устанавливаем Rust через зеркало..."
    export RUSTUP_DIST_SERVER=https://mirrors.tuna.tsinghua.edu.cn/rustup
    export RUSTUP_UPDATE_ROOT=https://mirrors.tuna.tsinghua.edu.cn/rustup/rustup
    curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
    source $HOME/.cargo/env
fi

echo "Скачиваем Node.js для встраивания в десктоп..."
node scripts/download-node-mirror.js

echo "✅ Окружение готово. Теперь можно запускать 'npm run tauri build'"