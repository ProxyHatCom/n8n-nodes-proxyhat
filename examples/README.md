# Example workflows

Three ready n8n workflows that use the ProxyHat API. They are built from stock n8n nodes (HTTP Request, HTML, Code, Slack), so they also run where community nodes cannot be installed, such as n8n Cloud.

| File | What it does |
|---|---|
| [`proxyhat-scrape-via-residential-proxy.json`](workflows/proxyhat-scrape-via-residential-proxy.json) | Fetches a page from a residential IP in the country you pick and extracts the title, the main heading and the visible text. |
| [`proxyhat-geo-price-check.json`](workflows/proxyhat-geo-price-check.json) | Opens the same product pages from several countries, compares price and title, and posts a Slack digest when they differ by more than your threshold. Runs daily. |
| [`proxyhat-low-traffic-slack-alert.json`](workflows/proxyhat-low-traffic-slack-alert.json) | Every 6 hours, posts to Slack when a sub-user is close to its traffic limit or the account pool is nearly empty. |

## Use one

1. In n8n: **Workflows → Import from File** (or paste the JSON into the editor).
2. Create a **Header Auth** credential: name `Authorization`, value `Bearer <your API key>` (Dashboard → Settings → API keys). Pick it on every HTTP Request node that calls `api.proxyhat.com`.
3. Open the **Settings** node and fill in your values. The scrape and price workflows need a sub-user UUID (`PASTE-YOUR-SUB-USER-UUID`); the API returns the proxy URL for it, so no proxy password is stored in the workflow.
4. For the Slack workflows, add a Slack credential and pick the channel on each Slack node.

The sticky notes inside each workflow explain every step. Tested on self-hosted n8n 3.6.8. The scrape and price workflows use traffic from your balance; the alert only calls the API.
