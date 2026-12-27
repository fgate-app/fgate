# Rules

**English** | [Русский](rules.ru.md)

[All guides](README.md)

Rules choose a gateway or group for traffic, or block it. They work only for devices whose traffic actually reaches FreedomGate. DNS and forwarding must also be configured; a rule does not reconfigure your router.

## Bulk actions

All three rule tables provide a selection button next to the filter. The header checkbox selects all eligible rows matching the current filter. The floating action bar enables, disables or removes selected rules; deletion requires confirmation. The system name fgate.home can be enabled or disabled, but cannot be deleted.

Selection does not change rule order or open the editor when a name is clicked. Switches remain visible on desktop and are hidden until selection mode ends on mobile. Switching tabs clears the selection; filtering removes hidden rows from it.


## Domains and IPs

Create a rule with **+**, give it a name and enter addresses as tags. Suggestions search service-list names and entries inside lists; an entry match is shown below the list name. Press Enter or choose Add to use your own entry. The **+** beside the field offers a preset picker and file upload (one entry per line).

A preset is one coloured tag with its record count; your own entries are grey. Preset references survive library updates, so you do not have to edit every rule after a list update. Duplicates are removed. Service lists and advertising/tracking lists are separate choices. The text-view button shows the final list read-only; toggle it to return to tag editing.

Leave Devices empty to apply the rule to everyone. Otherwise add active/named devices or enter the IP of a future device. The device column appears only when at least one rule has a device restriction.

| Example | Meaning |
| --- | --- |
| `example.com` or `domain:example.com` | Domain and its subdomains. |
| `full:example.com` | Exact hostname only. |
| `*.example.com` | Wildcard subdomains; use an ordinary domain if you also need the root. |
| `com` or `рф` | A whole domain suffix; Unicode domains are converted automatically. |
| `192.0.2.10`, `192.0.2.0/24`, `2001:db8::/32` | An IP or network. Documentation examples are not real service networks. |
| `keyword:example` | A substring in the hostname. |
| `regexp:^.*\.example\.com$` | A supported hostname regular expression. |
| `exclude:video.example.com` | Exclude this domain/subdomains from this rule, including its presets. |
| `exclude:full:example.com` | Exclude the exact hostname from this rule. |

An exclusion affects its own rule; it is not a separate allow rule and does not override DNS blocking or other rules. Prefer explicit domains over complex patterns when possible.

## Priority

General DNS blocks and AdGuard filtering run before connection routing. A dedicated device route takes precedence over domain/IP routing. Remaining applicable rules are evaluated top to bottom, first match wins; broad suffixes follow more specific entries where the compiler applies that ordering. The UI keeps global DNS-block rules in their priority section. A warning beside a rule name explains a known overlap or unavailable route; read its tooltip. No warning does not prove that no overlap exists.

Drag rows or use their move controls to change editable order. Verify an actual new request in [Connections](connections.md).

## Devices and local routes

The Devices tab assigns **all** traffic of an IP/MAC to a gateway/group. Use a device restriction inside a domain rule if you want only selected sites for that device. Keep DHCP addresses stable when using IP-based assignments.

Local Routes maps a local hostname alias to its target. This is different from choosing a VPN for a public website. Avoid overwriting public service names unless you intend to change their resolution.

`fgate.home` is a system name for this FreedomGate device. Its address is selected automatically, and its switch enables or disables the name. It works from both the FreedomGate client network and the transit network when clients use FreedomGate DNS (directly or through the router). After restoring a backup on another device, the name uses that device’s address; the switch state is preserved.

Other local names remain editable. They work even with AdGuard protection disabled, but the DNS service must be running. An alias can point to another local alias; FreedomGate resolves that chain before applying it. The destination must still be reachable from the client. CIDR entries describe networks and do not create a single DNS answer. External DNS or an application’s own encrypted DNS will not automatically know these names.

## Recipes

**YouTube through USA, other sites through your usual exit:** create a YouTube preset rule and choose the USA group. Check dedicated device routes and broader earlier service lists if it does not match.

**One device, one service:** create the service rule, add the device in its Devices field, then choose the gateway. Do not add a whole-device route unless all its traffic should use that exit.

**Block an advertising list for everyone:** choose its advertising/tracking preset, leave Devices empty and select Block. This is a general DNS block. A device-specific block instead applies to that device's matched traffic. Applications with their own DNS/direct IPs can behave differently.

## FAQ

**Why does a service rule not match?** Check a dedicated device assignment, earlier overlapping presets, the client DNS and whether the request includes a hostname.

**Does an exclusion override all blocking?** No. It excludes entries only from its own rule; DNS filtering and other rules still apply.
