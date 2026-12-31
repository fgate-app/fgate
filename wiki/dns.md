# DNS and filtering

**English** | [Русский](dns.ru.md)

[All guides](README.md) · [Settings](settings.md)

Choose resolvers from the catalogue or add your own. Adding, removing or changing the route of a resolver saves its list automatically, including bootstrap and proxy-address resolvers. Other mihomo options use their separate Save and apply button. If saving a list fails, the previous list is restored and an error is shown. Manage AdGuard Home and filter subscriptions here. Enable or disable filtering with the offered switch; the module being installed is different from filtering being active.

New configurations use **fake IP**: the system gives a site a synthetic address and remembers its name. Both DNS queries and connections to these addresses must pass through FreedomGate. Tor/Lantern/Geph do not automatically change the whole network's DNS mode when enabled. A synthetic range must not overlap other local/proxy ranges or be bypassed by the router.

**Recipe: websites fail after switching a device.** Check the device's actual DNS, including manual entries and browser/OS encrypted DNS. Renew DHCP or reconnect. DNS pointing to the old router can make domain routing fail even when ordinary connectivity exists. Do not add a public secondary resolver as an assumed safe substitute: it can bypass the intended path/filter.

**Recipe: too much is blocked.** Inspect blocked requests and the matching filter/rule before changing it. A general DNS block has priority over a chosen VPN route. Review both AdGuard filters and your global Block rules.
