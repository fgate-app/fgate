# FreedomGate

[English](README.md) | **Русский**

FreedomGate помогает сохранять доступ к сайтам и приложениям **на всех устройствах домашней сети**, когда перестают работать VPN-серверы, протоколы или прямое подключение. Несколько способов выхода собраны в одном веб-интерфейсе: можно поменять маршрут, не пересобирая каждый раз всю систему.

Сервис рассчитан на домашних пользователей с базовыми навыками Linux и настройки роутера. Он работает на отдельном 64-битном Linux-устройстве или VM: транзитным шлюзом рядом с роутером, со своей Wi-Fi/проводной клиентской сетью или в обоих режимах одновременно.

> **Альфа-версия.** Не всё может работать как задумано, возможна нестабильность. Начните с одного устройства и сохраните путь возврата. Если загрузки модулей/зависимостей заблокированы, при установке может понадобиться VPN на хосте установщика.

[Попробовать демо](https://fgate-app.github.io/fgate/demo/) · [Wiki](https://github.com/fgate-app/fgate/wiki/Home-RU) · [Установка](https://github.com/fgate-app/fgate/wiki/Installation-RU)

## Что можно делать

- Выбирать выход для сайтов, IP-сетей и отдельных устройств через [правила и сервисные списки](https://github.com/fgate-app/fgate/wiki/Rules-RU).
- Объединять VPN-конфиги, [подписки и группы шлюзов](https://github.com/fgate-app/fgate/wiki/Gateways-RU); пробовать подключать заблокированный VPN через рабочий шлюз, Tor или обход DPI там, где это совместимо.
- Использовать Tor, Lantern и Geph как дополнительные пути с учётом доступности, протоколов и скорости.
- [Разворачивать свой VPN на VPS](https://github.com/fgate-app/fgate/wiki/VPS-VPN-RU) и создавать [удалённые входы](https://github.com/fgate-app/fgate/wiki/Access-Points-RU).
- Смотреть [клиентов](https://github.com/fgate-app/fgate/wiki/Clients-RU), [фактические соединения](https://github.com/fgate-app/fgate/wiki/Connections-RU), диагностировать шлюзы.
- Настраивать DNS/блокировку рекламы, зашифрованные копии конфигурации и Telegram в [настройках](https://github.com/fgate-app/fgate/wiki/Settings-RU).
- Автоматизировать шлюзы и правила через [API с токенами](https://github.com/fgate-app/fgate/wiki/API-RU).

Ядро маршрутизации — [mihomo](https://github.com/MetaCubeX/mihomo), дополненное Xray, Outline, zapret2 и другими модулями. Ни один способ не гарантирует доступ везде. Отказ VPN не означает автоматическое разрешение Direct: проверяйте резерв группы и маршрут по умолчанию. Tor и текущие интеграции Lantern/Geph передают TCP, а не произвольный UDP/QUIC.

## Интерфейс

### Архитектура сети

Связи между устройствами, правилами, группами и выходами.

![Архитектура сети](docs/images/network-map-ru.png)

### Правила маршрутизации

Подключайте списки сервисов, добавляйте адреса и выбирайте путь трафика.

![Правила доменов и IP](docs/images/service-routing-rules-ru.png)

### Шлюзы

Управляйте подписками и группами, сравнивайте выходы и диагностируйте подключения.

![Шлюзы](docs/images/gateways-ru.png)

## С чего начать

1. Проверьте [системные требования](https://github.com/fgate-app/fgate/wiki/Requirements-RU) и [установите FreedomGate](https://github.com/fgate-app/fgate/wiki/Installation-RU).
2. Пройдите [первоначальную настройку](https://github.com/fgate-app/fgate/wiki/Initial-Setup-RU).
3. Выберите рецепт сети: [MikroTik](https://github.com/fgate-app/fgate/wiki/Router-MikroTik-RU), [Keenetic](https://github.com/fgate-app/fgate/wiki/Router-Keenetic-RU) либо собственную Wi-Fi/проводную сеть FreedomGate.

Установка в LAN сама по себе не перенаправляет устройства: в FreedomGate должны попадать трафик и DNS. Инструкции, рецепты и FAQ находятся в [Wiki](https://github.com/fgate-app/fgate/wiki/Home-RU). Исходники документации доступны и в [wiki/](wiki/README.ru.md).

## Проекты и лицензия

FreedomGate использует открытые компоненты и библиотеки: [проекты, источники иконок и сторонние лицензии](https://github.com/fgate-app/fgate/wiki/Projects-RU).

Собственный код и документация FreedomGate распространяются по [MIT](LICENSE): их можно использовать, менять и распространять с сохранением авторства и лицензии. У сторонних компонентов остаются свои условия. Первоисточник: [fgate-app/fgate](https://github.com/fgate-app/fgate).
