# WireGuard

**English** | [Русский](protocol-wireguard.ru.md)

[All guides](README.md) · [Protocol catalogue](protocols.md)

Connect FreedomGate to a WireGuard VPN.

## Add a connection

Provide server and port, the client private key, server public key and interface address. Preshared key, AllowedIPs and peers may also be needed.

## Settings and limitations

Use the keys and addresses assigned to this client. Unsupported external files and configuration commands are not executed. AmneziaWG has a separate guide.

[AmneziaWG](protocol-amneziawg.md).

## Next steps

[Choose a route](rules.md) · [Add to a group](gateway-groups.md) · [Diagnose the gateway](gateway-diagnostics.md)

A `.conf` import accepts one peer. Its `DNS` field does not replace the system-wide resolver configuration; configure client DNS in [DNS settings](dns.md). Multi-peer native mihomo records are a separate supported configuration format, not a multi-peer `.conf` import.
