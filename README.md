# FreedomGate

**English** | [Русский](README.ru.md)

> **Alpha software.** FreedomGate is under active development. Some features may not work as intended, connections may be unstable, and behavior can change between versions. Try it with one device before using it for your home network. Keep a configuration backup and a way to restore your previous connection.

FreedomGate helps keep websites and apps accessible when a familiar VPN stops working, protocols are blocked, or different devices need different routes. It brings VPN connections, DPI bypass, Tor, and other access methods together in one web interface.

It is designed primarily for home users who can configure a router or install Linux but would rather avoid maintaining several networking tools by hand. Install FreedomGate on a separate Linux device, such as a mini PC or Raspberry Pi, and route your client devices through it.

A connection method that works today may stop working tomorrow. FreedomGate lets you switch exits, chain connections, and investigate failures while keeping your home network's routing rules.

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

FreedomGate adds connection management, subscriptions, network configuration, diagnostics, and backups. Additional modules extend the available access methods:

| Component | Purpose |
|---|---|
| **Xray** | Xray connections, including VLESS with REALITY, and deployment of your own VPN servers |
| **Outline SDK** | Shadowsocks, including configurations with prefixes that mihomo does not support |
| **zapret2** | Changes packet transmission to bypass some forms of DPI filtering |
| **Tor and Snowflake** | An alternative TCP exit through Tor; Snowflake helps reach the Tor network through intermediaries |
| **Lantern** | An experimental TCP gateway through external Lantern proxies; can be wrapped in another gateway |
| **Geph** | An experimental TCP gateway using your Geph account key; supports wrapping through another gateway |
| **AdGuard Home** | DNS, encrypted DNS resolvers, and ad/tracker filtering |
| **FRP** | A reverse channel for FreedomGate's cloud access feature |

Supported imports include common VPN and proxy configurations such as Shadowsocks, VLESS, VMess, Trojan, Hysteria 2, TUIC, and WireGuard, plus supported configuration files. Compatibility depends on the protocol and its parameters; importing a configuration does not guarantee that it will work on your network.

## Key features

### Routing for your home network

Create rules for domains, IP addresses, subnets, and selected devices. Send traffic through a gateway, a gateway group, Direct, or DPI bypass, or block selected addresses.

Ready-made service domain lists and IP network lists can be attached to rules. A list remains a reference: updating the list module updates the rule's entries automatically. Add your own addresses and exclusions alongside lists. Advertising and tracking subsets are separated from service lists.

FreedomGate can run its own Wi-Fi access point or serve a wired client network, including a VLAN, with DHCP and DNS. To apply rules to existing LAN devices, their traffic must pass through FreedomGate. Installing the application on the LAN alone does not achieve this; router configuration is required.

### Multiple paths and connection chains

If a VPN is blocked on the direct path, try **wrapping it in another working gateway**:

```text
Device → FreedomGate → reachable intermediate gateway → required VPN → Internet
```

An intermediate proxy may reach a VPN server that is inaccessible directly. Compatible connections can also be wrapped in Tor or use a separate DPI bypass setting.

These methods address different problems. zapret2 can help with some traffic recognition techniques; an intermediate gateway changes the connection path. Neither bypasses every restriction. Chaining depends on each protocol's TCP/UDP support.

Organize gateways into groups, including nested groups. A failed VPN does not silently fall back to Direct. However, traffic without a matching rule uses Direct by default: FreedomGate does not automatically block all traffic outside VPNs.

### VPN subscriptions

Add a subscription URL, choose connections, and set an update interval. Its configurations appear in the main gateway list and update automatically. Manual refresh is also available.

If the subscription URL cannot be reached directly, the downloader tries available gateways. Resource downloads for updates use the same approach. Subscription contents must use supported connection formats.

### Deploy your own VPN on a VPS

In the gateway list, choose **“+” → “Deploy VPN”**. Enter the address of an existing VPS and SSH credentials. FreedomGate installs the server, creates a personal connection, and adds it to the gateway list. This workflow is inspired by AmneziaVPN.

VLESS with REALITY and Shadowsocks are supported. You need a VPS running Debian or Ubuntu and SSH access as root or with passwordless sudo. You purchase and provision the VPS yourself; FreedomGate does not manage hosting accounts. Deleting a gateway from the interface does not remove its server service from the VPS.

### Gateway diagnostics

Diagnostics help distinguish DNS failures, an unreachable proxy server, and failures to load websites through a gateway. Results explain what worked and where a check failed. Technical details can be downloaded as JSON.

Depending on the gateway and selected options, additional checks cover transport, network paths, speed, and bypass strategies. A timeout alone does not prove ISP blocking, and one successful website does not prove that all others are accessible.

### Configuration backups and migration

Under **Settings → System**, create backups, restore configuration, and export an encrypted file. The file and its secret phrase can transfer your configuration to another device.

Backups include connections and keys, rules, subscriptions, network settings, and users. They contain FreedomGate configuration, not an operating system image. Store the file and secret separately. Check network interface assignments when moving to different hardware.

