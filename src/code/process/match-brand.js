// Turns the Brands tab rows (from the cache or the sheet) into the brand list
// and tries a deterministic match by form id or recipient address. The AI
// gets the match as a hint in the next step.
// @include lib/brands.js

const { brand_rows: rows, ...context } = $input.first().json;
const brands = parseBrands(rows ?? []);
if (!brands.length) {
  throw new Error('No active brands in the "Brands" tab of the CRM sheet. Run the Setup workflow or add a row.');
}
const brandMatch = matchBrand(context.message, brands);
return [{ json: { ...context, brands, brand_match: brandMatch } }];
