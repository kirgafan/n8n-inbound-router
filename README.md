# n8n Inbound Router

[![ci](https://github.com/kirgafan/n8n-inbound-router/actions/workflows/ci.yml/badge.svg)](https://github.com/kirgafan/n8n-inbound-router/actions/workflows/ci.yml)
![n8n 2.49](https://img.shields.io/badge/n8n-2.49-ea4b71)
![Claude](https://img.shields.io/badge/AI-Claude-d97757)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

An n8n setup that handles inbound email and form leads for several brands at once. Claude reads every message, works out which brand it belongs to and what the sender wants, pulls out the contact details and drafts a reply in the customer's language from that brand's FAQ. Every message is logged to a Google Sheets mini-CRM, and hot leads reach Telegram within a minute. The router never sends email itself: replies wait in Gmail as drafts until someone on the team sends them.

It is meant for teams that run several brands from one back office (sales, support and operations) and answer customers in German and English.

## What it does

| Step | What happens |
|---|---|
| Intake | New Gmail messages, checked every minute, and form submissions to `POST /webhook/inbound` (Tally or any JSON). Auto-replies, bounces and bulk mail are dropped before any AI call. |
| Triage | Claude returns JSON in a fixed schema (structured outputs): the brand, the type (lead, support, partnership, spam or other), urgency, language (DE/EN), a one-line summary and a lead score from 0 to 100. |
| Extraction | Name, company, website or app link, budget and phone, taken only from what the sender wrote. Missing fields stay empty. |
| Reply draft | For leads, support requests and partnerships, the router loads the brand's FAQ from a Google Doc and Claude writes a reply in the customer's language and the brand's voice (du or Sie). The draft lands in Gmail inside the original thread. |
| CRM and alert | Every message becomes a row in the Inbox tab. Hot leads, urgent support and anything that needs a person also go to Telegram. |
| Daily digest | At 08:00: counts per brand and type, hot leads, urgent tickets and the backlog still marked `new`. |

A hot-lead alert and the morning digest look like this in Telegram:

```
🔥 Hot lead · Pixelfähre Studio                 📬 Inbound digest · last 24 h · Mon 30 Nov
Jonas Weber · Weber Logistik GmbH               14 new · 🔥 3 hot · 🚨 1 urgent
CEO wants website relaunch + driver app,
budget 60-80k EUR, go-live in May.              Mokkatal Coffee Roasters - 6: 3 leads (1 🔥) · 2 support · 1 spam
💶 ca. 60-80 TEUR · score 88 · DE               Noctaro - 5: 1 lead (1 🔥) · 3 support · 1 partnership
✉️ jonas.weber@example.com                      Pixelfähre Studio - 3: 2 leads (1 🔥) · 1 spam
open email · draft ready
                                                ⏳ 2 older message(s) still in status "new".
```

## How it works

```mermaid
flowchart LR
  G["Gmail<br/>polled every minute"] --> NE["Normalize email<br/>drop auto-replies, cut quoted history"]
  W["Tally or any form<br/>POST /webhook/inbound"] --> NW["Check token, normalize<br/>answer 202 right away"]
  NE --> P
  NW --> P
  subgraph P["Process message (one execution per message)"]
    direction LR
    D{"Seen this id before?"} -- no --> B["Match brand<br/>address, alias, form id"]
    B --> C["Claude: triage<br/>structured JSON"]
    C --> Q{"lead, support or<br/>partnership?"}
    Q -- yes --> F["Brand FAQ<br/>Google Doc"]
    F --> R["Claude: draft reply"]
    R --> GD["Gmail draft<br/>in the thread"]
    GD --> L["Google Sheets<br/>Inbox row"]
    Q -- no --> L
    L --> A{"hot, urgent or<br/>needs a human?"}
    A -- yes --> TG["Telegram alert"]
  end
  S["Every day 08:00"] --> DG["Digest from the CRM"] --> TG2["Telegram"]
```

| Workflow (`workflows/`) | Trigger | What it does |
|---|---|---|
| `00-setup.json`, Setup (run once) | manual | Creates the CRM spreadsheet with the tabs Inbox and Brands and one Google Doc per brand from `knowledge-base/*.md`, then fills the Brands tab from `config/brands.json`. |
| `01-intake.json`, Intake | Gmail and webhook | Turns both channels into one message format and starts Process message once per message. |
| `02-process-message.json`, Process message | sub-workflow | Dedup, brand, Claude triage, FAQ and Claude draft, Gmail draft, CRM row, alert. |
| `03-daily-digest.json`, Daily digest | schedule, 08:00 | Sends the last 24 hours from the CRM to Telegram. |
| `04-error-alerts.json`, Error alerts | error trigger | Sends every failed execution to Telegram with a link to it. |

The brand is matched by rule first. The recipient address (`hello@brand.example`, a Gmail plus-alias like `+brand`, or a whole `@domain`) or the form id points to a brand, and Claude gets that match as a hint. Claude can pick another brand when a message is clearly meant for it, and it decides on its own for mail sent to a shared address.

## Stack

| Part | Choice | Why |
|---|---|---|
| Orchestration | n8n 2.49, self-hosted with Docker | The whole team can read and edit the workflows. Self-hosting costs nothing, and the workflows are stored in git as JSON. |
| AI | Claude (Anthropic API) through the HTTP Request node | Structured outputs guarantee JSON that matches the schema, which the routing depends on. Model, effort and API version are set explicitly, and refused requests fall back to another model. |
| Email | Gmail trigger and drafts | Drafts are created in the customer's thread, so replying takes one click. |
| Forms | Tally webhook (free plan) and a generic JSON format | Tally works out of the box, and so does any other form tool that can POST JSON. |
| CRM and config | Google Sheets | Most teams already work in it. Filters and pivots come for free, and a brand is configured as a row. |
| Knowledge base | Google Docs, one per brand | People outside engineering can keep the FAQ current, and the next draft uses the new text. |
| Alerts | Telegram bot | Setup takes two minutes and alerts arrive as phone notifications. For Slack, replace the Telegram node with a Slack node. |

## Quick start

You need Docker, Node.js 22+, a Google account, an Anthropic API key and Telegram. Setup takes about 20 minutes.

### 1. Configure

```bash
git clone https://github.com/kirgafan/n8n-inbound-router.git && cd n8n-inbound-router
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
```

Fill in `.env`:

- `ANTHROPIC_API_KEY`: from the Anthropic Console.
- `TELEGRAM_BOT_TOKEN`: send `/newbot` to [@BotFather](https://t.me/BotFather). Then write any message to the new bot and open `https://api.telegram.org/bot<TOKEN>/getUpdates`. The `chat.id` in the response is your `TELEGRAM_CHAT_ID`. For a group, add the bot to the group first; group ids start with `-100`.
- `ROUTER_WEBHOOK_TOKEN`: any long random string, for example from `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`.
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: see below.

<details>
<summary>Google OAuth client (one time, about 5 minutes)</summary>

1. In the [Google Cloud Console](https://console.cloud.google.com/), create a project.
2. Under APIs & Services > Library, enable the Gmail API, Google Sheets API, Google Docs API and Google Drive API.
3. On the OAuth consent screen, choose External and add your own address as a test user.
4. Under Credentials, create an OAuth client ID of type Web application with this authorized redirect URI: `http://localhost:5678/rest/oauth2-credential/callback`. On a server, use your domain instead of localhost.
5. Copy the client id and secret into `.env`.

While the consent screen is in Testing mode, Google ends the sign-in after 7 days. For a router that runs for real, set the app to In production. An unverified app is fine when only your own account uses it.
</details>

### 2. Start n8n and import everything

```bash
docker compose up -d          # n8n on http://localhost:5678, create your owner account there
npm run provision             # imports 5 credentials and 5 workflows, already wired together
```

### 3. Connect Google and create the CRM

1. In n8n, open **Credentials**, then open *Gmail · Inbound Router*, *Google Sheets · Inbound Router* and *Google Docs · Inbound Router* and click **Sign in with Google** in each.
2. Open *Inbound Router · Setup (run once)* and click **Execute workflow**. It creates the spreadsheet *Inbound Router CRM* and three FAQ docs in your Drive.
3. Copy `spreadsheet_id` from the last node into `.env` as `ROUTER_SHEET_ID`, then apply it:

```bash
docker compose up -d          # recreates n8n with the new setting
npm run provision -- --publish
```

### 4. Try it

```bash
npm run simulate              # sends the 20 demo messages in fixtures/messages.json to the webhook
```

The simulator sends one message every 3 seconds, so a full run takes about a minute. Then watch the executions in n8n, the Inbox tab filling up, the drafts in Gmail and the alerts in Telegram. `npm run simulate -- --only noctaro-double-charge-angry` sends a single message, and `--fresh` sends messages again that the router has already seen.

### Connect real inboxes and forms

- Gmail: the trigger reads the inbox of the connected account, so forward each brand address to it. For a demo, plus-aliases are enough: mail to `you+noctaro@gmail.com` arrives at `you@gmail.com` and is routed to Noctaro, because `+noctaro` is already in the Brands tab.
- Tally: in the form, open Integrations > Webhooks, enter `https://<your-n8n>/webhook/inbound` and add the HTTP header `X-Router-Token: <ROUTER_WEBHOOK_TOKEN>`. Put the form id into the brand's `form_ids`. When n8n runs on your own machine, `docker compose --profile tunnel up -d` starts a tunnel and `docker compose logs tunnel` prints its public `https://<random>.trycloudflare.com` address. Set that address as `WEBHOOK_URL` as well. The tunnel makes the whole n8n instance reachable, still behind your login, so use it for testing and a real domain for production.
- Any other form: POST JSON with the same header.

```json
{
  "from_email": "jana@example.com",
  "from_name": "Jana Hoffmann",
  "text": "We'd like Noctaro for 80 people...",
  "channel": "form",
  "form_id": "nQx7Lp",
  "form_name": "Teams inquiry",
  "fields": { "company": "Acme GmbH", "team_size": "80" }
}
```

The optional fields are `subject`, `to` (an address string or a list, used for brand routing), `id` and `received_at`. Requests with the same `id` are processed once. Without an `id`, the content and `received_at` form the key, so a later submission with the same text still counts as a new message.

## Configuration

All settings live in `.env`. The secrets are only used by `npm run provision`, which stores them as n8n credentials. The workflows read the router settings through `$env`.

| Variable | Default | Meaning |
|---|---|---|
| `ROUTER_SHEET_ID` | (empty) | The CRM spreadsheet, printed by the Setup workflow. |
| `TELEGRAM_CHAT_ID` | (empty) | Where alerts and the digest go. Leave it empty to turn both off; the Telegram credential is still needed to publish the workflows. |
| `ROUTER_WEBHOOK_TOKEN` | (empty) | Required `X-Router-Token` header (or `?token=`) for the form webhook. While it is empty, the webhook rejects every request. |
| `CLAUDE_MODEL_CLASSIFY` | `claude-opus-5-5` | Model for triage and extraction. |
| `CLAUDE_MODEL_DRAFT` | `claude-opus-5-5` | Model for reply drafts. |
| `HOT_LEAD_SCORE` | `70` | Lead score from which a lead counts as hot and triggers an alert. |
| `TEAM_LANGUAGE` | `English` | Language of summaries and notes in the CRM and on Telegram. |
| `GMAIL_ADDRESS` | (empty) | The router's Gmail address, so links open the right account. |
| `TIMEZONE` | `Europe/Berlin` | Instance timezone, used for the digest time and dates. |
| `WEBHOOK_URL` | `http://localhost:5678/` | Public base URL of n8n. |

After changing `.env`, run `docker compose up -d` to apply it.

### Brands and knowledge base

The Brands tab holds the configuration. A new brand is a new row, and the workflows stay as they are.

| Column | Example | Used for |
|---|---|---|
| `brand_id` | `noctaro` | Key in the CRM and in triage. |
| `name`, `description` | `Noctaro`, `Sleep & focus app ...` | Helps Claude recognise the brand in mail sent to a shared address. |
| `inbound_addresses` | `hello@noctaro.example, +noctaro, @noctaro.example` | Routing by rule: exact address, Gmail plus-alias or domain. |
| `form_ids` | `nQx7Lp` | Routing for Tally and webhook submissions. |
| `faq_doc` | Google Doc URL | The knowledge base the drafts are based on. |
| `reply_tone`, `signature`, `booking_url` | `... In German always use "du".` | Voice, sign-off and the link the drafts point to. |
| `active` | `TRUE` | `FALSE` takes a brand out of routing. |

The three demo brands are fictional and use reserved `.example` domains: Noctaro (a sleep app with SaaS plans and B2B seats), Mokkatal Coffee Roasters (a coffee shop with wholesale) and Pixelfähre Studio (a digital agency). Their knowledge bases are in [`knowledge-base/`](knowledge-base/), and the 20 labelled test messages are in [`fixtures/messages.json`](fixtures/messages.json).

### Models and cost

| Preset | Triage | Drafts | Per 1,000 messages |
|---|---|---|---|
| Best quality (default) | `claude-opus-5-5` | `claude-opus-5-5` | about $40-50 |
| Balanced | `claude-haiku-5-5` | `claude-sonnet-5-5` | about $15 |
| Cheapest | `claude-haiku-5-5` | `claude-haiku-5-5` | about $1 |

These are rough estimates. They assume about 2k tokens per triage and 5k per draft, no draft for spam, and list prices per million input/output tokens of $4/$20 for Opus 5.5, $2/$10 for Sonnet 5.5 and $0.10/$0.50 for Haiku 5.5. `npm run eval` measures your own mix. Triage runs at `effort: low` and drafts at `effort: medium`. Requests to Opus and Sonnet opt into server-side refusal fallbacks (`fallbacks: "default"`): if a safety classifier declines a message, the API retries it on a fallback model and the message is still handled.

## Reliability and safety

- The router never sends email. Replies stay in Gmail as drafts.
- Message text is treated as untrusted. It goes to Claude inside `<message>` tags with an instruction to treat it as data, and angle brackets from the sender are escaped, so the text cannot close the tag. The model can only fill a fixed JSON schema: an email cannot trigger an action, and at most it can try to sway its own classification, which a person sees together with the draft.
- If Claude, the FAQ doc or Gmail fails, the message is still written to the CRM and flagged `needs_human`, and Telegram says so. Failed executions report themselves through the error workflow.
- Every message has a `message_id` (`gmail:...`, `tally:...`, `webhook:...`). n8n remembers the last 10,000, so a duplicate from a Gmail re-delivery or a repeated webhook call stops before any Sheets read or AI call.
- Rows are appended on Google's side, so parallel executions never overwrite each other. Google Sheets allows 60 reads per minute per account; the router needs about 2 per message because the Brands tab is cached for 5 minutes, which is enough for roughly 30 messages a minute. Above that, Sheets calls retry and then report through the error workflow.
- API keys and the OAuth client live only in n8n credentials and never enter n8n's environment. The webhook needs the shared token and rejects every request while none is configured.
- Inbound mail contains personal data. Before using the router with real customers, sign Anthropic's data processing addendum and record the processing (GDPR/DSGVO). If the processing has to stay in the EU, Claude is also available through Google Cloud Vertex AI and Amazon Bedrock in EU regions. Moving there means changing the two Claude HTTP nodes and `src/code/lib/anthropic.js`: a different endpoint and credential, the API version in the request body instead of a header, Bedrock's own model ids, and no `fallbacks` parameter, which those platforms don't offer.

## Development

```
config/brands.json        demo brand config, seeds the Brands tab
knowledge-base/*.md       demo FAQs, turned into Google Docs by the Setup workflow
fixtures/                 labelled test messages, sample Gmail and Tally payloads
src/code/                 JavaScript of every Code node, plus shared lib/ helpers
src/workflows/*.mjs       workflow definitions: nodes, wiring, sticky notes
scripts/build.mjs         builds workflows/*.json from src/
scripts/provision.mjs     turns .env into n8n credentials, imports and publishes
scripts/simulate.mjs      sends the fixtures to the webhook
scripts/eval.mjs          measures triage accuracy on the fixtures against the API
test/                     node:test suite, no dependencies
workflows/*.json          ready-to-import n8n workflows (generated and committed)
```

```bash
npm test          # runs the exact Code-node JS from the workflows with n8n's globals mocked
npm run build     # regenerates workflows/*.json after editing src/
npm run check     # fails if workflows/ is out of date (used in CI)
npm run eval      # classifies the 20 fixtures with the real API: accuracy per field and cost (about $0.30 with Opus)
```

`src/` is the source of truth. Code nodes are assembled from `src/code/**`, with shared helpers pulled in through `// @include lib/<name>.js`, so the logic can be tested and reviewed like any other code. After changing a Code node in the n8n editor, copy the change back into `src/code/` and run `npm run build`. The workflows were tested on n8n 2.49.9: all five import cleanly, and the full chain of Code nodes runs inside n8n's task runner.

On n8n Cloud or another instance without Docker, import `workflows/*.json` in the editor, create the five credentials yourself, re-select the Process message sub-workflow in the Intake's *Process each message* node, and re-select *Inbound Router · Error alerts* as the error workflow in the settings of each other workflow. n8n Cloud has no `$env`, so put your settings into the `SETTINGS_FALLBACK` block at the top of these Code nodes: *Check token & normalize* (Intake), *Load settings* (Process message and Daily digest) and *Format error* (Error alerts). The Setup workflow can't read local files there, so create the spreadsheet (tabs Inbox and Brands) and one Google Doc per brand by hand: paste each `knowledge-base/*.md` file into a doc, and fill the Brands tab from `config/brands.json`.

## Ideas

- Gmail labels per brand and type, and auto-archiving spam.
- Telegram or Slack channels per brand.
- Marking the CRM row `replied` once the draft is sent.
- Notion as an alternative CRM.

## License

[MIT](LICENSE)
