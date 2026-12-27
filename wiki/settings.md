# Settings

**English** | [Русский](settings.ru.md)

[All guides](README.md)

Settings brings together system maintenance, network/DNS configuration, modules, API, Telegram, appearance, users and logs. Available tabs and actions depend on your role and section permissions. Use **?** beside a field label when you need an explanation.

## System

The backup table is the main maintenance area. **+** creates a local configuration backup. In its **…** menu, restore it, export it or delete it with confirmation. The side card restores from a file and offers a factory reset. It also provides an entry to the setup wizard.

Export creates an encrypted, portable configuration file and displays a secret string. Save the string separately: it is required on another device. Backups include saved gateways/secrets, subscriptions, rules, network settings and users; they are not a disk image or an operating-system backup. Domain rules retain references to selected presets rather than embedding the entire domain library.

**Recipe: move to another device.** Create/export a backup, keep the secret, install FreedomGate on the target and use Restore from file. Check interface mapping before applying network settings. If the old cloud identity is occupied or unreachable, cloud access and its client keys are not restored. Telegram is restored disabled; API tokens must be issued again. Keep the old device/export until clients work on the target.

**Recipe: start the wizard again.** Open System → Maintenance and launch the wizard. It checks exits and offers network, DNS filtering and service routes. Available VPN configurations are preferred for recommendations. You can review choices before applying. Skipping opens manual configuration; on an already configured system the wizard starts with connections, without account creation.

A factory reset discards application configuration. Export first if you need a way back. It does not reinstall the host operating system.

## Network

Choose the uplink interface that reaches your router/provider. A client Wi-Fi network, a separate wired/VLAN client network and transit forwarding can coexist when their interfaces and address ranges are valid.

- **Own network:** FreedomGate provides addressing/DHCP/DNS for devices connected to its client interface.
- **Transit gateway:** the main router keeps DHCP and sends selected traffic through FreedomGate. Set the transit interface, return gateway and default transit route. Automatic detection does not configure the router for you; optional subnet restrictions limit which sources are accepted.

Save/apply can interrupt access. Retain a management path and start with one test device. Ensure replies have a valid return path. Do not send FreedomGate's own internet traffic back to itself.

Recipes: [MikroTik](router-mikrotik.md), [Keenetic](router-keenetic.md), [Wi-Fi/VLAN setup](initial-setup.md).

## DNS

Choose resolvers from the catalogue or add your own. Adding, removing or changing the route of a resolver saves its list automatically, including bootstrap and proxy-address resolvers. Other mihomo options use their separate Save and apply button. If saving a list fails, the previous list is restored and an error is shown. Manage AdGuard Home and filter subscriptions here. Enable or disable filtering with the offered switch; the module being installed is different from filtering being active.

New configurations use **fake IP**: the system gives a site a synthetic address and remembers its name. Both DNS queries and connections to these addresses must pass through FreedomGate. Tor/Lantern/Geph do not automatically change the whole network's DNS mode when enabled. A synthetic range must not overlap other local/proxy ranges or be bypassed by the router.

**Recipe: websites fail after switching a device.** Check the device's actual DNS, including manual entries and browser/OS encrypted DNS. Renew DHCP or reconnect. DNS pointing to the old router can make domain routing fail even when ordinary connectivity exists. Do not add a public secondary resolver as an assumed safe substitute: it can bypass the intended path/filter.

**Recipe: too much is blocked.** Inspect blocked requests and the matching filter/rule before changing it. A general DNS block has priority over a chosen VPN route. Review both AdGuard filters and your global Block rules.

## Modules and libraries

The first table contains modules/integrations; the second contains data libraries: domain presets, Cloudflare IP ranges and the diagnostic domain list. **Check updates** in a table checks that table only. Version notes and update progress appear in the version column; runtime state is a separate status.

Tor/Snowflake, Lantern and Outline are pinned to the application release and have no independent update menu. Other rows offer only actions supported for that module. The library source for presets is MetaCubeX/meta-rules-dat; Cloudflare ranges support diagnostics, not a universal blocking verdict.

Use the gear beside the system version to select Releases or Nightly builds. The choice is saved. Release updates use prepared packages; source builds are for development/testing and can be much slower. The update first starts the new system, then handles required module changes. Downloads try direct access and, on failure, available gateways. A disabled or unhealthy gateway is not guaranteed to become a working update path.

If nothing requiring another restart has changed after the first startup, services are not restarted a second time. Module changes or an inability to verify unchanged inputs retain the normal restart and readiness check.

After a successful update, the system keeps the current and previous versions for rollback and removes obsolete installation snapshots. Configuration backups created in Maintenance are stored separately: removing old application versions does not delete them, and restoring them does not require an old copy of the application.

**Recipe: update safely.** Export a configuration first, check versions, start the required update and follow both system and module rows. Availability checks are automatic daily; installations still require action. Investigate a failure in Logs rather than repeatedly starting an update. See [installation and updates](installation.md).

## API

Use the token table's **+** to create a named, expiring token with the minimum scopes. Copy it immediately: it is shown once. The row menu revokes access. See the [API guide](api.md) for requests, operation tracking and errors.

## Telegram

Create a bot with @BotFather and send it `/start` from each intended receiving chat. Enter the bot token, focus the recipient tag field to discover chats, then choose suggested chats or enter numeric IDs. Select events, enable the integration and save. Send a test only after saving; it uses saved recipients.

For device events, also enable Track device state in [the device dialog](clients.md). Three confirmed observation rounds are used to reduce noise; unknown observations are not invented as outages. A gateway event refers to an explicitly assigned device gateway/group. The bot sends notifications, not administration commands. Restoring a backup disables Telegram until you enable it again.

## Appearance

Choose interface language, theme and the available display preferences. These change how the panel looks; they do not change routing. User-specific chart preferences are controlled in the chart itself.

## Users

Use **+** to create a user. The role is edited in its modal, not directly in the table. The first administrator is the owner and always has full section access. Other users can be given section View/Edit restrictions. These control panel access, not private per-user copies of gateways/rules.

Use a user row's menu to change a password. Administrators can change another user's password; a user changing their own must supply the current one. You cannot disable or demote the last administrator. A restricted/read-only user may not see the same tabs or controls as the owner.

## Logs

Logs lists management events with time, initiator and result. Use the table filter, including Result, to narrow failures. Export the journal using the header upload/export action. Do not confuse this with [Connections](connections.md), which contains client requests.

**Recipe: an update failed.** Filter failed results and find the named module and operation stage. Keep the message and installed/target versions for investigation. The update's version-column error can change after another check, while the historical log event remains. A log entry alone does not prove a particular network-blocking cause.

## FAQ

**Does backup restore install the old OS or module binaries?** No. It restores application configuration; verify installed components and network interfaces separately.

**Will a disabled service always restart itself?** Explicit disable/stop actions are respected by the service recovery design. Do not use a process kill as a normal disable action.

**Do other users have separate private gateway lists?** No. Roles/section permissions limit access to shared system data.
