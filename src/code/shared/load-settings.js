// Starts the context of a run: the inbound message (when there is one) plus
// the router settings from .env via $env. Webhook bookkeeping is left behind.
// @include lib/settings.js

const settings = loadSettings({ requireSheet: true });
return $input.all().map((item) => ({
  json: item.json.message ? { message: item.json.message, settings } : { settings },
}));
