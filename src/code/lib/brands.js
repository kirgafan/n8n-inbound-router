// Shared: brand config, read from the rows of the "Brands" tab.
function splitList(value) {
  return String(value ?? '')
    .split(/[,;\n]/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

function isActive(value) {
  if (value === undefined || value === null || value === '') return true;
  return !/^(false|no|0|off)$/i.test(String(value).trim());
}

function parseBrands(rows) {
  return rows
    .filter((row) => row && String(row.brand_id ?? '').trim() && isActive(row.active))
    .map((row) => ({
      brand_id: String(row.brand_id).trim(),
      name: String(row.name || row.brand_id).trim(),
      description: String(row.description ?? '').trim(),
      inbound_addresses: splitList(row.inbound_addresses),
      form_ids: splitList(row.form_ids),
      faq_doc: String(row.faq_doc ?? '').trim(),
      reply_tone: String(row.reply_tone ?? '').trim(),
      signature: String(row.signature ?? '').trim(),
      booking_url: String(row.booking_url ?? '').trim(),
    }));
}

// Deterministic routing: the form id or the address the message was sent to.
// Patterns in `inbound_addresses`:
//   hello@brand.example   exact address
//   +brand                Gmail plus-alias (you+brand@gmail.com)
//   @brand.example        whole domain
function matchBrand(message, brands) {
  const formId = String(message.form_id ?? '').trim().toLowerCase();
  if (formId) {
    const byForm = brands.find((brand) => brand.form_ids.includes(formId));
    if (byForm) return { brand_id: byForm.brand_id, method: 'form' };
  }
  const recipients = (message.to ?? []).map((address) => String(address).toLowerCase());
  for (const brand of brands) {
    for (const pattern of brand.inbound_addresses) {
      const hit = pattern.startsWith('+')
        ? recipients.some((address) => address.includes(`${pattern}@`))
        : pattern.startsWith('@')
          ? recipients.some((address) => address.endsWith(pattern))
          : recipients.includes(pattern);
      if (hit) return { brand_id: brand.brand_id, method: 'address' };
    }
  }
  return { brand_id: null, method: 'ai' };
}
