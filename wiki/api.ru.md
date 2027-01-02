# Публичный API

[English](api.md) | **Русский**

[Все руководства](README.ru.md)

Публичный API нужен для автоматизации: чтения состояния, управления шлюзами, группами, подписками и правилами. Базовый путь версии — `/api/v1`. Это отдельный контракт, а не внутренние запросы браузера `/api/...`.

`POST /gateways` принимает VGC версии 1 в поле `value`: `vgc://…` либо HTTP(S)-обёртку. Несколько подключений возвращаются в `data.profiles`. Поддерживаются WireGuard, Shadowsocks и VLESS; Cloak не поддерживается. Ссылка VGC в URL подписки отклоняется — это сохранённый набор, а не обновляемый источник. [Форматы импорта](import-configurations.ru.md).

## Создать токен

1. Откройте **Настройки → API** и нажмите **+**.
2. Укажите понятное имя, срок действия (по умолчанию 30 дней, максимум 365) и права.
3. Создайте токен и сразу скопируйте: повторно секрет не показывается.
4. Когда доступ больше не нужен, отзовите токен через меню строки.

| Право | Назначение |
| --- | --- |
| `read` | Чтение состояния, готовности, шлюзов, групп, правил, клиентов, DNS и контракта; доступ к подпискам дополнительно ограничен текущими правами создателя на шлюзы. |
| `gateways:write` | Управление шлюзами, группами и подписками. |
| `rules:write` | Управление правилами маршрутизации. |
| `clients:write` | Массовое снятие закрепления IP локальных клиентов. |
| `dns:write` | Сохранение списков DNS-резолверов. |

Права независимы: запись не выдаёт `read` автоматически. Администратор может назначать все права, оператор — чтение/шлюзы, наблюдатель — чтение. Продолжают действовать текущие права аккаунта и разделов. Отключение аккаунта, истечение срока или отзыв закрывают доступ. Токены API не входят в экспорт конфигурации; восстановление делает их недействительными.

## Первый запрос без изменения настроек

Пример для Bash запрашивает токен без сохранения в истории команд. Замените адрес своим. HTTP подходит только для доверенного локального пути; через недоверенную сеть используйте HTTPS или SSH-туннель.

```bash
FG_BASE='http://fgate.home'
read -r -s -p 'API token: ' FG_API_TOKEN
printf '\n'
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $FG_API_TOKEN" \
  "$FG_BASE/api/v1/health"
# После завершения работы с примерами:
# unset FG_API_TOKEN
```

Пример успешного ответа готовности:

```json
{"data":{"ready":true}}
```

С тем же заголовком запросите `GET /state`, `/gateways`, `/groups` и `/rules`, чтобы увидеть состояние и получить ID. `/state` — сводка дашборда, а не резервная копия конфигурации.

## Пример: сменить маршрут правила

Этот запрос меняет настройки. Получите реальные ID правила и группы запросами чтения; токену нужен `rules:write` (и `read` для поиска). Для возврата сохраните прежний `routeId`.

```bash
FG_RULE_ID='REPLACE_WITH_RULE_ID'
FG_GROUP_ID='REPLACE_WITH_GROUP_ID'
curl --fail-with-body --silent --show-error \
  -X PUT -H "Authorization: Bearer $FG_API_TOKEN" \
  -H 'Content-Type: application/json' \
  --data "{\"routeId\":\"$FG_GROUP_ID\"}" \
  "$FG_BASE/api/v1/rules/groups/$FG_RULE_ID"
```

Изменяющий запрос возвращает `data` и `operation`. Успешный HTTP-ответ означает принятие запроса, а не обязательно завершение применения к работающему движку. Если `operation.state` равен `pending`, запрашивайте:

```bash
FG_OPERATION_ID='REPLACE_WITH_OPERATION_ID'
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $FG_API_TOKEN" \
  "$FG_BASE/api/v1/operations/$FG_OPERATION_ID"
unset FG_API_TOKEN
```

