const dotenv = require("dotenv");

// Load environment variables
dotenv.config();

const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const REQUEST_TIMEOUT_MS = 10000;

/**
 * Send a prepared email through Brevo's transactional API.
 * Brevo only sends from a verified sender, so `email.from` is ignored and the
 * BREVO_SENDER_* address is always used.
 * @param {Object} email - Provider-neutral email from prepareEmail()
 * @returns {Promise<Object>} - Response with messageId
 * @throws {Error} - With `status` set to the HTTP status for API rejections;
 *                   network errors and timeouts have no `status`.
 */
const send = async (email) => {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;

  if (!apiKey || !senderEmail) {
    throw new Error(
      "BREVO_API_KEY or BREVO_SENDER_EMAIL is missing in environment variables"
    );
  }

  const body = {
    sender: {
      name: process.env.BREVO_SENDER_NAME || "DORY",
      email: senderEmail,
    },
    to: email.to.map((address) => ({ email: address })),
    subject: email.subject,
    htmlContent: email.html,
  };

  if (email.cc) body.cc = email.cc.map((address) => ({ email: address }));
  if (email.bcc) body.bcc = email.bcc.map((address) => ({ email: address }));
  if (email.replyTo) body.replyTo = { email: email.replyTo };
  if (email.attachments.length > 0) {
    body.attachment = email.attachments.map((file) => ({
      name: file.filename,
      content: file.content,
    }));
  }

  let response;
  try {
    response = await fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    // Network failure or timeout: no HTTP status, so callers treat it as an outage
    throw new Error(`Brevo request failed: ${error.message}`);
  }

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      `Brevo API error ${response.status}: ${result.message || "unknown error"}`
    );
    error.status = response.status;
    throw error;
  }

  return { messageId: result.messageId };
};

module.exports = { send };
