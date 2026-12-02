const { Resend } = require("resend");
const dotenv = require("dotenv");

// Load environment variables
dotenv.config();

const apiKey = process.env.RESEND_API_KEY;
if (!apiKey) {
  console.error("RESEND_API_KEY is missing in environment variables");
}

const resend = new Resend(apiKey);

// Default sender address
const DEFAULT_FROM = "DORY <noreply@groceriacorporation.com>";

/**
 * Retry a function with exponential backoff
 * @param {Function} fn - Function to retry
 * @param {number} maxRetries - Maximum number of retries
 * @param {number} initialDelay - Initial delay in ms
 * @returns {Promise<any>} - Result of the function
 */
const retryWithBackoff = async (fn, maxRetries = 3, initialDelay = 300) => {
  let retries = 0;

  while (true) {
    try {
      return await fn();
    } catch (error) {
      retries++;

      // If we've hit max retries or it's not a connection error, throw
      if (
        retries >= maxRetries ||
        (error.code !== "ECONNRESET" &&
          error.code !== "ETIMEDOUT" &&
          error.code !== "ECONNREFUSED")
      ) {
        throw error;
      }

      // Calculate delay with exponential backoff
      const delay = initialDelay * Math.pow(2, retries - 1);
      console.log(
        `Retry attempt ${retries} after ${delay}ms for error: ${error.code}`
      );

      // Wait before retrying
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
};

/**
 * Send a prepared email through Resend
 * @param {Object} email - Provider-neutral email from prepareEmail()
 * @returns {Promise<Object>} - Response with messageId
 * @throws {Error} - With `status` set to the HTTP status when Resend rejects
 */
const send = async (email) => {
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is missing in environment variables");
  }

  // Configure email options for Resend
  const emailOptions = {
    from: email.from || DEFAULT_FROM,
    to: email.to,
    subject: email.subject,
    html: email.html,
  };

  if (email.cc) emailOptions.cc = email.cc;
  if (email.bcc) emailOptions.bcc = email.bcc;
  if (email.replyTo) emailOptions.reply_to = email.replyTo;
  if (email.attachments.length > 0) emailOptions.attachments = email.attachments;

  // Send the email using Resend with retry mechanism
  const result = await retryWithBackoff(() => resend.emails.send(emailOptions));

  // The Resend SDK returns { data, error } instead of throwing on API errors
  if (result.error) {
    const error = new Error(`Resend API error: ${result.error.message}`);
    error.status = result.error.statusCode;
    throw error;
  }

  return { messageId: result.data.id };
};

module.exports = { send };
