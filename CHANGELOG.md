# Changelog

## Unreleased

### Docs
- `examples/workflows/`: three importable workflows on the ProxyHat API (residential scrape, geo price check with Slack digest, low-traffic Slack alert).

## 0.2.0

### Added
- REST resources using the API Key credential: **Sub-User** (get many, get, create, update, delete), **Usage** (traffic series, period total), **Location** (countries, regions, cities) and **Account**.
- Traffic Limit (GB) helper for sub-users; the API takes integer bytes (1 GB = 10^9).
- Country / Region / City are now pickers loaded from the public location lists.
- `usableAsTool`: the node can be used by n8n AI agents.

- Note: Sub-User Get calls `GET /sub-users/{uuid}`, which needs the ProxyHat API from 2026-12-16. Sub-user UUIDs are validated before use in a URL path; API errors keep their HTTP status and message.

### Fixed
- A sub-user with `traffic_limit` 0 was treated as unlimited; 0 means no traffic. Selection now requires an active, non-provisioning sub-user that is either not traffic-limited or under its limit.
- A City without a Region, or a Region/City without a Country, is rejected with a clear error (a city needs a region, a region needs a country); sub-users without `lifecycle_status: active` are not selected; the City picker lists cities only once a Region is chosen; update-only fields no longer show on Create. Previously: a City without a Region is rejected (a city needs a region). The City example is now `new_york_city` under region `new_york`.
- The credential Test button no longer fails in Gateway Username & Password mode.
- SOCKS URLs are now `socks5://` -> `socks5h://` (gateway-side DNS).

### Compatibility
- Existing workflows keep working: the new Resource parameter defaults to Proxy.
