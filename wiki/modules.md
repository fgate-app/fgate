# Modules and updates

**English** | [Русский](modules.ru.md)

[All guides](README.md) · [Settings](settings.md)

The first table contains modules/integrations; the second contains data libraries: domain presets, Cloudflare IP ranges and the diagnostic domain list. **Check updates** in a table checks that table only. Version notes and update progress appear in the version column; runtime state is a separate status.

Tor/Snowflake, Lantern, Geph and Outline are pinned to the application release and have no independent update menu. Other rows offer only actions supported for that module. The library source for presets is MetaCubeX/meta-rules-dat; Cloudflare ranges support diagnostics, not a universal blocking verdict.

Use the gear beside the system version to select Releases or Nightly builds. The choice is saved. Release updates use prepared packages; source builds are for development/testing and can be much slower. The update first starts the new system, then handles required module changes. Downloads try direct access and, on failure, available gateways. A disabled or unhealthy gateway is not guaranteed to become a working update path.

If nothing requiring another restart has changed after the first startup, services are not restarted a second time. Module changes or an inability to verify unchanged inputs retain the normal restart and readiness check.

After a successful update, the system keeps the current and previous versions for rollback and removes obsolete installation snapshots. Configuration backups created in Maintenance are stored separately: removing old application versions does not delete them, and restoring them does not require an old copy of the application.

**Recipe: update safely.** Export a configuration first, check versions, start the required update and follow both system and module rows. Availability checks are automatic daily; installations still require action. Investigate a failure in Logs rather than repeatedly starting an update. See [installation and updates](installation.md).
