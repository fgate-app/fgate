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

## Choose only the comparisons you need

The dialog can test DNS paths (including IPv4/IPv6 answers), SNI, TLS versions, HTTP/3/QUIC, downloads and TCP/UDP support. For a compatible proxy it also offers server-address/route checks, MTU, paired downloads and isolated TLS fingerprint/record-splitting comparisons. DPI strategy checks are available where applicable. Some options are hidden for local exits or TCP-only chains; this is intentional.

Start with the failing domain and ordinary website/protocol checks. Downloads and speed tests produce real traffic and can take time. Diagnostic comparisons use selected targets and do not prove where all client traffic goes. Applying an offered TLS/DPI change is a separate explicit action; do not treat a comparison result as a universal tuning recommendation.

Cancel or close to stop a running diagnostic request. A temporary disabled-gateway test does not permanently turn it on for normal routing. The exported JSON is sanitized but still deserves review before sharing.

## FAQ

**Does green latency guarantee website access?** No. Test the service through the required chain.

**Does a timeout identify provider blocking?** No. That needs additional comparative evidence.
