// Serves the Brands tab from a 5-minute cache in the workflow's static data.
// Google Sheets allows 60 reads per minute per user, and a burst of messages
// would otherwise read the same rows again for every message.
// Static data is only saved for production runs, so manual test runs always
// read the sheet.
const TTL_MS = 5 * 60 * 1000;

const cache = $getWorkflowStaticData('global');
const fresh = Array.isArray(cache.brandRows) && Date.now() - Number(cache.brandRowsAt || 0) < TTL_MS;
const context = $input.first().json;
return [{ json: { ...context, brand_rows: fresh ? cache.brandRows : null } }];
