# Tor

**English** | [Русский](gateway-tor.ru.md)

[All guides](README.md)

A built-in exit through the Tor network; do not add it repeatedly with +.

## Use and limitations

Enable Tor, then select it for a rule or compatible outer chain. Snowflake-only is enabled by default. Turning it off allows automatic mode to try a direct Tor connection first. This exit carries TCP, not UDP or QUIC. Some sites restrict Tor exits.

## Management

Built-in exits cannot be deleted or selected for bulk actions. Direct cannot be disabled; other exits can be toggled individually. Its presence does not mean the provider connection is working. [Rules](rules.md) · [Diagnostics](gateway-diagnostics.md) · [Other methods](protocols.md)
