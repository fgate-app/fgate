# Backups and maintenance

**English** | [Русский](maintenance.ru.md)

[All guides](README.md) · [Settings](settings.md)

The backup table is the main maintenance area. **+** creates a local configuration backup. In its **…** menu, restore it, export it or delete it with confirmation. The side card restores from a file and offers a factory reset. It also provides an entry to the setup wizard.

Export creates an encrypted, portable configuration file and displays a secret string. Save the string separately: it is required on another device. Backups include saved gateways/secrets, subscriptions, rules, network settings and users; they are not a disk image or an operating-system backup. Domain rules retain references to selected presets rather than embedding the entire domain library.

**Recipe: move to another device.** Create/export a backup, keep the secret, install FreedomGate on the target and use Restore from file. Check interface mapping before applying network settings. If the old cloud identity is occupied or unreachable, cloud access and its client keys are not restored. Telegram is restored disabled; API tokens must be issued again. Keep the old device/export until clients work on the target.

**Recipe: start the wizard again.** Open System → Maintenance and launch the wizard. It checks exits and offers network, DNS filtering and service routes. Available VPN configurations are preferred for recommendations. You can review choices before applying. Skipping opens manual configuration; on an already configured system the wizard starts with connections, without account creation.

A factory reset discards application configuration. Export first if you need a way back. It does not reinstall the host operating system.
