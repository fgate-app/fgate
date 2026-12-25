# Gateways, subscriptions and groups

**English** | [Русский](gateways.ru.md)

[All guides](README.md)

A gateway is a way to reach the internet. Add configurations from a provider, deploy a server on your VPS, or use built-in exits. A group provides a stable routing target while its underlying gateways change.

## Gateway list

Use **+** to add a configuration, a subscription or deploy a VPN. Import a connection link, supported JSON/YAML or a configuration bundle; for a bundle, choose which connections to add. Supported formats include Shadowsocks, VLESS, VMess, Trojan, Hysteria 2, TUIC, WireGuard and Clash/mihomo; available features depend on the engine and configuration. Xray VLESS accepts supported legacy nested and flat settings, with one server and user per imported connection. Unsupported or mixed options are rejected.

Use the row switch to enable or disable a gateway. Click its name to edit; use **…** for the available actions, including diagnostics. A warning icon collects reasons requiring attention; read its tooltip. Reachability, exit country/provider/IP and latency describe different things. A successful latency check does not guarantee every site will open.

**Direct** is always present. **DPI bypass** changes direct traffic and does not hide your public IP. Tor, Lantern and Geph are built-in gateways rather than connections you add repeatedly with +. Tor uses Snowflake by default and carries TCP; Lantern's current integration uses external proxies; Geph requires an account/key. Their current integrations are not general UDP/QUIC exits.

## Subscriptions

Add the provider's URL through **+ → Add subscription**, preview the downloaded configurations and select records. They appear in the common gateway list. The Subscriptions tab appears when there is a subscription.

In the subscription menu, use Edit/settings to change its name, update interval and enabled records; Refresh fetches a new file now. Intervals are 1, 6, 12 or 24 hours. A blocked download is retried through available gateways. Disabling an in-use record requires confirmation.

Provider connection parameters and names are not editable as independent manual configurations. You can still configure a supported outer gateway. Updates preserve references where configurations can be matched; recovery may refresh a subscription before its scheduled time after failures. This cannot fix an unavailable provider or guarantee a replacement. Turning a gateway off is distinct from removing its subscription record.

## Groups

Create an ordinary or regional group with **+** on the Groups tab. Ordinary groups can include gateways and other groups; cycles are rejected. Changes to a child group update its parent.

| Selection mode | Behaviour |
| --- | --- |
| Fastest gateway | Choose an available member with the best measured response time; switching tolerance avoids needless changes. |
| First available | Use member order to select a working exit. |
| Manual | Keep the selected member. |
| Balance connections | Distribute separate connections. It does not combine several VPNs into the speed of one download. |

Additional settings contain availability-check parameters. Keep defaults unless you have a reason to change the test URL, interval or switching tolerance.

**Auto** exists by default and cannot be deleted. Normally its members are enabled gateways. Its settings can allow trying disabled gateways when none work, and separately allow Direct/DPI bypass. Leave direct fallback off if traffic must not leave through the provider.

A **regional group** includes enabled gateways whose measured exit country matches your selected countries/regions. You can view region contents; the European Union is separate from Europe. Unknown locations are excluded until measured. An empty group is allowed. Direct and DPI bypass can only be explicitly chosen as reserve, not ordinary regional members. A reserve can be a gateway or group; review its own fallback policy too.

## Recipes

**A server is blocked directly:** edit its gateway and select a compatible outer gateway, such as Tor or a working VPN, then save and diagnose the complete chain. Cycles are rejected. Wrapping adds overhead and cannot make a TCP-only outer path carry arbitrary UDP.

**Keep one route for several countries:** create regional groups such as Europe and USA, then use the required group in rules. To keep all exits inside a region, leave its reserve disabled or choose a reserve that respects the same requirement.

**Deploy your own VPN:** choose Deploy VPN, enter your VPS SSH access details, choose an offered protocol and review advanced settings. Deployment creates the server configuration and personal connection. You supply the VPS; FreedomGate does not purchase hosting. Deleting a gateway row is not a substitute for cancelling a VPS with the hosting provider.

**A site fails through an otherwise working gateway:** open Diagnostics, select domains/checks and explicitly start. Read the failing step and compare with [Connections](connections.md). Opening the dialog itself starts no test. Download its JSON report if you need technical evidence.

## FAQ

**Will turning on a VPN send every device through it?** No. Rules/default routes choose the exit; router forwarding decides which devices reach FreedomGate.

**Is a green latency marker enough?** No. Check the failing service through that gateway and inspect diagnostics.

**Can I route a single download through several VPNs for extra speed?** Connection balancing distributes connections; it does not bond one transfer across exits.
