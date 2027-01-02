# Importing VPN configurations

**English** | [Русский](import-configurations.ru.md)

[All guides](README.md)

## Choose how to add it

Open **Gateways → + → Add config**. Paste a link/configuration, upload a file, or use Manual. For a remote URL that updates, choose [Add subscription](gateway-subscriptions.md) instead. Import extracts connections; it does not replace FreedomGate's routing, DNS or network configuration with a provider's complete application settings.

| Input | What is supported |
| --- | --- |
| Share links | `ss://`, `vless://`, `socks://` / `socks5://`, `hy2://` / `hysteria2://`, `vpn://`; mihomo links for VMess, Trojan, ShadowsocksR, TUIC, Hysteria, AnyTLS, HTTP/HTTPS, SSH and `naive+http(s)://` / `naive+quic://`. |
| Several links | One per line, including supported base64-encoded link lists. The preview lets you select records. |
| mihomo YAML/JSON | Supported proxy records or a `proxies` list. Arbitrary providers, listeners, file paths and scripts are not executed. |
| Xray JSON | A supported VLESS outbound, in the old nested or new flat form. One VLESS server/user per imported connection; not every arbitrary Xray configuration is accepted. |
| WireGuard / AmneziaWG | Client configuration with `[Interface]`, keys, addresses and a supported peer. Keep all AmneziaWG parameters. |
| OpenVPN | A supported single-remote `.ovpn` with embedded certificates/keys and the required credentials. |
| Amnezia | `vpn://` or a supported container JSON: Xray, AmneziaWG, WireGuard or OpenVPN. Unsupported container types are rejected. |

A configuration/list is limited to 256 KB and a multi-record list to 200 connections. These limits also apply to subscription downloads. Import success means the format was accepted; it does not prove that the server is reachable or that your installed engine supports every option. [Test the gateway](gateway-diagnostics.md) before assigning it to clients.

## VGC links

Use **Add config** for `vgc://…` and wrappers such as `https://example.com/vgc://…`. FreedomGate extracts the saved connections locally without contacting the wrapper website. Select the variants to import: version 1 containers support WireGuard, Shadowsocks/Outline and VLESS/REALITY. Cloak is not supported.

This is a configuration snapshot, not an updating subscription. Updates need a separate subscription URL from the provider. VGC inside a downloaded subscription file is also supported. Limits are 16,384 encoded characters and 256 KB after decompression. Keys are stored as ordinary configurations and included in configuration backups.

## Example of a mihomo proxy list

Replace the example server and credentials with your own. This illustrates the accepted list structure; it is not a working public proxy.

```json
{
  "proxies": [
    {
      "name": "Personal proxy",
      "type": "socks5",
      "server": "192.0.2.10",
      "port": 1080,
      "username": "example-user",
      "password": "example-password"
    }
  ]
}
```

## Keep the original parameters

Advanced JSON is for the supported options of the selected protocol. Use inline certificates/keys where needed. Renaming an unsupported field or deleting it until validation passes can change how the connection works. Obtain a compatible client export instead.

Subscription gateways keep provider-managed names and connection parameters. Use the subscription editor/refresh flow to change them; compatible wrapping remains available.

## FAQ

**Can I import a whole router/server backup here?** No. Restore a FreedomGate configuration in [Maintenance](maintenance.md). A VPN client configuration belongs here; it does not deploy or administer its server.

**The file imports but sites do not open.** Check engine compatibility, keys, the server port and required TCP/UDP path, then run diagnostics. An import error and an unreachable server are different problems.
