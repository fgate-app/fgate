# Overview

**English** | [Русский](overview.ru.md)

[All guides](README.md)

The dashboard answers three questions: is the system running, which devices are using it, and where is traffic going?

## What you can do

- Check system load, memory, network status and the number of connected devices.
- Follow incoming and outgoing traffic over time. The small sidebar graph remains available while you work in other sections.
- Compare traffic by rule in the detailed traffic card. Choose the time range and use its settings button beside the legend to select displayed rules. Display preferences are saved for your user.
- Hide a series using the legend without changing routing rules.

**Other** combines traffic not attributed to the displayed rules: unmatched traffic and traffic belonging to hidden rules. Hiding a rule moves its volume into Other; it does not reduce the total. Blocking rules are not displayed as transferred service traffic.

## Recipe: find what is using the connection

1. Select a recent time range in the traffic card.
2. Show the services you want to compare. Check Other as well.
3. Open [Connections](connections.md) and filter by the relevant device or service to inspect individual requests.

A traffic spike alone does not identify a fault. A speed or availability check also produces traffic. A device with no current connection may still be powered on; see [Clients](clients.md).

## Recipe: check the result of a routing change

Save the rule, start a new request from the device, then inspect its connection record. A chart shows volume; the record shows the matched rule and actual gateway chain. Existing connections may retain their previous path.

Related: [Network Architecture](network-architecture.md), [Rules](rules.md).

## FAQ

**Does Other mean unknown or suspicious traffic?** No. It is the remainder outside the series you selected, including hidden rules.

**Does an empty chart prove that a device is offline?** No. Check its client status and current connections; the device may simply be inactive.
