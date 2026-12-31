# Settings

**English** | [Русский](settings.ru.md)

[All guides](README.md)

Choose what you want to configure. Account permissions determine available tabs and actions; **?** beside a field explains its purpose.

## System

[Backups and maintenance](maintenance.md) — backups, moving configuration, the wizard and reset.

## Network

[Network settings](network-settings.md) — own network, transit and applying settings.

## DNS

[DNS and filtering](dns.md) — resolvers, filtering and local name resolution.

## Modules and libraries

[Modules and updates](modules.md) — versions, sources, updates and rollback.

## API

Use the token table's **+** to create a named, expiring token with the minimum scopes. Copy it immediately: it is shown once. The row menu revokes access. See the [API guide](api.md) for requests, operation tracking and errors.

## Telegram

[Telegram notifications](telegram.md) — notification recipients and events.

## Appearance

[Appearance and language](appearance.md) — language, theme and display preferences.

## Users

[Users and access](users.md) — accounts, roles, passwords and permissions.

## Logs

[System logs](logs.md) — action history, errors and log export.

## FAQ

**Does backup restore install the old OS or module binaries?** No. It restores application configuration; verify installed components and network interfaces separately.

**Will a disabled service always restart itself?** Explicit disable/stop actions are respected by the service recovery design. Do not use a process kill as a normal disable action.

**Do other users have separate private gateway lists?** No. Roles/section permissions limit access to shared system data.
