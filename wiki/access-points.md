# Access points

**English** | [Русский](access-points.ru.md)

[All guides](README.md)

Access points are entry connections for remote devices. They differ from gateways: an access point brings traffic into FreedomGate, while a gateway sends it out.

## What you can manage

Use **+** to open the existing creation scenario. Configure the offered server/entry type and create separate personal keys for users. Copy the connection into a compatible client rather than sharing one key with everyone. The table and row menus expose setup, enable/disable, key and connection actions where supported.

Cloud access uses a cloud server as the reachable entry and delivers traffic to the home system and its rules. Its row shows the current operating mode; an SSH reserve may be used when the main cloud transport fails. That internal reserve is different from an SSH profile for a phone.

The current client options include Outline/Shadowsocks and encrypted VLESS with compatible clients. The project does not provide a shared free cloud server. An existing Cloud access instance uses the address and secret issued by its administrator. Creating or managing your own server requires the corresponding server access.

## Recipes

**Give a family member remote access:** create a separate key, import it into a compatible mobile app, then test on mobile data and Wi-Fi. Open [Connections](connections.md) filtered by that key to check the destination and rule. A connected client indicator alone does not confirm that websites are loading.

**Revoke one person's access:** disable/delete their individual key through the offered action and confirmation. Avoid deleting the whole entry when only one key needs revoking.

**Check a restored configuration:** restoring on another device checks whether the cloud identity can be used. If the identity is occupied or the cloud is unavailable, restoration proceeds without cloud access and its user keys; a new instance identity is created. Do not assume that old cloud client keys work after such a restore.

A reachable server/port is only the first step. Client authentication, delivery to FreedomGate, DNS and the outgoing gateway must all work. See [Gateways](gateways.md) and [Connections](connections.md) for the next checks.

## FAQ

**Is a gateway the same as an access point?** No: a gateway is an exit; an access point is an entry for clients.

**Why can LTE work while home Wi-Fi fails?** The entry may be reachable through different routes or DNS/firewall policies. Compare the two paths; a successful login alone does not verify payload delivery.
