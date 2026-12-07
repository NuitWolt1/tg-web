# tg-web: личный веб-клиент Telegram (без сервера)

Всё работает в браузере (GramJS, MTProto через WebSocket). Сессия и архив лежат только в localStorage.

## Запуск
    npm install
    npm run dev

## Деплой на Vercel
Залей репозиторий в GitHub, импортируй в Vercel (Framework: Vite). Переменные окружения не нужны.
Открой сайт, введи api_id/api_hash (https://my.telegram.org/apps), номер и код.

## iPhone
Safari → Поделиться → «На экран Домой», дальше открывай с иконки.
