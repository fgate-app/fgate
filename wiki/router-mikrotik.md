# MikroTik: route a device through FreedomGate

**English** | [Русский](router-mikrotik.ru.md)

[All guides](README.md)

This recipe uses RouterOS 7 policy routing without maintaining website address lists on the router. Domain/service rules stay in FreedomGate. The individual-client transit approach has been used on the project test network; the example addresses below must be replaced with yours. It is not a tested one-click migration of every RouterOS configuration.

## Example topology

| Object | Example |
| --- | --- |
| MikroTik, DHCP/default router | `192.168.10.1` |
| FreedomGate, reserved LAN address | `192.168.10.2` |
| Test client, reserved address | `192.168.10.50` |
| Home LAN | `192.168.10.0/24` |

A separate Wi-Fi access point can bridge clients into this LAN. Configure the router doing DHCP/routing, not just the Wi-Fi access point. Export the MikroTik configuration, use WinBox Safe Mode and retain an ordinary management connection before changing routing.

## 1. Prepare FreedomGate

Under Settings → Network, enable transit on its LAN interface, set return gateway `192.168.10.1` and choose the default transit route. Automatic detection is sufficient for this recipe. Check a working exit in Gateways. Leave your own client Wi-Fi/DHCP network enabled if you also use it; keep its subnet separate.

## 2. Prepare RouterOS

Create a new table and its default route. Create the two source rules **disabled** first:

```routeros
/routing/table add name=fgate-demo fib
/ip/route add dst-address=0.0.0.0/0 gateway=192.168.10.2@main routing-table=fgate-demo comment="FGATE-DEMO route"
/routing/rule add src-address=192.168.10.50/32 dst-address=192.168.10.0/24 action=lookup-only-in-table table=main disabled=yes comment="FGATE-DEMO local"
/routing/rule add src-address=192.168.10.50/32 action=lookup-only-in-table table=fgate-demo disabled=yes comment="FGATE-DEMO client"
```

Use a unique table/comment prefix if these names already exist. Add equivalent **client-scoped local-destination rules before the catch-all** for any other LANs the client must reach. Do not put the configured fake-IP pool among bypass destinations. Keep the local rule ahead of the client catch-all and inspect existing routing/mangle rules before enabling anything. In RouterOS, marks and routing-rule order can affect whether your rule is reached. The custom table's next hop must resolve through main. See the [official policy-routing guide](https://manual.mikrotik.com/docs/user-guides/routing-and-networking-protocols/routing-decision/).

Exclude this client's connections, in both directions, from FastTrack according to your firewall policy. Do not add a blanket accept that bypasses your security rules. FastTrack operates with the main table and can defeat policy routing; see [MikroTik's packet-flow guide](https://manual.mikrotik.com/docs/firewall-and-quality-of-service/packet-flow-in-routeros/).

Check NAT: traffic sent from the client to FreedomGate must retain the client's original IP. Do not add a general LAN masquerade for this hop. Also preserve normal internet/NAT behaviour for FreedomGate's own outgoing connections.

## 3. DNS and activation

For the first test, set the client's DNS to `192.168.10.2`, removing old manual resolvers. After a successful test you can distribute it with the appropriate DHCP option for the device/segment. Reconnect the client or renew its lease and check the actual received DNS. Router DNS interception and browser/OS encrypted DNS can override it.

Only after the checks, enable the two prepared rules in WinBox or with:

```routeros
/routing/rule enable [find where comment~"^FGATE-DEMO "]
```

Open an ordinary site and a service with a VPN rule. In FreedomGate Connections, confirm the source is `192.168.10.50` and inspect the matched rule and exit. Confirm that the host running FreedomGate still reaches the internet independently. Reconnect the test client's old sessions if they retain a previous route.

This recipe covers IPv4. IPv6 needs a separate deliberate policy; otherwise it can take a different path. Do not describe the client as fully routed through FreedomGate until you have checked both families or disabled IPv6 for the test client/segment.

## Roll back

Disable only the added source rules:

```routeros
/routing/rule disable [find where comment~"^FGATE-DEMO "]
```

Restore the client's previous DNS and renew its lease/reconnect. Verify the previous internet path before committing Safe Mode. Leave unrelated router rules untouched.

## FAQ

**Can I switch the whole LAN with one rule?** A source-subnet rule is possible, but do not simply replace `/32` with `/24`: exclude FreedomGate itself, the router and management traffic first. Otherwise the host's own outbound requests can loop back through itself. Review other LANs, mangle, NAT, IPv6 and DNS separately; start with one client.

**Do I need website address lists?** Not for this recipe: the router sends the selected client's external traffic to FreedomGate, which evaluates the domain/IP rules.

**Why do requests have the router's IP?** Check NAT between the client and FreedomGate. With hidden source addresses, per-device policies cannot identify the original clients.

Related: [Rules](rules.md), [Clients](clients.md), [DNS and network setup](settings.md#network).
