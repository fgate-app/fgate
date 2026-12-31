# Telegram notifications

**English** | [Русский](telegram.ru.md)

[All guides](README.md) · [Settings](settings.md)

Create a bot with @BotFather and send it `/start` from each intended receiving chat. Enter the bot token, focus the recipient tag field to discover chats, then choose suggested chats or enter numeric IDs. Select events, enable the integration and save. Send a test only after saving; it uses saved recipients.

For device events, also enable Track device state in [the device dialog](clients.md). Three confirmed observation rounds are used to reduce noise; unknown observations are not invented as outages. A gateway event refers to an explicitly assigned device gateway/group. The bot sends notifications, not administration commands. Restoring a backup disables Telegram until you enable it again.

## If a notification does not arrive

Check that the integration and event category are enabled, the recipient was selected and saved, and the device's tracking option is on for device events. Send the saved-recipient test. The bot needs network access to Telegram; a saved token alone is not delivery confirmation. Transient failures are retried with limits, so notifications are not a guaranteed emergency channel.

Presence changes require repeated observations and a cooldown to avoid noise. An idle transit device may have no recent traffic; Unknown is not treated as Offline. Gateway notifications describe the device's explicitly assigned route, not every website-specific rule.
