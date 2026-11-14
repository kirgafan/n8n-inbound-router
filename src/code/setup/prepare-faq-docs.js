// Prepares one Google Doc per brand from the knowledge-base/<brand_id>.md files.
// @include-json config/brands.json as BRANDS

const results = [];
for (const item of $input.all()) {
  const fileName = item.binary?.data?.fileName || item.json.fileName || '';
  const brandId = fileName.replace(/\.md$/i, '');
  const brand = BRANDS.find((candidate) => candidate.brand_id === brandId);
  if (!brand) continue; // a file that does not belong to a configured brand
  results.push({
    json: {
      brand_id: brandId,
      title: `${brand.name} knowledge base (Inbound Router)`,
      text: String(item.json.data ?? '').trim(),
    },
  });
}
if (!results.length) {
  throw new Error('No knowledge-base/<brand_id>.md file matches a brand in config/brands.json.');
}
return results;
