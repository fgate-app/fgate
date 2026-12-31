# Gateway groups

**English** | [Русский](gateway-groups.ru.md)

[All guides](README.md) · [Gateways](gateways.md)

A group puts several exits behind one routing target. A rule can keep pointing to it while membership and the active gateway change.

## Create and configure a group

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

## Review reserves

A reserve can take traffic outside the chosen country or VPN. Review nested groups too; Direct and DPI bypass do not hide the provider IP.

[Shared table actions](working-with-tables.md).

## Availability and selection are different

A disabled or empty group cannot provide a route. A route pointing at an unavailable/disabled exit is not silently replaced by Direct. Only an explicitly permitted reserve/fallback can change that behaviour.

Manual selection keeps the chosen member; it is not automatic failover. Balancing can use round robin, consistent hashing or sticky sessions. Advanced check defaults are an interval of 60 seconds, timeout of 5000 ms and switching tolerance of 30 ms. Changing the check URL can change which exits appear available; success for that URL does not prove access to every service.

## FAQ

**Does balancing bond several VPNs for one download?** No. It distributes separate connections.

**Can a regional group be empty?** Yes. Membership uses measured exit country rather than a flag or server name.
