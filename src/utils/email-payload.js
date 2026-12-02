const path = require("path");
const fs = require("fs");
const templateService = require("../services/template.service");

const toArray = (value) => (Array.isArray(value) ? value : [value]);

/**
 * Resolve attachment options into [{ filename, content (base64) }].
 * Unreadable or missing files are skipped with a warning.
 * @param {Object[]} attachments - Attachment options ({ content } or { path })
 * @returns {Object[]} - Valid attachments
 */
const loadAttachments = (attachments) =>
  attachments
    .map((file) => {
      try {
        // Inline base64 content (e.g. a PDF generated at request time).
        // Takes precedence over path so callers can attach dynamic files.
        if (file.content) {
          return {
            filename: file.filename || "attachment",
            content: file.content,
          };
        }

        let filePath = file.path;
        // If the path is not absolute, resolve it to src/attachments
        if (filePath && !path.isAbsolute(filePath)) {
          filePath = path.resolve(__dirname, "../attachments", filePath);
        }
        if (!filePath || !fs.existsSync(filePath)) {
          console.warn(`Attachment not found: ${filePath}`);
          return null;
        }

        const fileBuffer = fs.readFileSync(filePath);
        return {
          filename: file.filename || path.basename(filePath),
          content: fileBuffer.toString("base64"),
        };
      } catch (err) {
        console.error("Error reading attachment:", err);
        return null;
      }
    })
    .filter(Boolean);

/**
 * Compile the template and normalise options into a provider-neutral email.
 * Runs once per request, before any provider is tried, so a missing template
 * fails fast and never triggers a provider fallback.
 * @param {string|string[]} to - Recipient email address or addresses
 * @param {string} subject - Email subject
 * @param {string} templateName - Name of the template to use (without extension)
 * @param {Object} data - Data to be used in the template
 * @param {Object} options - Additional options (from, cc, bcc, replyTo, attachments)
 * @returns {Promise<Object>} - { from, to, cc, bcc, replyTo, subject, html, attachments }
 */
const prepareEmail = async (
  to,
  subject,
  templateName,
  data = {},
  options = {}
) => {
  const html = await templateService.getCompiledTemplate(templateName, data);

  return {
    from: options.from,
    to: toArray(to),
    cc: options.cc ? toArray(options.cc) : undefined,
    bcc: options.bcc ? toArray(options.bcc) : undefined,
    replyTo: options.replyTo,
    subject,
    html,
    attachments: Array.isArray(options.attachments)
      ? loadAttachments(options.attachments)
      : [],
  };
};

module.exports = { prepareEmail };
