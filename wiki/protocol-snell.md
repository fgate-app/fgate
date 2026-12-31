# Snell

**English** | [Русский](protocol-snell.ru.md)

[All guides](README.md) · [Protocol catalogue](protocols.md)

## Add a connection and choose a version

Import the provider's mihomo YAML/JSON or select **Manual → Snell**. The same configurations can arrive in subscriptions and be used in rules, groups and backups. Provider-specific share-link formats and automatic server deployment are not offered for this protocol.

For **Snell v6**, choose version 6, enter the PSK and, if supplied, the user key. New manual Snell connections default to v6; existing connections retain their version, including the old implicit default. The PSK must contain 12–255 UTF-8 bytes; the optional user key is at most 255 bytes. Advanced JSON holds `mode` and other supported options. Keep `mode: default` unless the server requires otherwise; `unsafe-raw` disables encryption. The older simple-obfs HTTP/TLS modes cannot be used with v6.

Snell v6 requires mihomo 1.19.36 or later. Existing connections keep their version; coordinate client and server upgrades.

## Next steps

[Choose a route](rules.md) · [Add to a group](gateway-groups.md) · [Diagnose the gateway](gateway-diagnostics.md)
