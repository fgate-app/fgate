# Gateways, subscriptions and groups

**English** | [Русский](gateways.ru.md)

[All guides](README.md)

A gateway is a way to reach the internet. Add configurations from a provider, deploy a server on your VPS, or use built-in exits. A group provides a stable routing target while its underlying gateways change.

## Bulk actions

The selection button next to the filter adds row checkboxes. The header checkbox selects all eligible rows matching the current filter. A floating action bar shows the selected count at the bottom of the table. Switches remain visible on desktop and are hidden during selection on mobile.

Gateways and groups support bulk enabling, disabling and deletion. Built-in gateways cannot be selected for bulk actions; manage them individually. Auto cannot be deleted. Including a protected item disables deletion. Selected dependent items can be deleted together; references from rules or unselected items prevent deletion. Deletion always requires confirmation.

Subscription gateways also support refresh, with each source subscription fetched once. In the subscriptions table, enabling or disabling controls automatic updates without changing gateway states. Removing a subscription keeps its imported configurations. After a partial refresh failure, unsuccessful rows remain selected.


## Gateway list

Use **+** to add a configuration, a subscription or deploy a VPN. Import a connection link, supported JSON/YAML or a configuration bundle; for a bundle, choose which connections to add. Supported formats include Shadowsocks, VLESS, VMess, Trojan, Hysteria 2, TUIC, WireGuard and Clash/mihomo; available features depend on the engine and configuration. Xray VLESS accepts supported legacy nested and flat settings, with one server and user per imported connection. Unsupported or mixed options are rejected.

Use the row switch to enable or disable a gateway. Click its name to edit; use **…** for the available actions, including diagnostics. A warning icon collects reasons requiring attention; read its tooltip. Reachability, exit country/provider/IP and latency describe different things. A successful latency check does not guarantee every site will open.

**Direct** is always present. **DPI bypass** changes direct traffic and does not hide your public IP. Tor, Lantern and Geph are built-in gateways rather than connections you add repeatedly with +. Tor uses Snowflake by default and carries TCP; Lantern's current integration uses external proxies; Geph requires an account/key. Their current integrations are not general UDP/QUIC exits.

## XHTTP

Keep your provider's XHTTP settings unless you have a reason to change them. The manual VLESS editor includes the mode, connection pool and additional JSON options under **Advanced settings**. When editing HTTP/2 parameters (`h2Params`), use supported Xray field names and numeric values; timeouts are in nanoseconds. Invalid manual changes are rejected before saving. Existing and subscription configurations remain unchanged. Smaller buffers are not automatically faster, so FreedomGate does not replace the provider's values with a universal tuning profile.

## NaiveProxy

Use **+ → Add config** to paste a `naive+https://` or `naive+quic://` link, import a mihomo YAML/JSON configuration with `type: naive`, or choose **Manual → NaiveProxy** and enter the server, port and credentials. NaiveProxy records can also come from subscriptions and be used in ordinary rules and groups.

Requires mihomo **1.19.36 or later with NaiveProxy support**. Update mihomo in Modules if an older version is installed. NaiveProxy runs inside mihomo; there is no separate module to install. A rejected configuration keeps the previous running configuration.

HTTPS is the default and verifies the server certificate. SNI and advanced options are available when required by your provider. A private certificate authority must be supplied as inline PEM in advanced JSON (`ca`); a local file path and disabling certificate checks are not supported. QUIC needs UDP on the path to the server and cannot use Tor, Lantern or Geph as its outer gateway. HTTP is available for explicitly configured unencrypted connections.

UDP forwarding is off by default. Enable it only with a server that supports UDP over TCP and the matching advanced options; an ordinary NaiveProxy server should not be assumed to support UDP. This integration does not provision a NaiveProxy server on your VPS.

## Snell and Sudoku

Import the provider's mihomo YAML/JSON or select **Manual → Snell / Sudoku**. The same configurations can arrive in subscriptions and be used in rules, groups and backups. This update does not add provider-specific share-link formats or automatic server deployment for these protocols.

For **Snell v6**, choose version 6, enter the PSK and, if supplied, the user key. New manual Snell connections default to v6; existing connections retain their version, including the old implicit default. The PSK must contain 12–255 UTF-8 bytes; the optional user key is at most 255 bytes. Advanced JSON holds `mode` and other supported options. Keep `mode: default` unless the server requires otherwise; `unsafe-raw` disables encryption. The older simple-obfs HTTP/TLS modes cannot be used with v6.

For **Sudoku v2**, enter your private key in Key and the server's public key in Server public key. Both are 32-byte unpadded base64url keys supplied by the server administrator. Leaving the server public key empty selects v1, where Key is the shared key. Additional v2 JSON can contain `padding-rate` (0–1, including fractions), `conns` (default 2; maximum 64), and `udp-mode`:

- `on`: the standard TCP/UDP transport selection.
- `off`: carry sessions over TCP, including UDP destinations inside the session. It does not disable UDP destinations.
- `force`: require UDP transport; it cannot be wrapped in a TCP-only gateway such as Tor, Lantern or Geph.

Version 1 HTTP-mask settings cannot be copied unchanged into v2. Only supported v2 `httpmask` settings are accepted. Snell v6 and Sudoku v2 require mihomo 1.19.36 or newer; older kernels are rejected before changing the active configuration.

**Migrating old Sudoku padding settings:** `padding-min`/`padding-max` remain in stored configurations and backups for older cores. New mihomo versions have replaced them with `padding-rate`. Choose that value explicitly and remove the old fields before upgrading: the settings are not equivalent, and FreedomGate refuses to lose them silently.

## Subscriptions

Add the provider's URL through **+ → Add subscription**, preview the downloaded configurations and select records. They appear in the common gateway list. The Subscriptions tab appears when there is a subscription.

In the subscription menu, use Edit/settings to change its name, update interval and enabled records; Refresh fetches a new file now. Intervals are 1, 3, 6, 12 or 24 hours. A blocked download is retried through available gateways. Disabling an in-use record requires confirmation.

Manual and scheduled refreshes compare the downloaded connections with the saved configurations. If nothing has changed, FreedomGate records the check without rewriting configurations or reapplying routing. Formatting changes and a different server order alone do not interrupt connections.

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
