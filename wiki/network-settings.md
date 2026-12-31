# Network settings

**English** | [Русский](network-settings.ru.md)

[All guides](README.md) · [Settings](settings.md)

Choose the uplink interface that reaches your router/provider. A client Wi-Fi network, a separate wired/VLAN client network and transit forwarding can coexist when their interfaces and address ranges are valid.

- **Own network:** FreedomGate provides addressing/DHCP/DNS for devices connected to its client interface.
- **Transit gateway:** the main router keeps DHCP and sends selected traffic through FreedomGate. Set the transit interface, return gateway and default transit route. Automatic detection does not configure the router for you; optional subnet restrictions limit which sources are accepted.

Save/apply can interrupt access. Retain a management path and start with one test device. Ensure replies have a valid return path. Do not send FreedomGate's own internet traffic back to itself.

Recipes: [MikroTik](router-mikrotik.md), [Keenetic](router-keenetic.md), [Wi-Fi/VLAN setup](initial-setup.md).
