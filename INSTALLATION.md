# Installing and configuring FreedomGate

**English** | [Русский](INSTALLATION.ru.md)

[About FreedomGate](README.md)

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

Choose a transit gateway for your existing LAN or a separate FreedomGate client network over Wi-Fi, Ethernet, or VLAN. These modes can run together. FreedomGate provides DHCP and DNS in its own client subnets; the main router retains DHCP in the transit network.

Interface names below are examples; choose the actual interfaces in the UI. Client subnets must not overlap with each other, your home LAN, or VPN networks. Keep management access through the normal home network and back up your router settings before applying changes.

#### Transit gateway for an existing LAN

Your router keeps the existing network and DHCP, but forwards selected devices through FreedomGate. This mode does not require a separate client port or VLAN on FreedomGate.

1. Assign FreedomGate a stable LAN address. Back up router settings and retain a management path.
2. Under **Settings → Network**, enable the transit gateway, select the existing LAN interface, and enter the router address as the return gateway. Choose the default route for traffic that matches neither device nor domain rules.
3. Keep automatic client detection, or restrict accepted source subnets if required. This restriction does not configure the router's routes.
4. On the router, forward one test device through FreedomGate. Preserve access to local networks. Exclude this traffic from acceleration rules that bypass policy routing, if applicable.
5. Preserve original client IPs: NAT between clients and FreedomGate hides individual devices and prevents their rules from matching. Replies must return through the router without creating a routing loop.
6. Assign FreedomGate as the client's DNS through DHCP or manually. Remove old manual DNS overrides, renew the lease, and check for router DNS redirection. Browser encrypted DNS may also bypass this path.
7. Test several sites, DNS, and connections showing the test client's IP in FreedomGate. Confirm the expected routing rule before adding more devices.

Both routing and DNS are required: sending only DNS to FreedomGate does not route all traffic through it. The router must support the required routing; automatic MikroTik/Keenetic setup is not available. Selected-client operation has been tested with MikroTik; other routers have different settings and capabilities.

New DNS settings enable fake IP with `198.18.0.1/16`; saved ranges are not changed automatically. When fake IP is selected, FreedomGate rejects known local-network overlaps before applying it to transit. Turning Tor, Lantern or Geph on does not change the selected DNS mode. Check external router rules separately.

When fake IP is used (including with Tor enabled), its pool must not match the router's local-network bypass rules. For example, a pool inside `10.0.0.0/8` conflicts with a bypass for that network; the working transit setup used `198.18.0.1/16`. Also check for overlaps with other proxies and networks. Do not route FreedomGate's own outbound connections back to itself.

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

