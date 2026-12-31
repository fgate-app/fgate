# System logs

**English** | [Русский](logs.ru.md)

[All guides](README.md) · [Settings](settings.md)

Logs lists management events with time, initiator and result. Use the table filter, including Result, to narrow failures. Export the journal using the header upload/export action. Do not confuse this with [Connections](connections.md), which contains client requests.

**Recipe: an update failed.** Filter failed results and find the named module and operation stage. Keep the message and installed/target versions for investigation. The update's version-column error can change after another check, while the historical log event remains. A log entry alone does not prove a particular network-blocking cause.

The panel loads the latest 100 event records; its export contains the records matching the current filters within that loaded log, not an unlimited audit archive. Filters narrow those records. Export promptly when investigating a failure and keep the time and affected module/service. Connection history and DNS queries are separate views.
