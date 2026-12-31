# Working with tables

**English** | [Русский](working-with-tables.ru.md)

[All guides](README.md)

Tables share the same interaction patterns. Choose the section first, find an item, then use its available actions.

## Find and edit a row

Search and filters narrow the displayed rows. Click a row for its primary action or **…** for its menu. Available actions depend on the item and your permissions. A switch enables or disables an item without opening its editor. Deletion requires confirmation.

## Select several rows

The selection button beside the filter adds a first column of checkboxes. The header checkbox selects eligible rows matching the filter; unavailable rows are skipped. A floating bar at the bottom shows the selected count and shared actions.

The bar offers eligible actions: enable, disable, delete, refresh or unpin IP addresses. Changing tabs clears selection; rows hidden by filtering are removed from it. Switches stay visible on desktop and are hidden during mobile selection. Clicking a row in selection mode does not open its editor. Selection does not change rule order.

## Confirm the result

Before deletion, check the selected item count in the confirmation dialog. Protected or referenced items retain their restrictions. Selected dependent items can be removed together when no remaining items reference them. After a partial refresh failure, unsuccessful rows remain selected.

## Available actions

| Table | Shared actions and exceptions |
| --- | --- |
| Gateways | Enable, disable, delete; subscription configurations can refresh their source, with one download per source. Built-in gateways cannot be selected. |
| Subscriptions | Enable/disable scheduled updates, refresh, delete. Deleting a subscription retains its gateways. |
| Gateway groups | Enable, disable, delete; Auto cannot be deleted. |
| Three rule tables | Enable, disable, delete; system fgate.home cannot be deleted. |
| Clients | Unpin only local clients with reserved IPs. Confirm the action; devices stay connected and tracking preferences remain. Failed application restores the old reservations. |

## FAQ

**Why can’t I select a row?** It has no eligible action: for example, it is a built-in gateway, a transit client or a client without a pinned IP.

**Does filtering change routing?** No. It changes only displayed rows and selection.
