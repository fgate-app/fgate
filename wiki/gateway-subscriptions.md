# Gateway subscriptions

**English** | [Русский](gateway-subscriptions.ru.md)

[All guides](README.md) · [Gateways](gateways.md)

A subscription is a provider URL for an updated set of configurations. Manage its source in Subscriptions and its imported gateways in the common gateway list.

A `vgc://…` link or its HTTPS wrapper contains saved configurations, not an updating source. Use [Add config](import-configurations.md#vgc-links).

## Add and refresh

Add the provider's URL through **+ → Add subscription**, preview the downloaded configurations and select records. They appear in the common gateway list. The Subscriptions tab appears when there is a subscription.

In the subscription menu, use Edit/settings to change its name, update interval and enabled records; Refresh fetches a new file now. Intervals are 1, 3, 6, 12 or 24 hours. A blocked download is retried through available gateways. Disabling an in-use record requires confirmation.

Manual and scheduled refreshes compare the downloaded connections with the saved configurations. If nothing has changed, FreedomGate records the check without rewriting configurations or reapplying routing. Formatting changes and a different server order alone do not interrupt connections.

Provider connection parameters and names are not editable as independent manual configurations. You can still configure a supported outer gateway. Updates preserve references where configurations can be matched; recovery may refresh a subscription before its scheduled time after failures. This cannot fix an unavailable provider or guarantee a replacement. Turning a gateway off is distinct from removing its subscription record.

## Actions on several subscriptions

Enable and disable control scheduling, not gateway states. Removing a source retains its configurations. See [shared row selection](working-with-tables.md).

## What happens when the provider changes servers

FreedomGate first matches existing provider records, then unique identical connection parameters after a rename, then a unique unchanged name/protocol after an endpoint change. This keeps references from rules and groups where a match can be established. Server order alone is not identity.

If the old server disappeared entirely, new candidates are checked for an exit country. The old measured country is preferred; if it is unknown, a flag in the old name can supply the country. The first verified new candidate from that country is used; if none matches, the first candidate with a confirmed exit country can be used instead. Its country can therefore differ. Unverified candidates are not assumed to work from their name alone. Check country-sensitive rules/reserves after a provider rotation.

Disabled gateway configurations are refreshed too, while retaining their disabled state when matched. A record absent from the new source is marked missing and disabled if no replacement was found; existing references are not silently deleted.

## Automatic recovery

Repeated recent failed HTTP availability observations of an enabled subscription gateway can trigger an early source refresh. It reuses existing health observations and has cooldown/backoff; it does not download the source on every failed request. Disabled subscriptions and manually disabled gateways do not trigger this recovery.

After refresh the system checks availability again. An unchanged source or another failure leaves the problem visible and delays another attempt. It does not invent new credentials or promise restoration. You can still use Refresh manually. Keep the subscription URL private: it may contain your access secret.

Supported input formats: [configuration import](import-configurations.md).

## FAQ

**Can I edit a subscribed connection’s password or name?** The provider controls connection parameters and names; a supported outer gateway remains configurable.

**Does every refresh reapply routing?** No. An unchanged effective set is recorded without reapplying it.
