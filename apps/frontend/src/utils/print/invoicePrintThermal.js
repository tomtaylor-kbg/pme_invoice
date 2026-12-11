import { buildThermalTicketHtml } from "./thermalTicketPrint";

export function buildThermalInvoiceHtml({ invoice, client, settings = {} }) {
  return buildThermalTicketHtml({
    kind: "invoice",
    document: invoice,
    client,
    settings
  });
}
