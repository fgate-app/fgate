# DPI bypass

**English** | [Русский](gateway-dpi-bypass.ru.md)

[All guides](README.md)

Local traffic processing using zapret2, without an external VPN server.

## Use and limitations

Select this exit in a rule, enable the gateway and test the service. Use strategy diagnostics for difficult cases. Results depend on the network and protocol; the provider IP remains visible and an IP-blocked server is not guaranteed to work.

## Management

Built-in exits cannot be deleted or selected for bulk actions. Direct cannot be disabled; other exits can be toggled individually. Its presence does not mean the provider connection is working. [Rules](rules.md) · [Diagnostics](gateway-diagnostics.md) · [Other methods](protocols.md)
