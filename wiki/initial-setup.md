# Initial setup

**English** | [Русский](initial-setup.ru.md)

[All guides](README.md) · [Installation](installation.md) · [Features](features.md)

## First sign-in

After [installation](installation.md), open `http://<device-local-IP>/` from a computer or phone on the same network. Create the first administrator account: it becomes the system owner with full access. Keep the username and password.

The setup wizard opens on first launch: create the owner account and choose the language, check connections, configure the network and DNS filtering, then review service routes and apply. You can add a configuration or subscription during connection checks. Skip opens the panel for manual setup. The wizard is also available under Settings → System → Maintenance; there it starts with connections. The steps below explain manual setup and router integration.

## Add a connection

1. Open **Gateways** and click “+”.
2. Import a configuration from your VPN provider, or add a subscription URL and select the connections you want. Supported protocols also have settings for your own server.
3. Open the gateway diagnostics, select the checks and explicitly start them. Wait for the result before assigning routes.

Direct means access without an external VPN. DPI bypass also uses a direct path and does not change your public IP. Tor, Lantern and Geph have [limitations](gateways.md); enabling one does not confirm that every application will work.

## Check DNS

Under Settings → DNS, check the selected resolvers and name resolution. Use the existing resolver and pool picker if needed. New settings use fake IP: clients receive synthetic addresses that FreedomGate associates with site names. Client traffic to these addresses must pass through FreedomGate; forwarding DNS alone is insufficient.

Check the existing settings first. Enabling a gateway should not require arbitrarily changing DNS mode for the whole network. For transit mode, account for the fake-IP range restrictions below.

## Connecting devices

Choose a transit gateway for your existing LAN or a separate FreedomGate client network over Wi-Fi, Ethernet, or VLAN. These modes can run together. FreedomGate provides DHCP and DNS in its own client subnets; the main router retains DHCP in the transit network.

Interface names below are examples; choose the actual interfaces in the UI. Client subnets must not overlap with each other, your home LAN, or VPN networks. Keep management access through the normal home network and back up your router settings before applying changes.

### Transit gateway for an existing LAN

Your router keeps the existing network and DHCP, but forwards selected devices through FreedomGate. This mode does not require a separate client port or VLAN on FreedomGate.

1. Assign FreedomGate a stable LAN address. Back up router settings and retain a management path.
2. Under **Settings → Network**, enable the transit gateway, select the existing LAN interface, and enter the router address as the return gateway. Choose the default route for traffic that matches neither device nor domain rules.
3. Keep automatic client detection, or restrict accepted source subnets if required. This restriction does not configure the router's routes.
4. On the router, forward one test device through FreedomGate. Preserve access to local networks. Exclude this traffic from acceleration rules that bypass policy routing, if applicable.
5. Preserve original client IPs: NAT between clients and FreedomGate hides individual devices and prevents their rules from matching. Replies must return through the router without creating a routing loop.
6. Assign FreedomGate as the client's DNS through DHCP or manually. Remove old manual DNS overrides, renew the lease, and check for router DNS redirection. Browser encrypted DNS may also bypass this path.
7. Test several sites, DNS, and connections showing the test client's IP in FreedomGate. Confirm the expected routing rule before adding more devices.

Both routing and DNS are required: sending only DNS to FreedomGate does not route all traffic through it. The router must support the required routing; automatic MikroTik/Keenetic setup is not available. Selected-client operation has been tested with MikroTik; other routers have different settings and capabilities.

New DNS settings enable fake IP with `198.18.0.1/16`; saved ranges are not changed automatically. When fake IP is selected, FreedomGate rejects known local-network overlaps before applying it to transit. Turning Tor, Lantern or Geph on does not change the selected DNS mode. Check external router rules separately.

When fake IP is used (including with Tor enabled), its pool must not match the router's local-network bypass rules. For example, a pool inside `10.0.0.0/8` conflicts with a bypass for that network; the working transit setup used `198.18.0.1/16`. Also check for overlaps with other proxies and networks. Do not route FreedomGate's own outbound connections back to itself.

### Option 1: a standalone Wi-Fi access point

This is the simplest starting point. Your router continues to work normally, while selected devices join FreedomGate's separate Wi-Fi network.

```text
Internet → home router → Ethernet → FreedomGate → its Wi-Fi → devices
```

1. Connect the Linux host to your home router by Ethernet. Confirm that the host itself has Internet access. Its Ethernet address and default route are configured in the OS; FreedomGate does not establish an ISP connection automatically.
2. Open **Settings → Network**. Select the Ethernet interface connected to your router, such as `eth0`, as **Uplink**.
3. Choose a Wi-Fi interface such as `wlan0` for the client output and select **Access point** as its type. Both adapter and driver must support AP mode. Do not simultaneously use this interface as the host's Wi-Fi uplink.
4. Set an SSID and password. For example, use `10.20.0.1/24` as the client subnet and `10.20.0.100`–`10.20.0.200` as the DHCP range. Leave the additional wired client network disabled initially.
5. Choose **Save and apply**. Join the new SSID with one device using automatic IP and DNS settings.
6. Confirm that it receives an address from that range, uses `10.20.0.1` as its gateway, and opens several websites. Add a test domain rule through a working VPN and confirm the route in Connections.

