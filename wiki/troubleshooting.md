# Troubleshooting internet access

**English** | [Русский](troubleshooting.ru.md)

[All guides](README.md)

## Start with one device and one new request

Keep an ordinary site and the failing service as two separate tests. Note the device's current IP and whether it is using home Wi-Fi, mobile data or another VPN. After changing routing, reconnect the application: an existing connection can keep its old path.

| Symptom | What to check first |
| --- | --- |
| Nothing opens, including through Direct | The host's uplink, the router/provider connection and DNS. A listed Direct row is not proof of internet access. |
| FreedomGate opens sites, a client does not | Client DNS and forwarding to FreedomGate, return route, and whether source IPs are preserved. |
| Only some services fail | The first matching rule, the group's actual member/reserve and the service's response through that exit. |
| The connection is visible but no page loads | Response bytes, DNS, protocol compatibility and the outgoing path. An authenticated access-point client is not a complete internet test. |
| A local name fails | Its switch/target, use of FreedomGate DNS and reachability of the target from the client. |
| A whole subscription stopped working | Refresh the source and inspect its error/missing records. Automatic recovery has a cooldown and cannot create a working provider server. |
| Works on LTE but not Wi-Fi | Compare the same key/app on both networks. Check Wi-Fi routing, DNS, IPv6 and required TCP/UDP reachability before concluding that a key is invalid. |

## Check the path, not just the rule name

In [Connections](connections.md), find the **new** request from the correct device. Check the matched rule and gateway chain. General blocks come first; a dedicated device route precedes domain/IP routes; other rules use their displayed order. A general Google preset can include YouTube domains. A regional group's reserve can leave the selected region.

If no matching request is observed, check the router and client path first. Do not infer a specific dropped hop from a timeout or a missing connection record.

## Check DNS without changing everything

A client using fake IP needs both DNS and connections to pass through the same FreedomGate. Remove conflicting manual DNS entries, renew DHCP and check browser/OS encrypted DNS. Changing only the gateway or only DNS is insufficient. Two proxy systems must not allocate the same synthetic address range. [DNS guide](dns.md).

## Collect useful evidence

Run [gateway diagnostics](gateway-diagnostics.md) for the failing service, with additional comparisons only when relevant. For an update/settings failure use [system logs](logs.md). Keep the time, device IP, rule and result; redact keys, subscription URLs and personal destinations before sharing a report. A service may block a proxy exit, but a timeout alone does not establish that cause.
