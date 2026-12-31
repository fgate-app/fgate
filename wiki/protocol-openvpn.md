# OpenVPN

**English** | [Русский](protocol-openvpn.ru.md)

[All guides](README.md) · [Protocol catalogue](protocols.md)

Connect to OpenVPN using the supported editor and engine.

## Add a connection

Provide server, port, TCP/UDP, CA certificate and credentials or a client certificate/private key. Full-file import depends on supported options.

## Settings and limitations

Not every .ovpn file is compatible: external files, scripts and arbitrary directives are not enabled by importing them. Embed keys and certificates and preserve server cipher/auth/TLS settings.

## Next steps

[Choose a route](rules.md) · [Add to a group](gateway-groups.md) · [Diagnose the gateway](gateway-diagnostics.md)

## Import details

A `.ovpn` must contain one `remote`. Use inline `<ca>`, `<cert>`, `<key>` and, when needed, inline TLS key blocks; references to external certificate/key files are rejected. Supply username/password in the import form or a supported inline authentication block. External auth files and configuration scripts are not run.

Only the supported connection directives are translated. Importing a full file does not apply its arbitrary routes, DNS commands, plugins or scripts. Ask for a compatible client export if the server depends on them. [All import formats](import-configurations.md).
