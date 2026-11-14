// Rows for the "Brands" tab: config/brands.json + the ids of the new FAQ docs.
// @include-json config/brands.json as BRANDS

const docs = {};
for (const item of $('Prepare FAQ docs').all()) {
  const created = $('Create FAQ doc').all().find((doc) => doc.json.name === item.json.title);
  if (created) docs[item.json.brand_id] = `https://docs.google.com/document/d/${created.json.id}/edit`;
}

return BRANDS.map((brand) => ({
  json: {
    brand_id: brand.brand_id,
    name: brand.name,
    active: true,
    description: brand.description,
    inbound_addresses: brand.inbound_addresses.join(', '),
    form_ids: brand.form_ids.join(', '),
    faq_doc: docs[brand.brand_id] || '',
    reply_tone: brand.reply_tone,
    signature: brand.signature,
    booking_url: brand.booking_url,
  },
}));
