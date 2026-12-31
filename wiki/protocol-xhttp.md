# XHTTP

**English** | [Русский](protocol-xhttp.ru.md)

[All guides](README.md) · [Protocol catalogue](protocols.md)

XHTTP is a VLESS transport, not a separate account or server key.

## Settings

Keep your provider's XHTTP settings unless you have a reason to change them. The manual VLESS editor includes the mode, connection pool and additional JSON options under **Advanced settings**. When editing HTTP/2 parameters (`h2Params`), use supported Xray field names and numeric values; timeouts are in nanoseconds. Invalid manual changes are rejected before saving. Existing and subscription configurations remain unchanged. Smaller buffers are not automatically faster, so FreedomGate does not replace the provider's values with a universal tuning profile.

[VLESS](protocol-vless.md).
