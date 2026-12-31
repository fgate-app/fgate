# Protocols and connection methods

**English** | [Русский](protocols.ru.md)

[All guides](README.md)

Choose a method for which you have a configuration or credentials. Each guide explains what to supply, how to add it and what limits apply. A listed protocol does not mean FreedomGate provides free servers or supports every engine option.

## VPNs and common proxies

- [Shadowsocks / Outline](protocol-shadowsocks.md)
- [VLESS](protocol-vless.md)
- [VMess](protocol-vmess.md)
- [Trojan](protocol-trojan.md)
- [Hysteria 2](protocol-hysteria2.md)
- [TUIC](protocol-tuic.md)
- [WireGuard](protocol-wireguard.md)
- [AmneziaWG](protocol-amneziawg.md)
- [OpenVPN](protocol-openvpn.md)
- [SOCKS5](protocol-socks5.md)
- [HTTP / HTTPS proxy](protocol-http.md)

## Other protocols

- [NaiveProxy](protocol-naiveproxy.md)
- [Snell](protocol-snell.md)
- [Sudoku](protocol-sudoku.md)
- [ShadowsocksR](protocol-shadowsocksr.md)
- [Hysteria](protocol-hysteria.md)
- [ShadowQUIC](protocol-shadowquic.md)
- [Gost Relay](protocol-gost-relay.md)
- [SSH](protocol-ssh.md)
- [Mieru](protocol-mieru.md)
- [AnyTLS](protocol-anytls.md)
- [MASQUE](protocol-masque.md)
- [TrustTunnel](protocol-trusttunnel.md)

## Virtual networks

- [Tailscale](protocol-tailscale.md)
- [ZeroTier](protocol-zerotier.md)
- [EasyTier](protocol-easytier.md)

## Transports and additional settings

- [XHTTP](protocol-xhttp.md)

## Built-in exits

These are already listed; do not add them with +. They are exit methods rather than subscription configuration formats.

- [Direct](gateway-direct.md)
- [DPI bypass](gateway-dpi-bypass.md)
- [Tor](gateway-tor.md)
- [Lantern](gateway-lantern.md)
- [Geph](gateway-geph.md)

## Put a connection to use

[Add a gateway](gateways.md) · [Subscriptions](gateway-subscriptions.md) · [Groups](gateway-groups.md) · [Your own server](vps-vpn.md)

See [configuration import](import-configurations.md) for supported file/link formats. The manual editor accepts a controlled subset; importing a whole provider configuration does not enable arbitrary local file paths, listeners or scripts.
