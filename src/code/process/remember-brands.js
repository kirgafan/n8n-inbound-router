// Stores the rows just read from the Brands tab in the 5-minute cache and
// passes them on. An empty tab is not cached, so the next message reads again.
const context = $('Brands from cache').first().json;
const rows = $input.all().map((item) => item.json).filter((row) => row && row.brand_id);
if (rows.length) {
  const cache = $getWorkflowStaticData('global');
  cache.brandRows = rows;
  cache.brandRowsAt = Date.now();
}
return [{ json: { ...context, brand_rows: rows } }];