Leave the home router's DHCP enabled: it serves a different network. The access point still requires an Internet uplink.

### Option 2: a client VLAN through your router

A managed router or switch can connect wired clients to FreedomGate. One cable can carry both the regular uplink and a separate client VLAN.

```text
Router's home LAN ── untagged ──┐
                               ├── one cable ── FreedomGate eth0
Client VLAN ──────── VLAN 20 ───┘                └─ eth0.20: DHCP and gateway
```

**An 802.1Q VLAN-capable router or switch is required.** In this example the home LAN is untagged and VLAN 20 is tagged. Choose another unused VLAN ID if needed. This is a FreedomGate client VLAN, not a setup where the router treats FreedomGate as an additional WAN provider.

1. On the router, keep the FreedomGate port's normal home LAN **untagged** and add VLAN 20 **tagged**. Preserve the existing router management path. Exact menu names depend on the router and firmware.
2. Assign a different port to the test client: VLAN 20 **untagged**, PVID **20**, with its previous home VLAN removed. An external Wi-Fi access point can also map an SSID to this VLAN.
3. Disable the router's DHCP server for VLAN 20. FreedomGate will supply the clients' gateway and DNS settings. The router/switch bridges this VLAN at Ethernet level rather than providing a separate Internet route.
4. In **Settings → Network**, select `eth0` for both uplink and client output, **Ethernet** as the output type, and VLAN ID **20**. FreedomGate creates `eth0.20`; you do not need to create it manually for this example.
5. Set the client subnet to `10.30.0.1/24` and DHCP range to `10.30.0.100`–`10.30.0.200`, then save and apply. Without a VLAN, the same physical interface cannot be both uplink and client output.
6. Connect the test client to its assigned port and renew its DHCP lease. Expect an address in that range and gateway `10.30.0.1`. A home LAN address indicates a VLAN/PVID problem; no lease calls for checking both ports' tagged/untagged settings and FreedomGate DHCP.
7. Check DNS, several websites, and a test VPN routing rule. The client should appear in FreedomGate's DHCP client list, with its own IP visible in Connections.

To keep FreedomGate Wi-Fi as well, retain the first option's access point settings, then enable **Wired client network**, selecting `eth0`, VLAN 20, `10.30.0.1/24`, and its own DHCP range. Wi-Fi and VLAN clients use different subnets concurrently.

**Validation limits:** client VLANs, DHCP, DNS interception, NAT, and subnet isolation have been tested with virtual Linux network interfaces. A physical VLAN setup with a particular home router model has not yet been verified. Start with one dedicated client port before moving the rest of the network.

## Create your first rule

1. Open Rules → Domains and IPs, add a group and select a service preset or enter a domain.
2. Assign a tested gateway and save. To route all traffic from a particular device, use the Devices tab.
3. Check the default route for other traffic; transit mode has its own default route.
4. Open the selected site on one client. In Connections, match the client IP, destination, matched rule and selected gateway. A rule name alone does not prove that it matched.

Rule order and overlaps matter. Global blocking retains priority, and a device assignment can determine the path before a domain rule. If the gateway is unexpected, check all enabled overlapping rules rather than only the one you just added.

## Save the result

Once DNS, selected sites and access to the panel work on the test client, connect other devices. Create an encrypted configuration export and keep the file and secret string safely. When moving to another host, check the network interfaces again.

## Troubleshooting

- Panel unavailable: check the device’s current IP and network connection. Changing the client subnet can change the panel address.
- No client address: check the selected interface, Wi-Fi/VLAN and DHCP for the client’s actual network.
- Sites fail to open: check DNS, then gateway diagnostics, the matching rule and default route. A successful host check does not verify the entire client path.
- Unexpected gateway: find the test client’s connection and the first matching rule. Check device assignments and the contents of service presets.

See the [features guide](features.md) for more detail.

## What the wizard checks

The first connection check tests Direct, DPI bypass, Tor and Lantern, plus added VPN configurations. Initially it shows progress and the gateway being tested; later checks show progress in rows. Only usable results remain in the available list. Add VPN offers configuration and subscription import; you can also add them after setup.

The service step offers YouTube, Telegram, Discord, Facebook, Instagram and X (Twitter). For each selected rule, the wizard tests sample domains and proposes a route. Usable VPN configurations take priority over built-in alternatives. Without them, video services try DPI bypass before Tor/Lantern; other services try Lantern/Tor before DPI bypass. DPI tests can try several strategies. This is a sample-based recommendation, not a guarantee for every domain, video or messaging operation.

Review each route and Other traffic before applying. If no tested exit opens a service, its row shows a warning and Direct as the choice; this does not mean Direct passed that service test. You can change the route or leave the service unselected. Closing the wizard cancels its current checks; configurations/subscriptions already added are saved independently. Applying the plan is a separate confirmation.

## FAQ

**Does Skip configure the network?** No. It opens manual configuration; configure and test forwarding/DNS yourself.

**Do I need both transit and a separate Wi-Fi?** No. Choose what fits; compatible own networks and transit can coexist.

Router recipes: [MikroTik](router-mikrotik.md), [Keenetic](router-keenetic.md).
