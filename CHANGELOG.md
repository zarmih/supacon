# Changelog

Все заметные изменения Supacon. Формат: [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/), версии по [SemVer](https://semver.org/lang/ru/).
Подробные заметки к выпускам лежат в `docs/releases/`.

## [Unreleased]

## [0.2.2] - не выпущен, тег ставит владелец

### Security
- Meta-тег Content-Security-Policy в собранном `index.html` (`src/security/csp.ts`, плагин Vite). `script-src 'self'` без `'unsafe-inline'` и `'unsafe-eval'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `connect-src 'self'`.

### Known issues
- `style-src` пока содержит `'unsafe-inline'` из-за атрибутов `style` в разметке.

## [0.2.1] - 2026-11-25

### Fixed
- Если браузер блокирует чтение локального журнала, приложение показывает понятное сообщение и предлагает повторить загрузку. После восстановления доступа открывается прежний журнал.

## [0.2.0] - 2026-11-25

### Added
- Семидневная практика: быстрый вход в паузу, восстановление прерванной паузы, журнал с фильтром по датам.
- Сигналы окончания фокуса, настройка дыхания, подсказка об истечении черновика, экспорт календаря в ICS.
- Предпросмотр импорта, защита журнала при переполненном хранилище, миграция записи предыдущей схемы.
- Офлайн-работа после первого запуска. Обновление предлагается на безопасном экране и применяется после подтверждения.

### Fixed
- Запоздалый захват Wake Lock.
- Освобождение старого AudioContext.

[Unreleased]: https://github.com/zarmih/supacon/compare/v0.2.1...HEAD
[0.2.2]: https://github.com/zarmih/supacon/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/zarmih/supacon/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/zarmih/supacon/releases/tag/v0.2.0
