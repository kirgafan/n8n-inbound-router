// "Find in CRM" returns the existing row when this message_id was logged
// before (Gmail re-delivery, Tally retry, a re-sent test). Stop quietly then.
const context = $('Load settings').first().json;
const alreadyLogged = $input.all().some((item) => item.json && item.json.message_id);
if (alreadyLogged) return [];
return [{ json: context }];