### Telegram notifications

An administrator can configure a bot under **Settings → Telegram** to receive notifications about failures, recovery, gateway switches, and maintenance. The token is encrypted at rest. Delivery cannot be immediate while FreedomGate is stopped or offline; relevant events are delivered after recovery. After restoring configuration, the integration must be enabled again.

## Installation

### Requirements

- A dedicated Linux host or VM with access to the necessary network interfaces and TUN.
- A 64-bit **ARM64** or **x86-64 (AMD64)** system.
- Administrator privileges and Internet access for dependencies and module builds.
- For a Wi-Fi access point, an AP-capable adapter and Linux driver. For wired clients, a separate port or configured VLAN.

The native installer supports Debian 13, Ubuntu 24.04/26.04 LTS, and Raspberry Pi OS 13 with 64-bit userspace. Installer compatibility checks do not mean every hardware model and clean installation has been tested.

> **A VPN may be needed during installation.** Your ISP may block release servers or dependencies for some modules. Enable a VPN or another working access method **on the host running the installer**, then retry. A browser-only VPN or a VPN on your phone does not provide connectivity to the installer. This also applies when building a Docker image.

### Standard installation

Install prerequisites and clone the repository:

```sh
sudo apt update
sudo apt install -y git python3 openssl iproute2 nftables
git clone --depth 1 https://github.com/fgate-app/fgate.git
cd fgate
```

Check compatibility, then install:

```sh
sudo sh install.sh --check
sudo sh install.sh
```

Preflight checks report port conflicts, existing network services and firewall rules, current DNS/routes, and free space. Blocking conflicts stop installation before downloads and `apt`. Existing services are not disabled automatically; plan the migration first. Preflight requires Python 3, iproute2, and nftables.

