const nodemailer = require('nodemailer');

let cachedTransporter = null;

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getTransporter() {
    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
        return null;
    }

    if (!cachedTransporter) {
        const port = Number(process.env.SMTP_PORT) || 587;
        cachedTransporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port,
            secure: port === 465,
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        });
    }

    return cachedTransporter;
}

async function sendMail({ to, subject, text, html }) {
    const transporter = getTransporter();

    if (!transporter) {
        console.log('[mailService fallback]', { to, subject, text });
        return { fallback: true };
    }

    return transporter.sendMail({
        from: process.env.MAIL_FROM || process.env.SMTP_USER,
        to,
        subject,
        text,
        html,
    });
}

function buildEmailLayout({ title, bodyHtml }) {
    return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0b0b0b;color:#dddddd;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0b0b0b;padding:32px 16px;">
        <tr>
            <td align="center">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#171717;border:1px solid #2a2a2a;border-radius:12px;overflow:hidden;">
                    <tr>
                        <td style="padding:24px 28px;border-bottom:1px solid #262626;">
                            <span style="font-size:20px;font-weight:700;letter-spacing:0.5px;color:#dddddd;">GameSync</span>
                        </td>
                    </tr>
                    <tr>
                        <td style="padding:28px;color:#dddddd;font-size:15px;line-height:1.6;">
                            ${bodyHtml}
                        </td>
                    </tr>
                    <tr>
                        <td style="padding:18px 28px;border-top:1px solid #262626;color:#8a8a8a;font-size:12px;">
                            Este é um e-mail automático da GameSync. Por favor, não responda.
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>`;
}

async function sendPasswordResetEmail({ to, name, code }) {
    const safeName = escapeHtml(name || 'usuário');
    const safeCode = escapeHtml(code);
    const subject = 'GameSync — Código de recuperação de senha';
    const text = `Olá, ${name || 'usuário'}! Seu código de verificação da GameSync é: ${code}. Este código é válido por 15 minutos. Se você não solicitou a redefinição de senha, ignore este e-mail.`;
    const html = buildEmailLayout({
        title: subject,
        bodyHtml: `
            <p style="margin:0 0 16px 0;">Olá, <strong>${safeName}</strong>!</p>
            <p style="margin:0 0 20px 0;">Recebemos uma solicitação para redefinir a senha da sua conta na GameSync. Use o código abaixo para continuar:</p>
            <div style="margin:24px 0;padding:18px;background-color:#0b0b0b;border:1px solid #2f2f2f;border-radius:10px;text-align:center;">
                <span style="font-size:32px;font-weight:700;letter-spacing:8px;color:#dddddd;">${safeCode}</span>
            </div>
            <p style="margin:0 0 12px 0;color:#b5b5b5;">Este código é válido por <strong>15 minutos</strong>.</p>
            <p style="margin:0;color:#8a8a8a;font-size:13px;">Se você não solicitou a recuperação de senha, basta ignorar este e-mail com segurança.</p>
        `,
    });

    return sendMail({ to, subject, text, html });
}

async function sendStockAlertEmail({ to, name, productName, productUrl }) {
    const safeName = escapeHtml(name || 'usuário');
    const safeProductName = escapeHtml(productName);
    const safeProductUrl = escapeHtml(productUrl);
    const subject = `GameSync — ${productName} voltou ao estoque!`;
    const text = `Olá, ${name || 'usuário'}! Boa notícia: ${productName} voltou ao estoque na GameSync. Acesse agora: ${productUrl}`;
    const html = buildEmailLayout({
        title: subject,
        bodyHtml: `
            <p style="margin:0 0 16px 0;">Olá, <strong>${safeName}</strong>!</p>
            <p style="margin:0 0 20px 0;">Boa notícia: o produto <strong>${safeProductName}</strong> está disponível novamente no estoque da GameSync.</p>
            <div style="margin:24px 0;text-align:center;">
                <a href="${safeProductUrl}" style="display:inline-block;padding:12px 24px;background-color:#dddddd;color:#0b0b0b;text-decoration:none;font-weight:700;border-radius:8px;font-size:14px;">
                    Ver produto
                </a>
            </div>
            <p style="margin:0;color:#8a8a8a;font-size:13px;">Se o botão não funcionar, copie e cole este link no navegador:<br /><a href="${safeProductUrl}" style="color:#dddddd;">${safeProductUrl}</a></p>
        `,
    });

    return sendMail({ to, subject, text, html });
}

module.exports = {
    sendPasswordResetEmail,
    sendStockAlertEmail,
};
