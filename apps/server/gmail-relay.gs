/**
 * Ramy Tounsi — Gmail relay
 * Paste this into https://script.google.com (New project), set SECRET, then
 * Deploy → New deployment → type "Web app" → Execute as: Me → Who has access: Anyone → Deploy.
 * Copy the web app URL into GMAIL_SCRIPT_URL on Render, and the same secret into GMAIL_SCRIPT_SECRET.
 */
const SECRET = 'PUT-A-LONG-RANDOM-SECRET-HERE';

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.secret !== SECRET) return reply({ ok: false, error: 'forbidden' });
    if (!body.to || !body.subject) return reply({ ok: false, error: 'missing fields' });
    MailApp.sendEmail({ to: body.to, subject: body.subject, htmlBody: body.html, name: body.name || 'Ramy Tounsi' });
    return reply({ ok: true, remaining: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
