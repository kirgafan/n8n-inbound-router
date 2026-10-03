// Builds the Claude request that classifies the message and extracts contact
// data. Structured outputs (json_schema) guarantee the reply matches the schema.
// @include lib/anthropic.js
// @include lib/prompts.js

const context = $input.first().json;
const { message, brands, brand_match: brandMatch, settings } = context;

const body = anthropicBody({
  model: settings.models.classify,
  maxTokens: 4000,
  effort: 'low',
  system: classifySystemPrompt({ brands, brandMatch, teamLanguage: settings.teamLanguage }),
  user: renderMessage(message),
  schema: classificationSchema(brands.map((brand) => brand.brand_id)),
});

return [{ json: { ...context, anthropic: { headers: anthropicHeaders(body.model), body } } }];