Ответ операции содержит `{id, state, createdAt}` внутри `data`. Дождитесь `completed`, отдельно обрабатывайте `failed` и `interrupted`. Операции доступны только выпустившему их токену семь дней. Перезапуск прерывает ожидающие операции. Перед повтором перечитайте состояние: ключей идемпотентности и гарантированных автоматических повторов нет. Не повторяйте создание вслепую.

## Рецепт подписки

Отправьте `POST /subscriptions/preview` с `name`, `url` и при необходимости `intervalHours`/`enabled`. Загрузка сначала идёт напрямую, при отказе — через доступные шлюзы. Ответ содержит временный `token` предпросмотра, `records` и ключи выбранных записей. Сохраните через `POST /subscriptions`, передав этот токен и свои ключи `selected`. Предпросмотр действует пять минут; его токен не заменяет авторизацию.

`/subscriptions/{id}/refresh` обновляет существующую подписку сейчас. `/settings` меняет настройки и состояния записей. Смена URL требует свежего предпросмотра, отключение используемых конфигов — явных ID `confirmDisable`. Не публикуйте URL провайдера с секретом подписки.

## Справочник запросов

Все пути ниже относительны `/api/v1`. Поля запросов и схемы ответов — в [контракте OpenAPI](../server/public-api.openapi.json). Авторизованный `GET /openapi.json` тоже возвращает контракт внутри `data`: извлеките это поле перед загрузкой в OpenAPI-инструмент.

| Метод и путь | Право |
| --- | --- |
| `GET /health` | `read` |
| `GET /state` | `read` |
| `GET /gateways` | `read` |
| `POST /gateways` | `gateways:write` |
| `PUT /gateways/{id}` | `gateways:write` |
| `DELETE /gateways/{id}` | `gateways:write` |
| `GET /groups` | `read` |
| `POST /groups` | `gateways:write` |
| `PUT /groups/{id}` | `gateways:write` |
| `DELETE /groups/{id}` | `gateways:write` |
| `GET /subscriptions` | `read` |
| `POST /subscriptions` | `gateways:write` |
| `POST /subscriptions/preview` | `gateways:write` |
| `GET /subscriptions/{id}` | `read` |
| `PUT /subscriptions/{id}` | `gateways:write` |
| `DELETE /subscriptions/{id}` | `gateways:write` |
| `PUT /subscriptions/{id}/settings` | `gateways:write` |
| `POST /subscriptions/{id}/refresh` | `gateways:write` |
| `GET /rules` | `read` |
| `POST /rules/groups` | `rules:write` |
| `PUT /rules/groups/{id}` | `rules:write` |
| `DELETE /rules/groups/{id}` | `rules:write` |
| `PUT /rules/groups/{id}/enabled` | `rules:write` |
| `POST /rules/devices` | `rules:write` |
| `PUT /rules/devices/{id}` | `rules:write` |
| `DELETE /rules/devices/{id}` | `rules:write` |
| `PUT /rules/devices/{id}/enabled` | `rules:write` |
| `POST /rules/locals` | `rules:write` |
| `PUT /rules/locals/{id}` | `rules:write` |
| `DELETE /rules/locals/{id}` | `rules:write` |
| `PUT /rules/locals/{id}/enabled` | `rules:write` |
| `POST /rules/groups/{id}/move` | `rules:write` |
| `GET /operations/{id}` | `исходный токен` |
| `GET /openapi.json` | `read` |
| `POST /gateways/bulk` | `gateways:write` |
| `POST /groups/bulk` | `gateways:write` |
| `POST /subscriptions/bulk` | `gateways:write` |
| `POST /rules/groups/bulk` | `rules:write` |
| `POST /rules/devices/bulk` | `rules:write` |
| `POST /rules/locals/bulk` | `rules:write` |
| `POST /clients/bulk` | `clients:write` |
| `GET /clients` | `read` |
| `GET /dns` | `read` |
| `PUT /dns/resolvers` | `dns:write` |

