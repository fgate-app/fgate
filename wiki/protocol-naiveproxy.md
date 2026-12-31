# NaiveProxy

**English** | [Русский](protocol-naiveproxy.ru.md)

[All guides](README.md) · [Protocol catalogue](protocols.md)

Connect using the NaiveProxy implementation in mihomo.

## Add a connection

Use **+ → Add config** to paste a `naive+https://` or `naive+quic://` link, import a mihomo YAML/JSON configuration with `type: naive`, or choose **Manual → NaiveProxy** and enter the server, port and credentials. NaiveProxy records can also come from subscriptions and be used in ordinary rules and groups.

## Engine requirements

Requires mihomo **1.19.36 or later with NaiveProxy support**. Update mihomo in Modules if an older version is installed. NaiveProxy runs inside mihomo; there is no separate module to install. A rejected configuration keeps the previous running configuration.

## TLS and transport

HTTPS is the default and verifies the server certificate. SNI and advanced options are available when required by your provider. A private certificate authority must be supplied as inline PEM in advanced JSON (`ca`); a local file path and disabling certificate checks are not supported. QUIC needs UDP on the path to the server and cannot use Tor, Lantern or Geph as its outer gateway. HTTP is available for explicitly configured unencrypted connections.

## UDP forwarding

UDP forwarding is off by default. Enable it only with a server that supports UDP over TCP and the matching advanced options; an ordinary NaiveProxy server should not be assumed to support UDP. This integration does not provision a NaiveProxy server on your VPS.

## Next steps

[Choose a route](rules.md) · [Add to a group](gateway-groups.md) · [Diagnose the gateway](gateway-diagnostics.md)
