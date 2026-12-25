# Connections

**English** | [Русский](connections.ru.md)

[All guides](README.md)

Use this section to answer what a device is accessing and which rule and gateway were actually used. It contains Active, Closed and Blocked views.

## Inspect traffic

Use the table filter for a device/IP, access point/key, destination, route or network. Click a row to see its details: source, hostname/IP, protocol, transferred bytes, matched rule and gateway chain where available. Missing domain metadata can limit an explanation: an IP can host several sites.

For active connections, authorised users can close a connection using its action and confirmation. This interrupts that connection; it does not create a permanent blocking rule. Closed and blocked records help investigate recent events rather than providing an unlimited historical packet archive. If a blocking source or engine is unavailable, the page indicates incomplete data.

## Recipe: a site is using the wrong exit

1. Check the device's current IP; a changed DHCP address can bypass an IP-based rule.
2. Start a new request and find its record.
3. Inspect any dedicated device route, then the first matching domain/IP rule, including expanded preset contents.
4. Compare the chain with the selected group's current gateway and reserve.

The name of a rule does not define its full contents. For example, a general service preset may also contain a video service's domains. [Rule order](rules.md#priority) matters.

## Recipe: the client connects but nothing loads

Check whether requests reach the entry, then whether the connection has response bytes. Verify DNS uses FreedomGate when fake IP is enabled, and inspect the chosen outgoing gateway. Test an ordinary site as well as the failing service. A timeout alone does not prove blocking at a particular router or provider.

[Network Architecture](network-architecture.md) shows configured relationships; this section shows observed requests. Administrative update/login events are in [Settings → Logs](settings.md#logs), not this table.

## FAQ

**Does closing a connection block the site?** No. Create an appropriate rule if you need a persistent block.

**Why is there only an IP instead of a domain?** The request may not contain usable hostname information or DNS may have bypassed FreedomGate. Do not infer a unique site from a shared IP.
