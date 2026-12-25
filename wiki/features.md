# Main features

**English** | [Русский](features.ru.md)

[All guides](README.md) · [Installation](installation.md) · [Initial setup](initial-setup.md)

## Overview and network map

The overview shows system status and traffic. The rule traffic chart helps compare services and devices; select a time range and the rules to display. Other includes traffic outside the displayed rules: unmatched traffic and traffic from hidden rules. Hiding a rule does not change the total volume. Blocked traffic does not count as transferred volume.

Network Architecture shows relationships between clients, routes and gateways. Use it to understand the configuration; verify a particular request’s actual path using its connection record.

## Gateways and groups

Under Connections, add configurations manually or import them from your VPN provider. Supported formats include Shadowsocks, VLESS, VMess, Trojan, Hysteria 2, TUIC, WireGuard and Clash/mihomo. Capabilities depend on the protocol and server configuration. Xray VLESS configurations support both the legacy nested and the new flat format; existing connections do not need to be added again.

Each imported Xray VLESS connection must specify one server and one user. Mixed formats and unsupported connection options are rejected rather than silently discarded.

Click a gateway row to edit it, or open its “…” menu for actions. When editing an existing connection, leaving the replacement configuration empty preserves its saved secrets. Direct is always enabled; a disabled gateway is not a working exit.

Groups combine gateways, including nested groups. Choose the group mode and availability checks. A failed VPN does not silently fall back to direct access; direct fallback must be explicitly allowed for a group. Check the default route for other traffic separately.

Compatible connections can use an outer gateway to reach the VPN server. This can help when the server is unreachable directly, but does not guarantee access through every restriction.

- **Direct:** access without an external VPN.
- **DPI bypass:** changes characteristics of direct traffic; it does not change your public IP or create a VPN tunnel.
- **Tor:** TCP, without arbitrary UDP/QUIC; uses Snowflake by default. This does not replace Tor Browser’s protections.
- **Lantern:** an experimental TCP exit whose availability depends on external proxies.
- **Geph:** requires your own account and key; the current integration supports TCP.

## VPN subscriptions and your own server

Add a subscription URL, select connections and set an update interval. Configurations update automatically and can also be refreshed manually. The downloader tries direct access, then available gateways on failure. The subscription must contain supported formats.

You can deploy VLESS/REALITY or Shadowsocks on your own VPS and add the resulting connection as a gateway. You need a server and administrative access; FreedomGate does not buy a server or manage your hosting account.

## Routing rules

Routes has three tabs:

- **Domains and IPs:** groups of domains, IP addresses and subnets. Select service presets, add addresses and exclusions, then assign a gateway, a group or Block.
- **Devices:** a route for a particular client address.
- **Local routes:** local hostname aliases and their destination addresses.

Click a row to edit it. The “…” menu contains actions; deletion requires confirmation. Check rule order and overlaps. Global blocking and device assignments can determine the result before a domain rule. Overlap and gateway warnings help investigate problems but do not prove a site is unavailable.

Set a route for other traffic. Rules only cover devices whose traffic actually passes through FreedomGate.

## DNS and ad blocking

Select resolvers and pools under Settings → DNS. AdGuard Home manages DNS filtering; filter subscriptions help block advertising and trackers. Global domain blocking retains priority.

DNS filtering does not replace routing: direct-IP connections and applications with their own encrypted DNS can behave differently. Fake-IP mode requires traffic to synthetic addresses to pass through FreedomGate. Enabling Tor, Lantern or Geph does not automatically change DNS mode for the entire network.

## Clients, connections and diagnostics

Clients lists devices on FreedomGate’s own network and devices whose traffic passes through its transit gateway. Named transit devices remain listed as Offline when inactive. Names are attached to IP addresses and do not automatically follow an address change. Connections helps inspect client activity, destinations, matched rules and selected paths, including blocked requests.

Opening gateway diagnostics does not start checks: choose options and explicitly start them. Results explain what works and where a problem occurred. Download the JSON report for technical details if needed. A timeout or failed check does not prove a particular kind of blocking. Checks from FreedomGate itself do not verify the external router or the actual client path.

## Remote access points

Outline/Shadowsocks and VLESS client connections can use access points and cloud access to home rules. Cloud access requires a configured server and an invitation from its administrator; the project does not provide a shared free server. Reachability of the entry server depends on the external network.

## Users and access

The first administrator becomes the owner with full access. Assign other users a role and section viewing/editing restrictions. These control panel access; they do not isolate individual gateways or rules between users. Read-only access does not reveal the Wi-Fi password.

Change passwords through the user row menu. An administrator can change another user’s password; an ordinary user changing their own must supply the current password. Management actions depend on assigned permissions.

## Backups and updates

Export settings to an encrypted file and keep the secret string. The backup includes connections, routes, subscriptions, network settings and users, not the operating system. After restoring on another device, check its network interfaces and connection availability.

An administrator starts updates under Settings → Modules and Integrations. The system checks available versions automatically, but installation requires a user action. Incomplete or oversized downloads are rejected. A retry starts after the previous download has stopped. Save an export first; see [the installation guide](installation.md#updating-from-the-web-interface).

## Telegram notifications

An administrator configures the bot under Settings → Telegram. Create a bot with @BotFather, open a conversation and send `/start`. Enter its token, select the chat from the recipient suggestions or enter its ID, select events and save. Then send a test notification.

Tests go only to the saved recipient. Restoring a backup disables the integration until explicitly enabled. The bot sends notifications rather than system management commands; delivery requires internet access.

## Automation API

Create scoped, expiring tokens under Settings → API for your scripts. The [OpenAPI contract](../server/public-api.openapi.json) describes operations and request examples. Treat a token like a password.

When the panel is served through your HTTPS reverse proxy, configure it to preserve the browser Host and enable secure cookies on the service. Session and request protection remain required. During unusually heavy login or backup activity, a temporary busy response may ask you to retry shortly.

### Device notifications

Enable “Track device state” in the device dialog, then select “Device and gateway state changes” under Settings → Telegram → Events. This works for devices on FreedomGate's own network and for transit devices. Messages report confirmed changes in presence and availability of the gateway or group explicitly assigned to the device. A shared gateway outage is combined into one notification for the affected tracked devices.

When a device does not answer network checks and evidence is insufficient, it is not declared offline. Transit devices are identified by IP: reserve their address on your home router so it cannot be reassigned. Enabling notifications establishes a baseline without replaying past events. After restoring a backup, enable Telegram again.
