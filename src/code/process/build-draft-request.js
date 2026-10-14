// Builds the Claude request for the reply draft, grounded in the brand's
// knowledge base (the Google Doc loaded by "Load brand FAQ").
// @include lib/anthropic.js
// @include lib/prompts.js

const context = $('Parse classification').first().json;
const faq = $input.first().json;
const knowledgeBase = typeof faq.content === 'string' ? faq.content.trim() : '';

const body = anthropicBody({
  model: context.settings.models.draft,
  maxTokens: 8000,
  effort: 'medium',
  system: draftSystemPrompt({ brand: context.brand, knowledgeBase, classification: context.classification }),
  user: draftUserPrompt({ message: context.message, classification: context.classification }),
  schema: DRAFT_SCHEMA,
});

return [
  {
    json: {
      ...context,
      knowledge_base_loaded: Boolean(knowledgeBase),
      anthropic: { headers: anthropicHeaders(body.model), body },
    },
  },
];
