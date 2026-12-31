# Gateway diagnostics

**English** | [Русский](gateway-diagnostics.ru.md)

[All guides](README.md) · [Gateways](gateways.md)

Diagnostics tests a specific exit and helps identify the stage at which a site stopped opening. It does not replace checking the real client’s route.

## Run a check

1. Open **… → Diagnostics** for the gateway.
2. Choose domains and checks.
3. Start the test explicitly. Opening the dialog alone runs no checks.

A disabled gateway can be tested: the required connection is enabled temporarily. Successful exit detection updates country, provider and IP information. Direct and DPI bypass use local-exit checks without unnecessary external-VPN stages.

## Read the result

Test the service rather than only latency: a good latency result does not prove a site accepts requests from this exit. Connection, TLS and website response failures are different stages. A timeout does not prove provider blocking; insufficient evidence leaves the cause unknown.

Download the JSON report for technical detail. Check its contents before sharing it outside a trusted group.

## If one client works and another fails

Find the failing client in [Connections](connections.md). Check its current IP, first matched rule, gateway chain and DNS. Compare [rule priority](rules.md#priority): a dedicated device assignment can take precedence over a website rule.

## FAQ

**Does green latency guarantee website access?** No. Test the service through the required chain.

**Does a timeout identify provider blocking?** No. That needs additional comparative evidence.
