# System requirements

**English** | [Русский](requirements.ru.md)

[All guides](README.md)

FreedomGate runs as a network service on a separate Linux computer or virtual machine. It is not firmware for a typical home router and does not install directly into RouterOS or KeeneticOS.

## Supported installation environment

| Item | Requirement |
| --- | --- |
| CPU architecture | 64-bit ARM64 (`aarch64`) or x86-64/AMD64. Ready releases are built for both. |
| Operating system | Debian 13, Ubuntu 24.04/26.04 LTS, or 64-bit Raspberry Pi OS 13, with systemd. These are installer-supported platforms, not a claim that every hardware model has been tested. |
| Administrative access | Root/sudo for installation and network setup. |
| Network | A working host internet path, reachable OS package repositories and GitHub/resources needed by the chosen installation. |
| Kernel/network access | TUN, routing and firewall support; a VM must expose the needed network devices. |
| Wi-Fi clients | A Linux-supported adapter/driver with AP mode; not required for transit-only use. |
| Wired clients | A separate Ethernet interface or an already configured VLAN; transit can use the existing LAN interface. |
| Docker option | Linux Docker Engine, Compose v2 and cgroup v2; host networking and the privileges in the supplied Compose file. Docker Desktop/rootless Docker are not supported. |

## How much hardware?

For a new home installation, **4 GB RAM and a 32 GB or larger drive** is a reasonable starting recommendation, not a measured minimum or a throughput guarantee. More RAM/storage is useful for many gateways, large lists, Tor/Lantern/Geph, diagnostics and source builds. CPU, cooling and storage speed affect VPN throughput; a mini PC or an appropriate 64-bit single-board computer can be used. Architecture alone does not establish driver compatibility.

Prepared releases avoid compiling all bundled components on the device. Source builds can require considerably more RAM, time and disk space. Do not select a device using an assumed minimum inferred from idle memory consumption.

The installer checks destination filesystems: at least 2 GiB available for `/opt/freedomgate`, 256 MiB for `/var/lib/freedomgate`, and 2 GiB for its temporary/build-cache destination, plus inode availability. These checks may refer to the same physical filesystem: their thresholds are not a recommended total disk size. The web updater requires at least 3 GiB free before starting; reserve additional space for staging/rollback and builds.

Run the actual preflight before installation:

```sh
sudo sh install.sh --check
```

It also checks port/service/firewall conflicts. Do not disable existing DHCP/DNS/network services blindly; retain a migration and rollback plan.

## FAQ

**Do I need two Ethernet ports?** Not for transit on an existing LAN. A separate wired client network needs another interface or VLAN. Wi-Fi clients require a suitable Wi-Fi interface.

**Can I install on macOS/Windows?** They are not native supported network-service hosts. A properly networked Linux VM is a separate deployment; Docker Desktop is not a replacement for Linux host networking. A desktop application/WSL setup is not promised here.

**Will it work on an Orange Pi?** Check 64-bit ARM64, supported Linux, TUN and Ethernet/Wi-Fi drivers. No specific low-end model is certified by these requirements; the whole hardware/OS combination matters.

**Why might installation need a VPN?** The ISP may block module/dependency resources. The working path must exist on the host running the installer, not only in a browser extension.

Next: [Installation](installation.md), [Initial setup](initial-setup.md).
