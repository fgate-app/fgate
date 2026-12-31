# DNS and filtering

**English** | [Русский](dns.ru.md)

[All guides](README.md) · [Settings](settings.md)

Choose resolvers from the catalogue or add your own. Adding, editing or removing a resolver saves that list automatically. A route can be selected for ordinary, fallback and proxy-address resolvers. Bootstrap accepts IP addresses only and has no gateway selector. Other mihomo options use their separate Save and apply button. If saving a list fails, the previous list is restored and an error is shown. Manage AdGuard Home and filter subscriptions here. Enable or disable filtering with the offered switch; the module being installed is different from filtering being active.

New configurations use **fake IP**: the system gives a site a synthetic address and remembers its name. Both DNS queries and connections to these addresses must pass through FreedomGate. Tor/Lantern/Geph do not automatically change the whole network's DNS mode when enabled. A synthetic range must not overlap other local/proxy ranges or be bypassed by the router.

**Recipe: websites fail after switching a device.** Check the device's actual DNS, including manual entries and browser/OS encrypted DNS. Renew DHCP or reconnect. DNS pointing to the old router can make domain routing fail even when ordinary connectivity exists. Do not add a public secondary resolver as an assumed safe substitute: it can bypass the intended path/filter.

**Recipe: too much is blocked.** Inspect blocked requests and the matching filter/rule before changing it. A general DNS block has priority over a chosen VPN route. Review both AdGuard filters and your global Block rules.

## What each resolver list does

| List | Purpose |
| --- | --- |
| Main resolvers | Resolve ordinary site names. A resolver's selected gateway controls the path to that DNS server. |
| Fallback | Additional resolvers used according to mihomo's fallback policy; this is not simply “try the second only if the first is offline”. |
| Bootstrap | Find the IP of a DNS server whose own address is a hostname, before contacting it. This list accepts plain IP addresses, without a VPN route. |
| Proxy-server resolvers | Resolve proxy server hostnames when configured. This is separate from looking up a website through a proxy. |

DoH/DoT encrypt DNS requests to the resolver. Sending DoH through a VPN additionally changes the path and source IP seen by that resolver; it does not force the website itself to use that VPN. Conversely, selecting a VPN in a website rule does not automatically give its DNS resolver the same route. The advanced **Respect rules** option applies routing rules to connections to DNS servers; it is not a per-website DNS guarantee.

Bootstrap traffic to plain IP resolvers is not protected by DoH. Choosing two bootstrap IPs does not guarantee correct answers if one is intercepted; a server can answer promptly but falsely. Latency only checks reachability, not the truth of every DNS answer. The current bootstrap editor cannot wrap these requests in a gateway.

The host operating system has its own DNS configuration. FreedomGate's resolver settings configure its managed DNS path, not every host process or every application's built-in DNS. Do not interpret this page as a guarantee of no DNS leaks across all clients and IPv6 paths.

## Local names and ports

Manage `fgate.home` and your own aliases in [Rules → Local routes](rules.md#devices-and-local-routes). DNS maps names to addresses, not to web ports: for a service on port 8123 use `http://cctv.home:8123`. Publishing it as just `http://cctv.home` needs a separately configured web proxy; FreedomGate does not currently provide that automatic publishing feature.

## FAQ

**Is disabling AdGuard filtering the same as stopping DNS?** No. With protection off, the DNS service can still resolve names and serve local aliases. Stopping the service can break clients that use it. Routing Block rules are separate and can still reject matched connections.

**Can a public secondary DNS fix everything?** It can also bypass filtering/name matching. First establish which resolver and route the client is actually using; see [troubleshooting](troubleshooting.md).

Reference: [mihomo DNS settings](https://wiki.metacubex.one/en/config/dns/). FreedomGate exposes a controlled subset of engine options.
