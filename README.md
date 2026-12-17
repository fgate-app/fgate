# FreedomGate

**English** | [Русский](README.ru.md)

> **Alpha software.** FreedomGate is under active development. Some features may not work as intended, connections may be unstable, and behavior can change between versions. Try it with one device before using it for your home network. Keep a way to restore your previous connection.

FreedomGate helps keep websites and apps accessible across your home network under censorship and network restrictions. It brings VPN connections, DPI bypass, Tor, and other access methods together in a web interface.

It is designed primarily for home users who can configure a router and install Linux but would rather avoid maintaining several networking tools by hand. FreedomGate runs on a separate device, such as a mini PC or Raspberry Pi, as a transit gateway alongside your router and/or as the gateway for its own client network.

[Try the interactive demo](https://fgate-app.github.io/fgate/demo/) — no installation or login; changes stay in your browser.

[Wiki: installation, initial setup and features](wiki/README.md)

## Interface

### Network map

See how devices, rules, and gateways connect, follow the path your traffic takes, and spot connection problems.

![FreedomGate network map](docs/images/network-map-en.png)

### Domain and IP rule settings

Choose how websites, apps, and IP networks connect: through a VPN, a gateway group, or directly. Use ready-made service lists, add your own addresses, and apply rules to selected devices.

![Domain and IP rule settings](docs/images/service-routing-rules-en.png)

### Gateways

Add VPN configurations and subscriptions, organize connections into groups, and wrap a blocked VPN in a working gateway. Compare latency, check exit locations, and run diagnostics.

![FreedomGate gateway list](docs/images/gateways-en.png)

## How it works

```text
Home devices
     ↓
FreedomGate: DNS and routing rules for domains, networks, and devices
     ↓
Direct / VPN / VPN chain / DPI bypass / Tor / Lantern / Geph
     ↓
  Internet
```

The routing core is **[mihomo](https://github.com/MetaCubeX/mihomo)**. It receives traffic and sends it through the route selected by your rules: for example, local services directly and other websites or particular devices through a VPN.

FreedomGate adds convenient connection and subscription management, deployment of your own VPN on a VPS, and connection diagnostics. Additional modules extend the available access methods:

| Component | Purpose |
|---|---|
| **Xray** | Xray connections, including VLESS with REALITY, and deployment of your own VPN servers |
| **Outline SDK** | Shadowsocks, including configurations with prefixes |
| **zapret2** | Changes packet transmission to bypass some forms of DPI filtering |
| **Tor and Snowflake** | An alternative TCP exit through Tor; Snowflake helps reach the Tor network through intermediaries |
| **Lantern** | An experimental TCP gateway through external Lantern proxies |
| **Geph** | An experimental TCP gateway using your Geph account key |
| **AdGuard Home** | DNS, encrypted DNS resolvers, and ad/tracker filtering |
| **FRP** | A reverse channel for FreedomGate's cloud access feature |

Supported imports include common VPN and proxy configurations such as Shadowsocks, VLESS, VMess, Trojan, Hysteria 2, TUIC, and WireGuard, plus Clash/mihomo configurations.

## Key features

### Routing for your home network

Create rules for domains, IP addresses, subnets, and selected devices. Send traffic through a gateway, a gateway group, Direct, or DPI bypass.

Ready-made service domain lists and IP network lists can be attached to rules. A list remains a reference: updating the list module updates the rule's entries automatically. Add your own addresses and exclusions alongside lists. Advertising and tracking subsets are separated from service lists.

FreedomGate can run its own Wi-Fi access point or serve a wired client network, including a VLAN, with DHCP and DNS. To apply rules to existing LAN devices, their traffic must pass through FreedomGate. Installing the application on the LAN alone does not achieve this; router configuration is required.

### Multiple paths and connection chains

If a VPN is blocked on the direct path, try **wrapping it in another working gateway**:

```text
Device → FreedomGate → reachable intermediate gateway → required VPN → Internet
```

An intermediate proxy may reach a VPN server that is inaccessible directly. Compatible connections can also be wrapped in Tor or use a separate DPI bypass setting.

These methods address different problems. zapret2 can help with some traffic recognition techniques; an intermediate gateway changes the connection path. Neither bypasses every restriction. Chaining depends on each protocol's TCP/UDP support.

Organize gateways into groups, including nested groups. A failed VPN does not silently fall back to Direct. A group can explicitly allow Direct as a backup. Traffic without a matching rule uses the default route, which is configured separately in transit mode. FreedomGate does not automatically block all traffic outside VPNs.

### VPN subscriptions

Add your VPN provider’s subscription URL, choose connections, and set an update interval. Its configurations appear in the main gateway list and update automatically. Manual refresh is also available.

If the subscription URL cannot be reached directly, the downloader tries available gateways. Resource downloads for updates use the same approach. Subscription contents must use supported connection formats.

### Deploy your own VPN on a VPS

FreedomGate can install VLESS with REALITY or Shadowsocks on your VPS, create a personal connection, and add it to the gateway list. This workflow is inspired by AmneziaVPN.

You need your own VPS and administrator access to it. You purchase the server yourself; FreedomGate does not manage hosting accounts.

### Gateway diagnostics

Diagnostics help distinguish DNS failures, an unreachable proxy server, and failures to load websites through a gateway. Results explain what worked and where a check failed. Technical details can be downloaded as JSON.

### Automation API

Manage gateways, groups, subscriptions and routing rules from scripts using scoped, expiring API tokens. Create tokens in Settings → API. The [OpenAPI contract](server/public-api.openapi.json) describes `/api/v1` and includes request examples.

### Configuration backups and migration

Create configuration backups and export an encrypted file. A secret phrase lets you restore connections, rules, subscriptions, network settings, and users on another device. This backs up FreedomGate settings, rather than the entire operating system.

### Telegram notifications

Connect your own bot for notifications about failures, recovery, gateway switches, and maintenance. The system needs Internet access to deliver notifications.

## Connecting your home network

- **Transit gateway:** your existing router sends selected devices or networks through FreedomGate. The router keeps the home network and DHCP; its routing must be configured.
- **A separate client network:** FreedomGate serves its own Wi-Fi access point or wired network, including VLANs, and provides client addresses and DNS.
- **Both at once:** apply common policies to devices on your existing LAN and on FreedomGate's own networks.

Installation requires a separate ARM64 or x86-64 Linux computer, such as a mini PC or single-board computer. A compatible adapter is required for a Wi-Fi access point. This is a network service, rather than a regular Windows or macOS desktop app.

[Installation and network setup](INSTALLATION.md) covers requirements, prebuilt releases and source builds, router integration, Wi-Fi, VLANs, and updates.

> **A VPN may be needed during installation:** your ISP may block module sources or dependencies. Working access is required on the device running the installer.

## Questions and answers

### Do I need a VPN client on every phone and computer?

No, if the device uses FreedomGate as its network gateway. Its traffic must actually pass through FreedomGate; devices on another network will not use it automatically.

### Does it replace my home router?

It can serve its own client networks while your main router retains the ISP connection and other functions. Transit mode for an existing LAN and a separate client network can run simultaneously. Automatic MikroTik/Keenetic setup and multi-WAN are not available yet.

### Can it cover my entire home network?

Yes, with a supported setup that sends its traffic through FreedomGate. Start with one client and verify routing before moving other devices.

### Is a free VPN enough?

Free configurations and subscriptions can be used, but their speed, availability, and reliability depend on the operator. An intermediate gateway does not make an untrusted provider trustworthy. Each link in a chain sees its part of the connection; website HTTPS remains important.

### Are Tor, Lantern, and Geph full VPN replacements?

These gateways carry TCP, not arbitrary UDP/QUIC. Tor defaults to Snowflake-only connections. Expect possible speed limits, CAPTCHAs, and website refusals. Lantern is experimental and uses a modified build that does not send user traffic directly when external proxies fail. Geph requires your own account key and currently supports TCP only. Using Tor as a gateway does not give a normal browser all of Tor Browser's protections.

### Does DPI bypass replace a VPN?

Sometimes it restores direct access to a service blocked by traffic recognition. It does not change your public IP or create an encrypted VPN tunnel. An IP block or another restriction may require a different path.

### Can I use my home routing rules remotely?

Access points and cloud access support Outline/Shadowsocks and VLESS clients. Cloud access requires a configured cloud server and an invitation from its administrator; this project does not provide a shared free server. Applying home rules does not guarantee that the entry server is reachable from every network.

### Can I restore a backup on another computer?

Yes, using the exported file and its secret phrase. Check network interface assignments on the new host. If the cloud identity is already occupied or its availability cannot be confirmed, restoration excludes cloud access and its old client keys.

### What if a website does not open after installation?

Run diagnostics on the relevant gateway and compare several domains. Check which rule selected the route. If only part of a service fails, additional API/CDN addresses may be involved. A diagnostic JSON report helps with bug reports. Before sharing logs or configurations, check for keys and secret subscription URLs.

## Projects used by FreedomGate

FreedomGate builds on these projects:

- [mihomo](https://github.com/MetaCubeX/mihomo) — routing, TUN, and proxy protocols.
- [Xray-core](https://github.com/XTLS/Xray-core) — additional connections and VPN servers.
- [Outline SDK](https://github.com/Jigsaw-Code/outline-sdk) — Shadowsocks transport.
- [zapret2](https://github.com/bol-van/zapret2) — DPI bypass.
- [Tor](https://www.torproject.org/) and [Snowflake](https://snowflake.torproject.org/) — an alternative network and connectivity to it.
- [Lantern headless client](https://github.com/getlantern/lantern-headless-client) — the basis of the modified Lantern gateway.
- [Geph5](https://github.com/geph-official/geph5) — the basis of the modified Geph TCP gateway.
- [AdGuard Home](https://github.com/AdguardTeam/AdGuardHome) — DNS and filtering.
- [FRP](https://github.com/fatedier/frp) — the cloud access reverse channel.
- [MetaCubeX/meta-rules-dat](https://github.com/MetaCubeX/meta-rules-dat) — domain and IP network lists for routing.
- [Re:filter](https://github.com/1andrevich/Re-filter-lists) — lists for blocking diagnostics.
- [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) — service icons.
- [Simple Icons](https://github.com/simple-icons/simple-icons) — brand icons.

Third-party projects retain their own licenses and attribution. Modified Lantern and Geph sources and their license materials are included in their respective packages. FreedomGate's MIT license does not replace those licenses.

## License

FreedomGate's own code and documentation are available under the [MIT license](LICENSE). You may use, modify, and redistribute the project, including commercially, while retaining the copyright notice and license text. MIT does not require you to publish your modifications.

Original project: **[github.com/fgate-app/fgate](https://github.com/fgate-app/fgate)**. When publishing a derivative, please link to it. Third-party license obligations apply separately, including when distributing builds.