Standard installation downloads a prebuilt package from [GitHub Releases](https://github.com/fgate-app/fgate/releases), verifies its Ed25519 signature and checksum, then runs the installer. ARM64 and x86-64 have separate archives. Packages include the web interface, Node.js, Tor/Snowflake, Lantern, Geph, Outline, and initial network module binaries, avoiding on-device compilation. Linux system packages for DHCP, Wi-Fi, firewall, and libraries still come from `apt`, so OS repositories must be reachable.

### Nightly builds: install from source

To develop or try changes that have not reached a release:

```sh
sudo sh install.sh --nightly
```

This path downloads dependencies and compiles changed modules when necessary. It takes longer and needs access to upstream sources. In the system module row, use the gear beside its version to choose **Releases** or **Nightly builds**. Your choice is saved until you change it. An unavailable release does not automatically trigger a source build.

Verification uses `packaging/release-signing.pem` from your trusted repository checkout. Private signing keys are not included. Release packages include licenses, modified component sources, and provenance references. Back up your configuration before updating.

After installation, open:

```text
http://<device-LAN-IP>/
```

Create an administrator, add a gateway with **“+”**, run diagnostics, and configure the client network and routing rules. Applying network settings can interrupt client connectivity; retain a management path to the device.

### Connecting devices

FreedomGate can provide its own Wi-Fi access point and a wired client network through a VLAN. Both can run at the same time. It provides DHCP **within its own client subnets**, while your main router supplies its Internet uplink.

Interface names below are examples; choose the actual interfaces in the UI. Client subnets must not overlap with each other, your home LAN, or VPN networks. Keep management access through the normal home network and back up your router settings before applying changes.

#### Option 1: a standalone Wi-Fi access point

This is the simplest starting point. Your router continues to work normally, while selected devices join FreedomGate's separate Wi-Fi network.

```text
Internet → home router → Ethernet → FreedomGate → its Wi-Fi → devices
```

1. Connect the Linux host to your home router by Ethernet. Confirm that the host itself has Internet access. Its Ethernet address and default route are configured in the OS; FreedomGate does not establish an ISP connection automatically.
2. Open **Settings → Network**. Select the Ethernet interface connected to your router, such as `eth0`, as **Uplink**.
3. Choose a Wi-Fi interface such as `wlan0` for the client output and select **Access point** as its type. Both adapter and driver must support AP mode. Do not simultaneously use this interface as the host's Wi-Fi uplink.
4. Set an SSID and password. For example, use `10.20.0.1/24` as the client subnet and `10.20.0.100`–`10.20.0.200` as the DHCP range. Leave the additional wired client network disabled initially.
5. Choose **Save and apply**. Join the new SSID with one device using automatic IP and DNS settings.
6. Confirm that it receives an address from that range, uses `10.20.0.1` as its gateway, and opens several websites. Add a test domain rule through a working VPN and confirm the route in Connections.

Leave the home router's DHCP enabled: it serves a different network. The access point still requires an Internet uplink.

#### Option 2: a client VLAN through your router

A managed router or switch can connect wired clients to FreedomGate. One cable can carry both the regular uplink and a separate client VLAN.

```text
Router's home LAN ── untagged ──┐
                               ├── one cable ── FreedomGate eth0
Client VLAN ──────── VLAN 20 ───┘                └─ eth0.20: DHCP and gateway
```

**An 802.1Q VLAN-capable router or switch is required.** In this example the home LAN is untagged and VLAN 20 is tagged. Choose another unused VLAN ID if needed. This is a FreedomGate client VLAN, not a setup where the router treats FreedomGate as an additional WAN provider.

1. On the router, keep the FreedomGate port's normal home LAN **untagged** and add VLAN 20 **tagged**. Preserve the existing router management path. Exact menu names depend on the router and firmware.
2. Assign a different port to the test client: VLAN 20 **untagged**, PVID **20**, with its previous home VLAN removed. An external Wi-Fi access point can also map an SSID to this VLAN.
3. Disable the router's DHCP server for VLAN 20. FreedomGate will supply the clients' gateway and DNS settings. The router/switch bridges this VLAN at Ethernet level rather than providing a separate Internet route.
4. In **Settings → Network**, select `eth0` for both uplink and client output, **Ethernet** as the output type, and VLAN ID **20**. FreedomGate creates `eth0.20`; you do not need to create it manually for this example.
5. Set the client subnet to `10.30.0.1/24` and DHCP range to `10.30.0.100`–`10.30.0.200`, then save and apply. Without a VLAN, the same physical interface cannot be both uplink and client output.
6. Connect the test client to its assigned port and renew its DHCP lease. Expect an address in that range and gateway `10.30.0.1`. A home LAN address indicates a VLAN/PVID problem; no lease calls for checking both ports' tagged/untagged settings and FreedomGate DHCP.
7. Check DNS, several websites, and a test VPN routing rule. The client should appear in FreedomGate's DHCP client list, with its own IP visible in Connections.

To keep FreedomGate Wi-Fi as well, retain the first option's access point settings, then enable **Wired client network**, selecting `eth0`, VLAN 20, `10.30.0.1/24`, and its own DHCP range. Wi-Fi and VLAN clients use different subnets concurrently.

**Validation limits:** client VLANs, DHCP, DNS interception, NAT, and subnet isolation have been tested with virtual Linux network interfaces. A physical VLAN setup with a particular home router model has not yet been verified. Start with one dedicated client port before moving the rest of the network.

### Docker installation

Use **Docker Engine**, **Compose v2**, and a Linux host with **cgroup v2**. From the project directory:

```sh
sudo sh install.sh --container --check
sudo sh install.sh --container
```

The container uses host networking and elevated privileges to manage network interfaces, TUN, DHCP, and firewall rules. Docker Desktop and rootless Docker are not supported. Do not run container and native installations simultaneously on one host.

State is stored in Docker volumes. Image builds also download and compile components. The full Docker networking workflow needs further validation on target hardware and should not be considered as well tested as the working native installation.

### Updating from the web interface

FreedomGate checks for updates automatically every 24 hours while its service is running; the web interface does not need to stay open. Results appear in the module table. Only an administrator can start installation, and it remains a manual action. The schedule survives restarts.

For a native installation, open **Settings → Modules and integrations**. In the **System** row's menu, check for updates, then choose Update and confirm. Use the gear beside the system version to select the persistent update source.

**Releases** downloads a signed prebuilt release. **Nightly builds** downloads a pinned `main` commit from `fgate-app/fgate` and builds from source. An independent service first activates the new application and then installs new or changed modules. Progress shows the current component, action, elapsed time, and completed stages. Each module has its own progress indicator while the system row retains overall progress.

Unchanged module binaries are reused after checking their build inputs, versions, architecture, and checksums. FRP also uses a verified local cache. Each resource download first tries Direct, then available gateways; different resources may use different paths. This includes Tor and build dependencies. Reusing an installed binary does not require rebuilding it. The interface and connections may briefly disappear during restarts; reopen the page and check the result after reconnection.

If neither Direct nor available gateways can reach a required resource, restore connectivity or enable a VPN on the host. Starting an update requires at least 3 GiB of free space; actual build space depends on components.

The installer creates a backup before replacing the application. If installation or readiness checks fail, it attempts to restore the previous application. This does not replace your exported configuration backup. Technical installation logs remain in the host's private backup directory.

**Update Docker externally** by rebuilding the image. Manual native updates remain available: run `git pull --ff-only` in a clean checkout, then `sudo sh install.sh`, or use `sudo sh install.sh --nightly` for a source build. Use `sudo sh install.sh --container` for Docker.

## Questions and answers

### Do I need a VPN client on every phone and computer?

No, if the device uses FreedomGate as its network gateway. Its traffic must actually pass through FreedomGate; devices on another network will not use it automatically.

### Does it replace my home router?

It can serve its own client networks while your main router retains the ISP connection and other functions. VLAN support is available. Automatic MikroTik/Keenetic integration, transit mode for an existing LAN, and multi-WAN are not finished features.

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
