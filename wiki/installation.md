# Installing FreedomGate

**English** | [Русский](installation.ru.md)

[All guides](README.md) · [Initial setup](initial-setup.md)


See [system requirements](requirements.md) for supported hosts, resource recommendations and interface requirements.

## Requirements

- A dedicated Linux host or VM with access to the necessary network interfaces and TUN.
- A 64-bit **ARM64** or **x86-64 (AMD64)** system.
- Administrator privileges and Internet access for dependencies and module builds.
- For a Wi-Fi access point, an AP-capable adapter and Linux driver. For wired clients, a separate port or configured VLAN.

The native installer supports Debian 13, Ubuntu 24.04/26.04 LTS, and Raspberry Pi OS 13 with 64-bit userspace. Installer compatibility checks do not mean every hardware model and clean installation has been tested.

> **A VPN may be needed during installation.** Your ISP may block release servers or dependencies for some modules. Enable a VPN or another working access method **on the host running the installer**, then retry. A browser-only VPN or a VPN on your phone does not provide connectivity to the installer. This also applies when building a Docker image.

## Standard installation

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

## Nightly builds: install from source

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

## Docker installation

Use **Docker Engine**, **Compose v2**, and a Linux host with **cgroup v2**. From the project directory:

```sh
sudo sh install.sh --container --check
sudo sh install.sh --container
```

The container uses host networking and elevated privileges to manage network interfaces, TUN, DHCP, and firewall rules. Docker Desktop and rootless Docker are not supported. Do not run container and native installations simultaneously on one host.

State is stored in Docker volumes. Image builds also download and compile components. The full Docker networking workflow needs further validation on target hardware and should not be considered as well tested as the working native installation.

## Updating from the web interface

FreedomGate checks for updates automatically every 24 hours while its service is running; the web interface does not need to stay open. Results appear in the module table. Only an administrator can start installation, and it remains a manual action. The schedule survives restarts.

For a native installation, open **Settings → Modules and integrations**. In the **System** row's menu, check for updates, then choose Update and confirm. Use the gear beside the system version to select the persistent update source.

**Releases** downloads a signed prebuilt release. **Nightly builds** downloads a pinned `main` commit from `fgate-app/fgate` and builds from source. An independent service first activates the new application and then installs new or changed modules. Progress shows the current component, action, elapsed time, and completed stages. Each module has its own progress indicator while the system row retains overall progress.

Unchanged module binaries are reused after checking their build inputs, versions, architecture, and checksums. FRP also uses a verified local cache. Each resource download first tries Direct, then available gateways; different resources may use different paths. This includes Tor and build dependencies. Reusing an installed binary does not require rebuilding it. The interface and connections may briefly disappear during restarts; reopen the page and check the result after reconnection.

Application updates preserve verified installed versions of mihomo, Xray and AdGuard Home, including versions older than the installer pin. A source update does not download a newer pinned core just to keep the existing one active. A fresh installation still installs the pinned versions. Update these modules separately when a feature requires a newer version; NaiveProxy, Snell v6 and Sudoku v2 require mihomo 1.19.36 or later. An installed module that fails integrity checks must be repaired before the application update can proceed.


If neither Direct nor available gateways can reach a required resource, restore connectivity or enable a VPN on the host. Starting an update requires at least 3 GiB of free space; actual build space depends on components.

The installer creates a backup before replacing the application. If installation or readiness checks fail, it attempts to restore the previous application. This does not replace your exported configuration backup. Technical installation logs remain in the host's private backup directory.

**Update Docker externally** by rebuilding the image. Manual native updates remain available: run `git pull --ff-only` in a clean checkout, then `sudo sh install.sh`, or use `sudo sh install.sh --nightly` for a source build. Use `sudo sh install.sh --container` for Docker.

After installation, follow [Initial setup](initial-setup.md) to create the owner account, add a gateway, connect a client and verify routing.

## FAQ

**Will a release installation compile every module?** Prepared releases include bundled binaries; source builds are a different, slower path.

**Why does installation stop before downloading?** Preflight can detect conflicts or insufficient destination space. Read the report rather than disabling checks.

**Can I run native and Docker installs on the same host?** Not simultaneously with the same network/ports; use one deployment.
