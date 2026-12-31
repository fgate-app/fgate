# Network settings

**English** | [Русский](network-settings.ru.md)

[All guides](README.md) · [Settings](settings.md)

Choose the uplink interface that reaches your router/provider. A client Wi-Fi network, a separate wired/VLAN client network and transit forwarding can coexist when their interfaces and address ranges are valid.

- **Own network:** FreedomGate provides addressing/DHCP/DNS for devices connected to its client interface.
- **Transit gateway:** the main router keeps DHCP and sends selected traffic through FreedomGate. Set the transit interface, return gateway and default transit route. Automatic detection does not configure the router for you; optional subnet restrictions limit which sources are accepted.

Save/apply can interrupt access. Retain a management path and start with one test device. Ensure replies have a valid return path. Do not send FreedomGate's own internet traffic back to itself.

Recipes: [MikroTik](router-mikrotik.md), [Keenetic](router-keenetic.md), [Wi-Fi/VLAN setup](initial-setup.md).

## Automatic transit discovery

Automatic mode accepts eligible forwarded client traffic arriving on the chosen transit interface. It does not scan every subnet, create router rules or make idle devices appear online. Manual subnet mode narrows allowed source networks; include each client subnet you intend to route. Names for transit devices attach to their IP, so reserve addresses on the DHCP router.

For fake IP, both DNS and traffic must reach this FreedomGate; do not bypass its synthetic address pool. The managed transit forwarding path is IPv4. Client IPv6 can still take another router path: check it separately rather than assuming IPv4 rules cover it. [DNS](dns.md) · [Troubleshooting](troubleshooting.md).
