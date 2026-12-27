# Clients

**English** | [Русский](clients.ru.md)

[All guides](README.md)

This section brings together devices using FreedomGate's own client network, transit devices observed through your router and clients of access points. It is not a scanner of every device on the home network.

## Unpin addresses in bulk

The selection button next to the filter adds checkboxes. Only local-network clients with a pinned IP can be selected. Transit clients, remote clients and devices without a pinned address are excluded. The header checkbox selects eligible rows matching the current filter.

The bottom action bar shows the selected count and an “Unpin address” action. Confirm it in the dialog. Devices are neither disconnected nor removed; only their DHCP reservations are removed. State-tracking preferences are retained. If applying the change fails, previous reservations are restored.


## Manage devices

Search or filter the table by status and source. A presence marker shows Online, Offline or Unknown. Open a row or its first **Edit** action:

- For a device on the client network, the Static address dialog lets you name it and configure its DHCP reservation.
- For a transit device, Rename attaches a name to its IP. There is no MAC-based reservation here: the upstream router still manages DHCP.
- For an access-point key, use the available key/connection actions. A connected key represents that connection, not a discovered local Ethernet device.

Named transit devices remain listed as Offline without current activity, even after the observation cache expires or the application restarts. If the engine cannot provide observations, status is Unknown. Only addresses allowed by the enabled transit configuration are shown. Removing a name returns the ordinary temporary-observation behaviour unless tracking also retains it.

## Recipes

**Give a transit phone a stable name:** reserve its IP on the home router, then rename that IP in Clients. If another device later receives that address, the name will refer to that device instead.

**Track device/gateway changes:** enable Track device state in its dialog and enable the matching event category in [Settings → Telegram](settings.md#telegram). Save the bot first and test delivery. Presence without enough evidence remains unknown; notifications do not prove that a device has lost power.

**A device is missing:** confirm that its traffic is actually forwarded to FreedomGate and source IPs are preserved. A device using another router/VPN path or only sending traffic inside the LAN may not be observed. See [network setup](initial-setup.md#transit-gateway-for-an-existing-lan).

**Route one device:** use [Rules → Devices](rules.md#devices-and-local-routes). Renaming alone changes neither routing nor DNS.

## FAQ

**Does Offline prove the device is powered off?** No. For an unmonitored transit device it means no current traffic observation; the device can be idle.

**Does renaming a transit device reserve its IP?** No. Reserve it on the DHCP router; the FreedomGate name follows the address.
