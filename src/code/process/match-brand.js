// Loads the brand list from the "Brands" tab and tries a deterministic match
// (form id or recipient address). The AI gets this as a hint in the next step.
// @include lib/brands.js

const context = $('Skip if already processed').first().json;
const brands = parseBrands($input.all().map((item) => item.json));
if (!brands.length) {
  throw new Error('No active brands in the "Brands" tab of the CRM sheet. Run the Setup workflow or add a row.');
}
const brandMatch = matchBrand(context.message, brands);
return [{ json: { ...context, brands, brand_match: brandMatch } }];
