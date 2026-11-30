function buildInvoiceNumber(issueDate = new Date(), sequence) {
  const date = issueDate instanceof Date ? issueDate : new Date(issueDate);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}-${String(sequence).padStart(4, "0")}`;
}

function parseInvoiceSequence(number) {
  const normalized = String(number || "");
  const current = normalized.match(/^\d{4}-\d{2}-(\d+)$/);
  if (current) return Number(current[1] || 0);
  const legacy = normalized.match(/^[A-Z0-9]+-\d{4}-(\d+)$/i);
  return legacy ? Number(legacy[1] || 0) : 0;
}

module.exports = { buildInvoiceNumber, parseInvoiceSequence };
