# Lantern

**English** | [Русский](gateway-lantern.ru.md)

[All guides](README.md)

A built-in exit through Lantern’s external proxies.

## Use and limitations

Enable Lantern and wait for its connection result, then use it in rules or a supported chain. The integration uses external proxies without direct user-traffic routing. Lantern infrastructure must be reachable; this is a TCP path, not a general UDP/QUIC exit.

## Management

Built-in exits cannot be deleted or selected for bulk actions. Direct cannot be disabled; other exits can be toggled individually. Its presence does not mean the provider connection is working. [Rules](rules.md) · [Diagnostics](gateway-diagnostics.md) · [Other methods](protocols.md)
