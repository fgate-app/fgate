# Backups and maintenance

**English** | [Русский](maintenance.ru.md)

[All guides](README.md) · [Settings](settings.md)

The backup table is the main maintenance area. **+** creates a local configuration backup. In its **…** menu, restore it, export it or delete it with confirmation. The side card restores from a file and offers a factory reset. It also provides an entry to the setup wizard.

Export creates an encrypted, portable configuration file and displays a secret string. Save the string separately: it is required on another device. Backups include saved gateways/secrets, subscriptions, rules, network settings and users; they are not a disk image or an operating-system backup. Domain rules retain references to selected presets rather than embedding the entire domain library.

**Recipe: move to another device.** Create/export a backup, keep the secret, install FreedomGate on the target and use Restore from file. Review the saved interfaces before applying network settings; restore without them if they do not match. If the old cloud identity is occupied or unreachable, cloud access and its client keys are not restored. Telegram is restored disabled; API tokens must be issued again. Keep the old device/export until clients work on the target.

**Recipe: start the wizard again.** Open System → Maintenance and launch the wizard. It checks exits and offers network, DNS filtering and service routes. Available VPN configurations are preferred for recommendations. You can review choices before applying. Skipping opens manual configuration; on an already configured system the wizard starts with connections, without account creation.

A factory reset discards application configuration. Export first if you need a way back. It does not reinstall the host operating system.

## What moves with the file

The export contains connection secrets, user password hashes, group nesting/selection, subscription sources, local names, named transit clients and tracking settings. Treat the file and its secret as access to the configuration. Local backups are encrypted with a key kept on the original installation; use **Export configuration** and save its separate secret before moving to a different host. Merely copying a local backup file is not the portable export workflow.

The file does not include the OS, application/module binaries, API tokens, login sessions or traffic/event history. It does not install a missing engine or roll its version back. Preset bindings and the selected list data are retained without copying the whole library; later library updates keep the bindings.

## Restore carefully

Review the file before confirming. You can restore **without network settings**, keeping the target's current network and DHCP reservations. This is required when saved interface names are missing; the dialog does not remap them automatically. After restore, sign in using an account from the backup and check client DNS/routing. Geph is restored disabled and must be enabled deliberately; Telegram is also disabled. API tokens and sessions are invalidated.

A factory reset requires typing `RESET`, creates a safety backup and removes application users/settings/keys. It does not delete VPN services already deployed on external VPS hosts or cancel their bills. Keep a portable export off the device before relying on the reset's local safety backup.

## FAQ

**Must I reinstall the old FreedomGate release first?** No. The backup is configuration data for a compatible installation. A newer or unsupported file format may be rejected; install a compatible version rather than editing the encrypted file.

**Can I recover a lost export secret?** The export requires the correct secret. Keep it separately in a password manager; the original device's local backup is a different recovery path, not a replacement export password.
