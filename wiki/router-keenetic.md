# Keenetic: connect FreedomGate

**English** | [Русский](router-keenetic.ru.md)

[All guides](README.md)

Choose a topology before changing the router. A separate FreedomGate Wi-Fi network requires the fewest Keenetic changes. To keep clients on Keenetic Wi-Fi and select their internet path using Keenetic policies, an additional Ethernet connection to FreedomGate's client network is a practical alternative.

The recipe below follows Keenetic's documented Ethernet/connection-policy capabilities. It has **not** been verified on a physical Keenetic in this project. Menu names and capabilities depend on the model and KeeneticOS version. A Keenetic acting only as a Wi-Fi bridge cannot replace the upstream router's routing configuration.

## Option A: devices join FreedomGate Wi-Fi

Leave Keenetic as the normal internet router. Connect FreedomGate's uplink to it, enable FreedomGate's own Wi-Fi/DHCP network, and join that network on selected devices. Detailed steps: [Initial setup](initial-setup.md). Keenetic does not need domain lists or per-device routing for these clients.

## Option B: FreedomGate as an additional Ethernet internet connection

Example: Keenetic LAN `192.168.10.0/24`; FreedomGate uplink on that LAN; FreedomGate's separate wired client subnet `10.20.0.0/24`, gateway `10.20.0.1`. Subnets must not overlap.

1. Save Keenetic's configuration and retain management access via its normal LAN. Leave the original ISP connection unchanged.
2. Enable FreedomGate's separate wired client network/DHCP on a second Ethernet interface or an OS-configured VLAN. It must be separate from its uplink.
3. Connect that client interface to a spare Keenetic port configured as an additional **internet** connection, not bridged into the home LAN. For a shared cable, both ends must already have matching VLAN separation; do not reuse the untagged home LAN blindly.
4. On Keenetic's Ethernet Internet page, create the additional connection, enable internet use and receive IP settings from FreedomGate by DHCP. Alternatively configure an unused address in its client subnet with gateway/DNS `10.20.0.1`.
5. Create a connection policy named FreedomGate and include only this additional connection. Assign **one** registered test device. Keep FreedomGate's own uplink device and router management in their ordinary policy to prevent a loop.
6. Check the test device's DNS path. Set it to the intended FreedomGate resolver through the chosen device/segment DNS configuration where possible; remove conflicting manual/encrypted DNS. A policy selecting an internet connection does not by itself prove where DNS queries go.
7. Test ordinary and routed sites, then verify the gateway/rule in FreedomGate. Review IPv6 separately before assuming every connection uses this path.

Keenetic's [connection-policy guide](https://support.keenetic.com/titan/kn-1811/en/26776-internet-access-for-specific-devices-via-different-connections.html) describes assigning selected devices to an internet connection. Its [internet guide](https://support.keenetic.com/buddy-6-se/kn-4410/en/13228-internet.html) covers Ethernet/VLAN connection options. If NAT is applied on this additional WAN, FreedomGate sees the Keenetic connection address rather than each original client; individual device rules then belong on Keenetic or require a separately designed routed, source-preserving topology.

## Same-LAN transit

A static destination route alone is not the same as a per-device source route. Do not add only routes for selected website IPs and expect FreedomGate's domain rules to control the whole client. Same-LAN transit needs a supported way to send the chosen device's traffic to FreedomGate, preserve original IPs, deliver DNS and return replies correctly. This requires checking the actual model/firmware or another upstream router; it is not an automatic FreedomGate integration.

## Roll back

Return the test device to its original Keenetic internet policy and restore its prior DNS. Renew its lease/reconnect and verify ordinary access. Only then disable the additional connection if no other device needs it. Keep the original ISP connection available throughout the test.

## FAQ

**Will FreedomGate see each device?** On its own Wi-Fi, yes according to observed/local-client data. In the additional-WAN scheme, NAT can merge them into one Keenetic source. Use source-preserving transit if per-device policies in FreedomGate are essential.

**Can I keep Keenetic's Wi-Fi?** Yes, with an appropriately configured additional connection/policy. Devices joining FreedomGate Wi-Fi are a different topology.

**Do I need to move site lists into Keenetic?** Not for traffic forwarded to FreedomGate. A Keenetic policy selects the connection; FreedomGate selects service routes after receiving the traffic.

**Why not change the main default route immediately?** It can also capture FreedomGate's own upstream requests and interrupt the network. First isolate one client and keep a working rollback path.
