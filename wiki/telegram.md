# Telegram notifications

**English** | [Русский](telegram.ru.md)

[All guides](README.md) · [Settings](settings.md)

Create a bot with @BotFather and send it `/start` from each intended receiving chat. Enter the bot token, focus the recipient tag field to discover chats, then choose suggested chats or enter numeric IDs. Select events, enable the integration and save. Send a test only after saving; it uses saved recipients.

For device events, also enable Track device state in [the device dialog](clients.md). Three confirmed observation rounds are used to reduce noise; unknown observations are not invented as outages. A gateway event refers to an explicitly assigned device gateway/group. The bot sends notifications, not administration commands. Restoring a backup disables Telegram until you enable it again.
