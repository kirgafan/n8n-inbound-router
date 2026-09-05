# n8n Inbound Router

An n8n setup that triages inbound email and form leads for several brands with
Claude, drafts replies in Gmail, logs everything to a Google Sheets mini-CRM and
alerts the team on Telegram.

Work in progress.

## Run n8n locally

```bash
cp .env.example .env
docker compose up -d   # http://localhost:5678
```
