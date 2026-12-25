# Network Architecture

**English** | [Русский](network-architecture.ru.md)

[All guides](README.md)

The map shows how devices, rules, groups and gateways are connected. It is useful for understanding the configuration without opening each row in a table.

## How to use the map

Search for an object, move around the map and change its scale. Follow links from a device through its assigned route to the exit. Routing blocks are placed below regular routes; disabled rules, groups and gateways appear after enabled ones.

The map represents configured relationships. A line is not proof that a particular request travelled along it. Use [Connections](connections.md) to establish the actual path.

## Recipe: why did a site use the wrong gateway?

1. Find the client on the map and check its dedicated device route.
2. In [Rules](rules.md), inspect enabled domain rules in order. A broad service list can include the requested site.
3. Check the group's current gateway and any explicitly allowed reserve.
4. Open a new request and compare its connection record: source device, domain, matched rule and chain.

An address or country in a gateway's name is not evidence of its actual exit location. Regional groups use a measured exit country; see [Gateways](gateways.md).

## FAQ

**Does the map show the exact path of every packet?** No: it shows configured relationships. Inspect a connection record for an observed request.

**Can a correct-looking map coexist with a broken internet path?** Yes. Router forwarding, DNS, a gateway or the destination site can fail independently.
