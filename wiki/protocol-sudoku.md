# Sudoku

**English** | [Русский](protocol-sudoku.ru.md)

[All guides](README.md) · [Protocol catalogue](protocols.md)

## Add a connection and choose a version

Import the provider's mihomo YAML/JSON or select **Manual → Sudoku**. The same configurations can arrive in subscriptions and be used in rules, groups and backups. Provider-specific share-link formats and automatic server deployment are not offered for this protocol.

For **Sudoku v2**, enter your private key in Key and the server's public key in Server public key. Both are 32-byte unpadded base64url keys supplied by the server administrator. Leaving the server public key empty selects v1, where Key is the shared key. Additional v2 JSON can contain `padding-rate` (0–1, including fractions), `conns` (default 2; maximum 64), and `udp-mode`:

- `on`: the standard TCP/UDP transport selection.
- `off`: carry sessions over TCP, including UDP destinations inside the session. It does not disable UDP destinations.
- `force`: require UDP transport; it cannot be wrapped in a TCP-only gateway such as Tor, Lantern or Geph.

Version 1 HTTP-mask settings cannot be copied unchanged into v2. Only supported v2 `httpmask` settings are accepted. Sudoku v2 requires mihomo 1.19.36 or newer; older kernels are rejected before changing the active configuration.

**Migrating old Sudoku padding settings:** `padding-min`/`padding-max` remain in stored configurations and backups for older cores. New mihomo versions have replaced them with `padding-rate`. Choose that value explicitly and remove the old fields before upgrading: the settings are not equivalent, and FreedomGate refuses to lose them silently.

## Next steps

[Choose a route](rules.md) · [Add to a group](gateway-groups.md) · [Diagnose the gateway](gateway-diagnostics.md)
