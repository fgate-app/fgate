# Public API

**English** | [Русский](api.ru.md)

[All guides](README.md)

The public API is for automation: read system state and manage gateways, groups, subscriptions and routing rules. Its versioned base is `/api/v1`. It is distinct from the browser's internal `/api/...` requests.

`POST /gateways` accepts VGC version 1 in `value`: a `vgc://…` link or an HTTP(S) wrapper. Multiple connections are returned in `data.profiles`. WireGuard, Shadowsocks and VLESS are supported; Cloak is unsupported. A VGC subscription URL is rejected because it is a saved bundle, not an updating source. See [import formats](import-configurations.md).

## Create a token

1. Open **Settings → API** and press **+**.
2. Give the token a recognisable name, choose its lifetime (default 30 days, up to 365) and scopes.
3. Create it and copy the secret immediately; it is shown once.
4. Use the row menu to revoke it when no longer needed.

| Scope | Purpose |
| --- | --- |
| `read` | Read state, health, gateways, groups, rules, clients, DNS settings and the contract; subscription access is also subject to the creator's current gateway permissions. |
| `gateways:write` | Manage gateways, groups and subscriptions. |
| `rules:write` | Manage routing rules. |
| `clients:write` | Bulk removal of pinned local client addresses. |
| `dns:write` | Save DNS resolver lists. |

Scopes are independent: a write scope does not automatically grant `read`. Administrators can grant all scopes, operators read/gateway management, and viewers read. Current account/section permissions continue to apply. Disabling the account, expiry or revocation stops access. Configuration exports do not include API tokens; restore invalidates them.

## First read-only request

This Bash example asks for the token without writing it into shell history. Replace the base address with your installation. HTTP is suitable only on a trusted local path; use HTTPS or an SSH tunnel across an untrusted network.

```bash
FG_BASE='http://fgate.home'
read -r -s -p 'API token: ' FG_API_TOKEN
printf '\n'
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $FG_API_TOKEN" \
  "$FG_BASE/api/v1/health"
# When finished with all examples:
# unset FG_API_TOKEN
```

A successful health response looks like:

```json
{"data":{"ready":true}}
```

Use `GET /state`, `/gateways`, `/groups` and `/rules` with the same header to inspect the system and obtain IDs. `/state` is a dashboard summary, not a configuration backup.

## Example: change a rule's route

This is a write operation. Obtain the real rule/group IDs from read requests and use a token with `rules:write` (and `read` for discovery). Save the old `routeId` if you need to undo it.

```bash
FG_RULE_ID='REPLACE_WITH_RULE_ID'
FG_GROUP_ID='REPLACE_WITH_GROUP_ID'
curl --fail-with-body --silent --show-error \
  -X PUT -H "Authorization: Bearer $FG_API_TOKEN" \
  -H 'Content-Type: application/json' \
  --data "{\"routeId\":\"$FG_GROUP_ID\"}" \
  "$FG_BASE/api/v1/rules/groups/$FG_RULE_ID"
```

Mutations return both `data` and `operation`. An HTTP success means the request was accepted, not necessarily that the runtime has finished applying it. If `operation.state` is `pending`, query:

```bash
FG_OPERATION_ID='REPLACE_WITH_OPERATION_ID'
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer $FG_API_TOKEN" \
  "$FG_BASE/api/v1/operations/$FG_OPERATION_ID"
unset FG_API_TOKEN
```

The operation response wraps `{id, state, createdAt}` in `data`. Wait for `completed`; handle `failed` or `interrupted` explicitly. Operations belong to their originating token and remain available for seven days. A restart interrupts pending operations. Read current state before deciding whether to retry; there are no idempotency keys or guaranteed automatic retries. Do not blindly repeat a create request.

## Subscription recipe

Use `POST /subscriptions/preview` with `name`, `url` and optionally `intervalHours`/`enabled`. It downloads using direct access and then available gateways if needed. The result contains a temporary preview `token`, `records` and selected record keys. Use `POST /subscriptions` with that preview token and your `selected` keys to save. The preview token lasts five minutes and is not an authentication token.

Use `/subscriptions/{id}/refresh` to fetch an existing subscription now. Use its `/settings` endpoint for settings and per-record states. Changing its URL requires a fresh preview; disabling in-use records requires the explicit `confirmDisable` IDs. Never publish a provider URL containing your subscription secret.

## Endpoint reference

All paths below are relative to `/api/v1`. Request fields and response schemas are in the [OpenAPI contract](../server/public-api.openapi.json). The authenticated `GET /openapi.json` response also wraps the contract in `data`; extract that field before importing it into an OpenAPI tool.

