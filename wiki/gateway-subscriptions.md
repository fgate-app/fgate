# Gateway subscriptions

**English** | [Русский](gateway-subscriptions.ru.md)

[All guides](README.md) · [Gateways](gateways.md)

A subscription is a provider URL for an updated set of configurations. Manage its source in Subscriptions and its imported gateways in the common gateway list.

## Add and refresh

Add the provider's URL through **+ → Add subscription**, preview the downloaded configurations and select records. They appear in the common gateway list. The Subscriptions tab appears when there is a subscription.

In the subscription menu, use Edit/settings to change its name, update interval and enabled records; Refresh fetches a new file now. Intervals are 1, 3, 6, 12 or 24 hours. A blocked download is retried through available gateways. Disabling an in-use record requires confirmation.

Manual and scheduled refreshes compare the downloaded connections with the saved configurations. If nothing has changed, FreedomGate records the check without rewriting configurations or reapplying routing. Formatting changes and a different server order alone do not interrupt connections.

Provider connection parameters and names are not editable as independent manual configurations. You can still configure a supported outer gateway. Updates preserve references where configurations can be matched; recovery may refresh a subscription before its scheduled time after failures. This cannot fix an unavailable provider or guarantee a replacement. Turning a gateway off is distinct from removing its subscription record.

## Actions on several subscriptions

Enable and disable control scheduling, not gateway states. Removing a source retains its configurations. See [shared row selection](working-with-tables.md).

## FAQ

**Can I edit a subscribed connection’s password or name?** The provider controls connection parameters and names; a supported outer gateway remains configurable.

**Does every refresh reapply routing?** No. An unchanged effective set is recorded without reapplying it.
