# Users and access

**English** | [Русский](users.ru.md)

[All guides](README.md) · [Settings](settings.md)

Use **+** to create a user. The role is edited in its modal, not directly in the table. The first administrator is the owner and always has full section access. Other users can be given section View/Edit restrictions. These control panel access, not private per-user copies of gateways/rules.

Use a user row's menu to change a password. Administrators can change another user's password; a non-administrator changing their own password must supply the current one. You cannot disable or demote the last administrator. A restricted/read-only user may not see the same tabs or controls as the owner.

## Role limits

| Role | Default access |
| --- | --- |
| Administrator | View/edit all sections, including accounts and system settings; section restrictions can reduce access for administrators other than the owner. |
| Operator | View ordinary sections except Access points; edit gateways and manage connections. Rules and system settings remain read-only. |
| Viewer | View ordinary sections except Access points; no configuration editing. |

Section checkboxes can restrict the chosen role, not grant capabilities beyond it. Turning off View also prevents Edit. The owner's section table is hidden: all sections remain accessible. Ownership is not transferable through this dialog.

Create local accounts with a 12–256 character password. The table lists shared-system accounts for administrators; other roles see only themselves. Password changes revoke that account's sessions. Public automation uses separate [API tokens](api.md), with scopes and current account restrictions applied together.