| Method and path | Scope |
| --- | --- |
| `GET /health` | `read` |
| `GET /state` | `read` |
| `GET /gateways` | `read` |
| `POST /gateways` | `gateways:write` |
| `PUT /gateways/{id}` | `gateways:write` |
| `DELETE /gateways/{id}` | `gateways:write` |
| `GET /groups` | `read` |
| `POST /groups` | `gateways:write` |
| `PUT /groups/{id}` | `gateways:write` |
| `DELETE /groups/{id}` | `gateways:write` |
| `GET /subscriptions` | `read` |
| `POST /subscriptions` | `gateways:write` |
| `POST /subscriptions/preview` | `gateways:write` |
| `GET /subscriptions/{id}` | `read` |
| `PUT /subscriptions/{id}` | `gateways:write` |
| `DELETE /subscriptions/{id}` | `gateways:write` |
| `PUT /subscriptions/{id}/settings` | `gateways:write` |
| `POST /subscriptions/{id}/refresh` | `gateways:write` |
| `GET /rules` | `read` |
| `POST /rules/groups` | `rules:write` |
| `PUT /rules/groups/{id}` | `rules:write` |
| `DELETE /rules/groups/{id}` | `rules:write` |
| `PUT /rules/groups/{id}/enabled` | `rules:write` |
| `POST /rules/devices` | `rules:write` |
| `PUT /rules/devices/{id}` | `rules:write` |
| `DELETE /rules/devices/{id}` | `rules:write` |
| `PUT /rules/devices/{id}/enabled` | `rules:write` |
| `POST /rules/locals` | `rules:write` |
| `PUT /rules/locals/{id}` | `rules:write` |
| `DELETE /rules/locals/{id}` | `rules:write` |
| `PUT /rules/locals/{id}/enabled` | `rules:write` |
| `POST /rules/groups/{id}/move` | `rules:write` |
| `GET /operations/{id}` | `originating token` |
| `GET /openapi.json` | `read` |
| `POST /gateways/bulk` | `gateways:write` |
| `POST /groups/bulk` | `gateways:write` |
| `POST /subscriptions/bulk` | `gateways:write` |
| `POST /rules/groups/bulk` | `rules:write` |
| `POST /rules/devices/bulk` | `rules:write` |
| `POST /rules/locals/bulk` | `rules:write` |
| `POST /clients/bulk` | `clients:write` |
| `GET /clients` | `read` |
| `GET /dns` | `read` |
| `PUT /dns/resolvers` | `dns:write` |

`groups` under `/rules` means domain/IP rule groups; `/groups` means gateway groups. The built-in Auto group cannot be deleted. The route ID `block` is the Block action for applicable rules; use IDs returned by the API for actual gateways/groups rather than their display names.

## Errors and integration limits

Errors have the shape `{"error":{"code":"forbidden","message":"..."}}`. Branch on HTTP status and `error.code`, not translated text.

| HTTP | Code | What to check |
| --- | --- | --- |
| 400 | `invalid_request` | Payload, unsupported query parameters or invalid fields. |
| 401 | `unauthorized` | Missing, expired, revoked or invalid Bearer token. |
| 403 | `forbidden` | Scope, current account/section permission, allowed host/origin. |
| 404 | `not_found` | Endpoint/resource ID, or operation not owned by this token/expired. |
| 409 | `conflict` | Busy operation, used resource or missing confirmation. |
| 413 / 415 | `request_too_large` / `unsupported_media_type` | Request size or Content-Type. |
| 429 / 503 | `rate_limited` / `unavailable` | Temporary limit/readiness; wait and re-read state. |
| Other failure | `operation_failed` | Generic failure; inspect system logs. |

Send the token only in `Authorization: Bearer ...`. Cookies and CSRF are not API credentials. Query parameters are rejected, including tokens in URLs. The API does not enable CORS, open firewall ports or bypass local Host checks. Do not use verbose request traces containing secrets in shared logs.

Version 1 does **not** expose user/password administration, network changes, backup/restore, system power actions or module updates. Use the interface for these. Additive response fields may appear in v1; a breaking change requires a new URL version.


## Bulk actions and DNS

Bulk endpoints accept `{"ids":["ID"],"action":"disable"}`. Actions are `enable`, `disable`, `delete`; subscriptions and subscription gateways also support `refresh`, clients only `unpin`. Limit: 1000 unique IDs. Inspect both `data.succeeded` and `data.failed`: refreshing several subscriptions can partially succeed. Per-item errors are sanitized. Built-in gateways cannot be selected; Auto and system `fgate.home` cannot be deleted. Deleting a subscription retains its gateways. An API DELETE or bulk delete request is explicit confirmation by the caller.

Get eligible IDs from `GET /clients`: `bulkId` is `null` for unpinned, transit and remote clients. Unpin requires `clients:write`. Saving DNS lists requires `dns:write`: `PUT /dns/resolvers` accepts, for example, `{"list":"fallback","entries":[{"url":"tls://dns.quad9.net","via":""}]}`. Supported lists: `nameservers`, `fallback`, `defaultNameservers`, `proxyServerNameservers`; the bootstrap list takes IP strings. Only the requested list is saved; unrelated settings are preserved. Identical lists are not reapplied and manually stopped services remain stopped.

New scopes must be explicitly selected for new tokens. Existing tokens and requests keep their previous capabilities. Subscription intervals: 1, 3, 6, 12, 24 hours. Refresh returns `changed`; when false, routing is not reapplied. `fgate.home` has an automatic target for both the private and transit networks; toggle it through `/rules/locals/{id}/enabled`.

## FAQ

**Can I use my panel password instead of a token?** No. Public v1 requires a Bearer token. Create/revoke tokens in the interface.

**Can I restore a backup and keep the same automation token?** No. Issue a new token after restore and update the client.

**May I repeat a timed-out POST automatically?** First read current resources and the operation, if available. A timeout does not prove creation failed, and duplicate creation is possible.
