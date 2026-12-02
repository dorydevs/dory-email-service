const brevoService = require("./brevo-email-service");
const resendService = require("./resend-email-service");
const { prepareEmail } = require("./email-payload");

const providers = {
  brevo: brevoService,
  resend: resendService,
};

// After this many consecutive outage-type failures, skip a provider for a while
const BREAKER_THRESHOLD = 3;
const BREAKER_COOLDOWN_MS = 60000;

const breakers = {
  brevo: { failures: 0, openUntil: 0 },
  resend: { failures: 0, openUntil: 0 },
};

/**
 * Providers in the order they should be tried. EMAIL_PRIMARY_PROVIDER
 * (brevo | resend) picks the primary; the other one is the fallback.
 * @returns {string[]} - Provider names
 */
const getProviderOrder = () =>
  process.env.EMAIL_PRIMARY_PROVIDER === "resend"
    ? ["resend", "brevo"]
    : ["brevo", "resend"];

/**
 * Whether an error means "this provider is unavailable" (try the next one)
 * rather than "this email is bad" (it would fail on every provider).
 * Errors without an HTTP status are network failures or timeouts. 401/403
 * mean a rejected or expired API key, which is also an outage for us.
 * @param {Error} error - Error thrown by a provider
 * @returns {boolean}
 */
const isProviderUnavailable = (error) =>
  !error.status ||
  error.status >= 500 ||
  [401, 403, 408, 429].includes(error.status);

const recordSuccess = (name) => {
  breakers[name].failures = 0;
  breakers[name].openUntil = 0;
};

const recordFailure = (name) => {
  const breaker = breakers[name];
  breaker.failures++;
  if (breaker.failures >= BREAKER_THRESHOLD) {
    breaker.openUntil = Date.now() + BREAKER_COOLDOWN_MS;
    console.warn(
      `${name} failed ${breaker.failures} times in a row, skipping it for ${
        BREAKER_COOLDOWN_MS / 1000
      }s`
    );
  }
};

/**
 * Send an email using a template, trying the primary provider first and
 * falling back to the other one if the primary is unavailable.
 * @param {string|string[]} to - Recipient email address or addresses
 * @param {string} subject - Email subject
 * @param {string} templateName - Name of the template to use (without extension)
 * @param {Object} data - Data to be used in the template
 * @param {Object} options - Additional options for sending email
 * @returns {Promise<Object>} - Response with messageId and the provider used
 */
const sendEmailWithTemplate = async (
  to,
  subject,
  templateName,
  data = {},
  options = {}
) => {
  const email = await prepareEmail(to, subject, templateName, data, options);

  const order = getProviderOrder();
  let lastError = null;

  for (const name of order) {
    // Skip a tripped provider, unless it is the last one left to try
    if (
      breakers[name].openUntil > Date.now() &&
      name !== order[order.length - 1]
    ) {
      console.warn(`Skipping ${name}: circuit open after repeated failures`);
      continue;
    }

    try {
      const result = await providers[name].send(email);
      recordSuccess(name);
      if (name !== order[0]) {
        console.warn(`Email sent via fallback provider ${name}`);
      }
      return { ...result, provider: name };
    } catch (error) {
      lastError = error;

      // A bad email (e.g. invalid recipient) would fail anywhere: don't fall back
      if (!isProviderUnavailable(error)) {
        throw error;
      }

      recordFailure(name);
      console.error(`${name} unavailable, trying next provider:`, error.message);
    }
  }

  console.error("All email providers failed");
  throw lastError;
};

module.exports = { sendEmailWithTemplate };
