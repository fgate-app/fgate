# AmneziaWG

**English** | [Русский](protocol-amneziawg.ru.md)

[All guides](README.md) · [Protocol catalogue](protocols.md)

AmneziaWG is a WireGuard variant with additional protocol parameters.

## Add a connection

Import the provided Amnezia configuration or compatible mihomo WireGuard settings with `amnezia-wg-option`. Preserve the client keys, addresses and all server-supplied AmneziaWG parameters.

## Compatibility

Not every Amnezia app file is AmneziaWG: it may contain another protocol. Plain WireGuard without the extra parameters does not replace an AmneziaWG server configuration. Exact parameter support depends on the engine; do not discard rejected options without understanding them.

[WireGuard](protocol-wireguard.md).

Import accepts `vpn://`, a supported Amnezia container JSON or a single-peer WireGuard-style client file. An Amnezia export with several containers must identify exactly one selected protocol (`defaultContainer`); it is not imported as several gateways. Recognized AWG version parameters are preserved, including supported v2/v3 fields. Do not substitute ordinary WireGuard when obfuscation fields are missing. [Import formats](import-configurations.md).
