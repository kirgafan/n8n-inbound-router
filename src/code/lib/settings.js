// Shared: router settings.
// Values come from environment variables: .env, passed in by docker compose,
// read through $env. On an instance without env access, such as n8n Cloud,
// put your values into SETTINGS_FALLBACK. It is used whenever a variable is
// missing.
const SETTINGS_FALLBACK = {
  ROUTER_SHEET_ID: '',
  ROUTER_WEBHOOK_TOKEN: '',
  TELEGRAM_CHAT_ID: '',
  GMAIL_ADDRESS: '',
  CLAUDE_MODEL_CLASSIFY: 'claude-opus-5-5',
  CLAUDE_MODEL_DRAFT: 'claude-opus-5-5',
  HOT_LEAD_SCORE: '70',
  TEAM_LANGUAGE: 'English',
  TIMEZONE: 'Europe/Berlin',
};

function readSetting(name) {
  let value;
  try {
    value = $env[name];
  } catch (error) {
    value = undefined; // env access is blocked on this instance, use the fallback
  }
  if (value === undefined || value === null || String(value).trim() === '') {
    return SETTINGS_FALLBACK[name] ?? '';
  }
  return String(value).trim();
}

function loadSettings({ requireSheet = true } = {}) {
  const settings = {
    sheetId: readSetting('ROUTER_SHEET_ID'),
    telegramChatId: readSetting('TELEGRAM_CHAT_ID'),
    gmailAddress: readSetting('GMAIL_ADDRESS'),
    models: {
      classify: readSetting('CLAUDE_MODEL_CLASSIFY'),
      draft: readSetting('CLAUDE_MODEL_DRAFT'),
    },
    hotLeadScore: Number.parseInt(readSetting('HOT_LEAD_SCORE'), 10) || 70,
    teamLanguage: readSetting('TEAM_LANGUAGE'),
    timezone: readSetting('TIMEZONE'),
  };
  if (requireSheet && !settings.sheetId) {
    throw new Error(
      'ROUTER_SHEET_ID is not set. Run the "Inbound Router · Setup" workflow once, ' +
        'put the spreadsheet id into .env and restart n8n (see the quick start in the README).',
    );
  }
  return settings;
}
