# Gateways

**English** | [Русский](gateways.ru.md)

[All guides](README.md)

A gateway is a way to reach the internet. Add connections here, check them and decide which exits your routing rules can use.

## Add your first gateway

1. Open **Gateways → +**.
2. Choose **Add config** for one connection or **Add subscription** for a provider set. **Deploy VPN** sets up an offered server type on your VPS.
3. Import the settings, enable the gateway and test it.
4. Assign it to a [rule](rules.md) or add it to a [group](gateway-groups.md).

Enabling a gateway does not route every device through it. Rules, dedicated device assignments and the default route choose the exit.

## Gateway list

Use the row switch to enable or disable a connection. Click its name to edit, or **…** for available actions. A **!** icon gathers situations needing attention in its tooltip.

Country, provider and IP describe the measured exit; latency describes an availability check. Good latency does not guarantee every website opens. [Test a specific service](gateway-diagnostics.md).

## Choose a connection method

Start with a provider configuration or [deploy your own VPN on a VPS](vps-vpn.md). For built-in exits, read their limits in the [connection catalogue](protocols.md). Each protocol and built-in exit has its own page there.

## Subscriptions

Import provider sets by URL and manage their update schedule. Imported connections stay in the common gateway list. [Subscription guide](gateway-subscriptions.md).

## Groups

Combine exits for automatic selection, manual switching, balancing or a required exit country. [Ordinary groups, Auto and regions](gateway-groups.md).

## Wrap a gateway in another

When a server fails directly, open its settings and select a compatible outer gateway. Save and diagnose the whole chain. Cycles are rejected; extra hops add overhead and retain TCP/UDP limits. The current Tor, Lantern and Geph integrations are not general UDP/QUIC exits.

## Diagnostics

Test the failing service through the selected exit and compare [Connections](connections.md). [Run and interpret diagnostics](gateway-diagnostics.md).

## Protocol reference

- [VLESS](protocol-vless.md) and [XHTTP](protocol-xhttp.md)
- [Shadowsocks / Outline](protocol-shadowsocks.md)
- [WireGuard](protocol-wireguard.md) and [AmneziaWG](protocol-amneziawg.md)
- [All protocols and built-in exits](protocols.md)

## XHTTP

[VLESS transport, tuning and XHTTP limitations](protocol-xhttp.md).

## NaiveProxy

[Import, engine requirements and NaiveProxy UDP](protocol-naiveproxy.md).

## Snell and Sudoku

Separate guides: [Snell and v6](protocol-snell.md), [Sudoku and migration to v2](protocol-sudoku.md).

## Bulk actions

See [shared table interactions](working-with-tables.md). Built-in gateways cannot be selected; Auto cannot be deleted. Reference checks still apply to deletion.

## Recipes

- [Connect your own VPS](vps-vpn.md)
- [Keep a stable route while servers change](gateway-groups.md)
- [Refresh provider configurations](gateway-subscriptions.md)
- [A site fails through an available gateway](gateway-diagnostics.md)

## Attention markers

For enabled entries, **!** can indicate an unavailable connection, a broken outer chain or a gateway not used by a rule/group. Groups can warn about unavailable members, an empty usable set or reserve use; subscriptions can warn about update failures or missing records. Multiple findings share one tooltip. Disabled entries do not show these attention warnings. A gateway is not considered regionally assigned merely because its name has a flag: its measured exit country must match an enabled regional group.

## FAQ

**Why is a device still direct after I enabled a gateway?** Enabling makes the exit available. Rules and device assignments decide whether to use it.

**Does deleting a gateway cancel its VPS bill?** No. Hosting and billing remain with your VPS provider.

Supported inputs and limits: [configuration import](import-configurations.md).
