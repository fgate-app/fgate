# FreedomGate

**English** | [Русский](README.ru.md)

FreedomGate helps keep websites and apps accessible on **all devices in your home network** when VPN servers, protocols or direct connections stop working. It combines several ways online in one web interface, so you can change the route instead of rebuilding your setup each time.

It is for home users comfortable with basic Linux and router setup. FreedomGate runs on a separate 64-bit Linux device or VM: alongside your router as a transit gateway, with its own Wi-Fi/wired client network, or both at once.

> **Alpha version.** Features may not work as intended and connections can be unstable. Start with one device and keep a way back. A working VPN on the installation host may be needed if module or dependency downloads are blocked.

[Try the demo](https://fgate-app.github.io/fgate/demo/) · [Wiki](https://github.com/fgate-app/fgate/wiki) · [Install](https://github.com/fgate-app/fgate/wiki/Installation)

## What you can do

- Choose exits for websites, IP networks or individual devices using [routing rules and service lists](https://github.com/fgate-app/fgate/wiki/Rules).
- Combine VPN configurations, [subscriptions and gateway groups](https://github.com/fgate-app/fgate/wiki/Gateways); try reaching a blocked VPN through a working gateway, Tor or DPI bypass where compatible.
- Use Tor, Lantern and Geph as additional paths when available, with their protocol and speed limitations.
- [Deploy a personal VPN on your VPS](https://github.com/fgate-app/fgate/wiki/VPS-VPN) and create [remote entry connections](https://github.com/fgate-app/fgate/wiki/Access-Points).
- Inspect [clients](https://github.com/fgate-app/fgate/wiki/Clients), [actual connections](https://github.com/fgate-app/fgate/wiki/Connections) and gateway diagnostics.
- Configure DNS/ad filtering, encrypted configuration backups and Telegram notifications in [Settings](https://github.com/fgate-app/fgate/wiki/Settings).
- Automate gateways and rules using the [token-based API](https://github.com/fgate-app/fgate/wiki/API).

The routing core is [mihomo](https://github.com/MetaCubeX/mihomo), extended with Xray, Outline, zapret2 and other modules. No single method guarantees access everywhere. A failed VPN does not automatically mean Direct is allowed: review group reserves and the default route. Tor and the current Lantern/Geph integrations are TCP paths, not universal UDP/QUIC exits.

## Interface

### Network Architecture

See relationships between devices, rules, groups and exits.

![Network Architecture](docs/images/network-map-en.png)

### Routing rules

Attach service lists, add addresses and choose where their traffic goes.

![Domain and IP rules](docs/images/service-routing-rules-en.png)

### Gateways

Manage subscriptions and groups, compare exits and diagnose connections.

![Gateways](docs/images/gateways-en.png)

## Get started

1. Check [system requirements](https://github.com/fgate-app/fgate/wiki/Requirements) and [install FreedomGate](https://github.com/fgate-app/fgate/wiki/Installation).
2. Follow [initial setup](https://github.com/fgate-app/fgate/wiki/Initial-Setup).
3. Choose a network recipe: [MikroTik](https://github.com/fgate-app/fgate/wiki/Router-MikroTik), [Keenetic](https://github.com/fgate-app/fgate/wiki/Router-Keenetic), or FreedomGate's own Wi-Fi/wired network.

Installing on the LAN alone does not reroute devices: the traffic and DNS must reach FreedomGate. Detailed instructions, recipes and FAQ are in the [Wiki](https://github.com/fgate-app/fgate/wiki). Documentation sources are also available in [wiki/](wiki/README.md).

## Projects and licence

FreedomGate builds on open-source components and data libraries; see [projects, icon sources and third-party licences](https://github.com/fgate-app/fgate/wiki/Projects).

FreedomGate's own code and documentation use the [MIT licence](LICENSE): use, modify and redistribute while retaining its copyright and licence. Third-party terms still apply. Original project: [fgate-app/fgate](https://github.com/fgate-app/fgate).
