const provider = (process.env.EMAIL_PROVIDER ?? 'none').toLowerCase();
const from = process.env.EMAIL_FROM ?? 'Ramy Tounsi <no-reply@example.com>';

export const emailEnabled = provider === 'brevo' || provider === 'resend';

function parseFrom(value: string) {
  const m = value.match(/^(.*)<(.+)>$/);
  return m ? { name: m[1].trim(), email: m[2].trim() } : { name: 'Ramy Tounsi', email: value.trim() };
}

function loginEmailHtml(code: string) {
  return `<div style="font-family:Arial,sans-serif;background:#f6efe2;padding:32px">
  <div style="max-width:420px;margin:auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #e5d6bd">
    <div style="background:#0b5ea8;color:#fff;padding:20px 24px;font-size:22px;font-weight:bold">🃏 Ramy Tounsi</div>
    <div style="padding:24px;color:#3b2a1a">
      <p style="margin:0 0 12px">Ahla bik! Your login code:</p>
      <p style="font-size:36px;letter-spacing:10px;font-weight:bold;margin:8px 0 16px;color:#b3261e">${code}</p>
      <p style="margin:0;color:#7a6650;font-size:13px">Valid for 10 minutes. If you didn't ask for it, ignore this email.</p>
    </div>
  </div></div>`;
}

export async function sendLoginCode(to: string, code: string): Promise<void> {
  const subject = `${code} — your Ramy Tounsi code`;
  const html = loginEmailHtml(code);
  if (provider === 'brevo') {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY ?? '', 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: parseFrom(from), to: [{ email: to }], subject, htmlContent: html }),
    });
    if (!res.ok) throw new Error(`brevo ${res.status}: ${await res.text()}`);
    return;
  }
  if (provider === 'resend') {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY ?? ''}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!res.ok) throw new Error(`resend ${res.status}: ${await res.text()}`);
    return;
  }
  console.log(`[email disabled] login code for ${to}: ${code}`);
}
