# Deploy a VPN on your VPS

**English** | [Русский](vps-vpn.ru.md)

[All guides](README.md)

This recipe creates a personal VPN server on a VPS you rent yourself, then adds its connection to FreedomGate. It is different from installing the full FreedomGate application on the VPS or configuring Cloud access to your home network.

## Prepare the VPS

- Choose a provider/location you can reach and a VPS with a public reachable IP. You manage billing and the hosting account.
- The current deployer accepts Debian 12/13 and Ubuntu 22.04/24.04/26.04 on ARM64 or x86-64, with systemd and Python 3.
- As a starting hosting choice, 1–2 vCPU, 2 GB RAM and 20 GB storage provides headroom for a small personal server; this is not a measured capacity guarantee.
- Obtain SSH access as root or a user with passwordless sudo. The form currently uses an SSH private key, not the hosting-account password.
- Allow SSH in the provider firewall. Reserve a different free VPN port; the default is 443. VLESS/REALITY here uses TCP; the Shadowsocks server offers TCP/UDP, so allow the required protocol(s) in both host and provider firewalls.

A fresh VPS avoids conflicting services. Do not disable a host firewall globally just to make a test work. The server also needs outbound internet access to download its core and reach destinations.

## Prepare an SSH key

If you do not already have an appropriate key, generate one on your own computer:

```sh
ssh-keygen -t ed25519 -f ~/.ssh/freedomgate-vps
```

Install only the `.pub` public key on the VPS using the hosting console or your normal SSH setup. Keep the private key private. Test the SSH account and, if using a non-root user, its passwordless sudo. Do not replace an existing administrator's authorised keys.

## Deploy from FreedomGate

1. Open **Gateways → + → Deploy VPN**.
2. Choose **VLESS/REALITY** or **Shadowsocks**. Enter a name, the VPS IP address, SSH username and private key. The host field expects an IP, not a subscription URL.
3. In additional settings, set the SSH port/key passphrase and VPN port if needed. For REALITY, review the offered server name; your own domain/certificate is not required for this scenario.
4. Inspect the SSH host fingerprint and compare it with the hosting console or another trusted channel before confirming. Do not approve an unexpected change without checking the server.
5. Start deployment and follow its stages. A personal connection is added to Gateways when installation succeeds; the key can be copied from the completed deployment.
6. Run gateway diagnostics and open a site through the new gateway. Check the exit IP/country and the actual connection record before assigning it broadly.

A **managed** tag identifies a gateway deployed by the interface. It does not mean that hosting billing, server security maintenance or all future core upgrades are managed for you. Keep SSH recovery access and your provider console.

## Recipes

**Use it only for selected services:** create a group containing the new gateway, then assign service presets to that group in [Rules](rules.md). Keep other traffic's route explicit.

**Use it as a blocked VPN's outer gateway:** select this working gateway in the other connection's wrapping setting and diagnose the chain. The protocol combination must support the traffic you need.

**Retry a failed deployment:** inspect the reported stage and hosting console, then use the existing deployment's retry flow with fresh SSH credentials where requested. Do not create duplicate installations repeatedly on an occupied port.

## FAQ

**Do I need a domain?** Not for the two deployer options described here. A REALITY server name is not a domain registration for your VPS.

**Will any cheap VPS work?** No guarantee: reachable IPs, provider restrictions, downloads, ports and server resources all matter. A public IP can still be blocked on a particular network.

**Can I import the personal key into a phone?** Use a client supporting its exact protocol/settings. For VLESS/REALITY, verify compatible client support; Outline accepts Shadowsocks, not arbitrary VLESS.

**Does deleting the gateway cancel hosting or remove every server file?** No. Check the offered deployment actions, then manage server services/files and cancellation through SSH/provider tools as necessary.

**Is this Cloud access?** No: this VPS is an internet exit. [Access points](access-points.md) describe entry connections that bring clients into your FreedomGate rules.