`groups` внутри `/rules` означает группы доменных/IP-правил, а `/groups` — группы шлюзов. Встроенную Auto удалить нельзя. `block` — действие блокировки для подходящих правил; для реальных шлюзов/групп используйте ID из API, а не отображаемое имя.

## Ошибки и ограничения интеграции

Формат ошибки: `{"error":{"code":"forbidden","message":"..."}}`. Обрабатывайте HTTP-статус и `error.code`, не перевод сообщения.

| HTTP | Код | Что проверить |
| --- | --- | --- |
| 400 | `invalid_request` | Тело, неподдерживаемые query-параметры или неверные поля. |
| 401 | `unauthorized` | Отсутствующий, просроченный, отозванный или неверный Bearer-токен. |
| 403 | `forbidden` | Права токена/аккаунта/раздела, допустимый Host/Origin. |
| 404 | `not_found` | Путь/ID, чужая или устаревшая операция. |
| 409 | `conflict` | Занятая операция, используемый объект или требуемое подтверждение. |
| 413 / 415 | `request_too_large` / `unsupported_media_type` | Размер или Content-Type. |
| 429 / 503 | `rate_limited` / `unavailable` | Временный лимит/неготовность: подождать и перечитать состояние. |
| Другой отказ | `operation_failed` | Общий отказ: изучить системный журнал. |

Передавайте секрет только заголовком `Authorization: Bearer ...`. Cookie и CSRF не являются авторизацией API. Query-параметры, в том числе токен в URL, запрещены. API не включает CORS, не открывает firewall и не отменяет локальную проверку Host. Не сохраняйте подробные трассировки запросов с секретами в общедоступных логах.

Версия 1 **не предоставляет** управление пользователями/паролями, сетевые изменения, backup/restore, выключение системы и обновление модулей. Используйте интерфейс. В v1 могут добавляться поля ответа; несовместимые изменения требуют новой версии URL.


## Массовые действия и DNS

Массовые методы принимают `{"ids":["ID"],"action":"disable"}`. Действия: `enable`, `disable`, `delete`; для шлюзов из подписок и подписок также `refresh`, для клиентов только `unpin`. Максимум 1000 уникальных ID. Проверяйте массивы `data.succeeded` и `data.failed`: обновление нескольких подписок может завершиться частично. Ошибки отдельных элементов обезличены. Встроенные шлюзы не выбираются; Auto и системное имя `fgate.home` нельзя удалить. Удаление подписки оставляет её шлюзы. Запрос DELETE или bulk delete является явным подтверждением со стороны API-клиента.

Для снятия закрепления получите `bulkId` из `GET /clients`. Он равен `null` у незакреплённых, транзитных и удалённых клиентов. Требуется отдельное право `clients:write`. Для DNS требуется `dns:write`: `PUT /dns/resolvers` принимает, например, `{"list":"fallback","entries":[{"url":"tls://dns.quad9.net","via":""}]}`. Поддерживаются `nameservers`, `fallback`, `defaultNameservers`, `proxyServerNameservers`; bootstrap-список принимает строки IP. Сохраняется только указанный список, остальные настройки остаются прежними. Одинаковые списки не применяются повторно, вручную остановленные службы не запускаются.

Новые права выдаются только новым токенам при явном выборе. Существующие токены и формат запросов сохраняют прежние возможности. Интервалы подписок: 1, 3, 6, 12, 24 часа. Refresh возвращает `changed`: при `false` маршрутизация не применяется повторно. `fgate.home` имеет автоматический адрес для собственной и транзитной сети; его можно отключить через `/rules/locals/{id}/enabled`.

## Вопросы и ответы

**Можно передать пароль панели вместо токена?** Нет. Публичная v1 требует Bearer-токен. Создание/отзыв выполняются в интерфейсе.

**После восстановления копии останется тот же токен автоматизации?** Нет. Выпустите новый и обновите клиент.

**Можно автоматически повторять POST после таймаута?** Сначала перечитайте объекты и операцию, если доступна. Таймаут не доказывает, что создание не произошло; возможны дубли.
