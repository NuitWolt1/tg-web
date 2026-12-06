# tg-web — личный веб-клиент Telegram

Работает целиком в браузере (GramJS, MTProto через WebSocket). Сервера нет:
сессия хранится в localStorage твоего браузера и никуда не отправляется.

## Запуск
    npm install
    npm run dev

## Деплой на Vercel
1. Залей папку в GitHub-репозиторий.
2. Vercel → Add New Project → импортируй репозиторий (Framework: Vite, остальное по умолчанию).
3. Открой сайт, введи api_id / api_hash (https://my.telegram.org/apps), номер, код.

Переменные окружения не нужны.
