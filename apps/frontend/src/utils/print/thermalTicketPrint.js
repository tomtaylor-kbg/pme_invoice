import {
  escapeHtml,
  formatISODate,
  formatMoney,
  invoiceDisplayNumber,
  invoiceLineTotal,
  invoiceLinesTotal,
  invoicePaymentTotal,
  invoicePaymentStatusLabel,
  paymentMethodLabel
} from "../formatters.js";
import { formatWorkspaceAddress, formatWorkspaceContact } from "./invoicePrintShared.js";

export function buildThermalTicketHtml({ kind = "invoice", document: source = {}, client, settings = {} }) {
  const isOrder = kind === "order";
  const currency = source?.currency || "USD";
  const lines = (Array.isArray(source?.lines) ? source.lines : []).filter(
    (line) => String(line?.description || "").trim() || Number(line?.quantity || 0) > 0 || Number(line?.unitPrice || 0) > 0
  );
  const companyName = settings.companyName || "Mon entreprise";
  const address = formatWorkspaceAddress(settings);
  const contact = formatWorkspaceContact(settings);
  const logo = String(settings.logoDataUrl || "");
  const clientName = [
    client?.company,
    client?.displayName,
    [client?.firstName, client?.lastName].filter(Boolean).join(" ").trim(),
    client?.customerName,
    client?.customerCompany,
    source?.customerName,
    source?.customerCompany
  ].find((value) => value && !["null", "undefined", "ponctuel"].includes(String(value).trim().toLowerCase())) || "Client comptoir";
  const clientPhone = client?.phone || client?.customerPhone || source?.customerPhone || "";
  const title = isOrder ? "Commande" : "Facture";
  const documentLabel = isOrder
    ? `COMMANDE N° ${source?.number || ""}`
    : `FACTURE N° ${invoiceDisplayNumber(source?.number)}`;
  const date = isOrder ? source?.issueDate : source?.issueDate;
  const totalHT = isOrder
    ? lines.reduce((sum, line) => sum + Number(line.quantity || 0) * Number(line.unitPrice || 0), 0)
    : invoiceLinesTotal(lines);
  const configuredVatRate = Number(settings?.vatRate);
  const taxRate = isOrder ? 0 : (configuredVatRate === 0 ? 0 : Number(source?.taxRate ?? (configuredVatRate || 20)));
  const isVatActive = taxRate > 0;
  const totalTTC = isVatActive ? totalHT * (1 + taxRate / 100) : totalHT;
  const paid = isOrder ? 0 : Number(source?.amountPaid ?? invoicePaymentTotal(source?.payments || []));
  const balanceDue = isOrder ? 0 : Math.max(0, Number(source?.balanceDue ?? totalTTC - paid));
  const paymentStatus = isOrder ? "" : invoicePaymentStatusLabel({
    ...source,
    total: Number(source?.total ?? totalTTC),
    amountPaid: paid
  });
  const showPaymentNotice = isOrder && source?.status === "pending" && source?.paymentStatus !== "paid";
  const filename = escapeHtml(`${title} ${source?.number || "ticket"}`.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-"));

  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${filename}</title>
    <style>
      @page { size: 80mm auto; margin: 0; }
      * { box-sizing: border-box; }
      html, body { width: 80mm; margin: 0; padding: 0; color: #111; background: #fff; font-family: Arial, sans-serif; }
      body { padding: 4mm; }
      .ticket { width: 72mm; margin: 0 auto; font-size: 11px; line-height: 1.4; }
      .center { text-align: center; }
      .brand { display: grid; justify-items: center; gap: 2px; overflow-wrap: anywhere; }
      .logo { max-width: 30mm; max-height: 16mm; object-fit: contain; margin-bottom: 2px; }
      .company-name { font-size: 16px; line-height: 1.2; }
      .muted { color: #444; }
      .small { font-size: 10px; }
      .doc-title { margin-top: 5px; font-size: 14px; font-weight: 700; text-transform: uppercase; }
      .divider { margin: 8px 0; border-top: 1px dashed #555; }
      .meta { display: grid; gap: 3px; }
      .meta-row, .line-total, .total-row { display: flex; justify-content: space-between; gap: 8px; }
      .meta-row span:first-child, .line-detail, .total-row { color: #333; }
      .meta-row strong, .line-total strong, .total-row strong { text-align: right; }
      .items { display: grid; gap: 5px; }
      .items-heading { margin-bottom: 3px; font-weight: 700; }
      .item { display: grid; grid-template-columns: 24px minmax(0, 1fr) max-content; align-items: start; gap: 5px; padding-bottom: 4px; border-bottom: 1px dotted #999; overflow-wrap: anywhere; }
      .item-quantity { color: #333; font-variant-numeric: tabular-nums; }
      .item-name { font-weight: 700; }
      .item-unit { margin-top: 1px; color: #444; font-size: 10px; }
      .item-total { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .totals { display: grid; gap: 4px; }
      .grand-total { margin-top: 3px; padding: 7px 0; border-top: 1px dashed #555; border-bottom: 1px dashed #555; font-size: 14px; font-weight: 700; }
      .payment-notice { margin: 12px 0 4px; text-align: center; font-size: 14px; font-weight: 700; }
      .payment-state { display: grid; gap: 4px; }
      .payment-list { display: grid; gap: 3px; margin-top: 4px; }
      .thanks { margin: 12px 0; text-align: center; font-size: 16px; font-weight: 700; }
      @media print { html, body { width: 80mm; } body { padding: 3mm; } }
    </style>
  </head>
  <body>
    <main class="ticket">
      <header class="brand center">
        ${logo ? `<img class="logo" src="${escapeHtml(logo)}" alt="Logo ${escapeHtml(companyName)}" />` : ""}
        <strong class="company-name">${escapeHtml(companyName)}</strong>
        ${address ? `<span class="muted small">${escapeHtml(address)}</span>` : ""}
        ${contact ? `<span class="muted small">${escapeHtml(contact)}</span>` : ""}
        ${settings.businessSector ? `<span class="muted small">${escapeHtml(settings.businessSector)}</span>` : ""}
        <div class="doc-title">${escapeHtml(documentLabel)}</div>
      </header>

      <div class="divider"></div>
      <section class="meta">
        <div class="meta-row"><span>${isOrder ? "Date de création" : "Date d’édition"}</span><strong>${escapeHtml(formatISODate(date))}</strong></div>
        <div class="meta-row"><span>Client</span><strong>${escapeHtml(clientName)}</strong></div>
        ${clientPhone ? `<div class="meta-row"><span>Téléphone</span><strong>${escapeHtml(clientPhone)}</strong></div>` : ""}
      </section>

      <div class="divider"></div>
      <section class="items" aria-label="${isOrder ? "Travail demandé" : "Prestations"}">
        <div class="items-heading">${isOrder ? "Travail demandé" : "Libellé / détails"}</div>
        ${lines.map((line) => {
          const quantity = Number(line.quantity || 0);
          const unitPrice = Number(line.unitPrice || 0);
          const lineTotal = isOrder ? quantity * unitPrice : invoiceLineTotal(line);
          const unit = line.unit ? `${line.unit} · ` : "";
          return `<article class="item">
            <span class="item-quantity">${escapeHtml(quantity)}×</span>
            <div>
              <div class="item-name">${escapeHtml(line.description || (isOrder ? "Travail demandé" : "Prestation"))}</div>
              <div class="item-unit">${escapeHtml(unit)}PU ${escapeHtml(formatMoney(unitPrice, currency))}</div>
            </div>
            <strong class="item-total">${escapeHtml(formatMoney(lineTotal, currency))}</strong>
          </article>`;
        }).join("") || `<span class="muted">Aucune ligne</span>`}
      </section>

      <div class="divider"></div>
      <section class="totals">
        ${isVatActive ? `
          <div class="total-row"><span>Total HT</span><strong>${escapeHtml(formatMoney(totalHT, currency))}</strong></div>
          <div class="total-row grand-total"><span>Total TTC</span><strong>${escapeHtml(formatMoney(totalTTC, currency))}</strong></div>
        ` : `
          <div class="total-row grand-total"><span>TOTAL</span><strong>${escapeHtml(formatMoney(totalTTC, currency))}</strong></div>
        `}
      </section>

      ${showPaymentNotice ? `<div class="payment-notice">PAYEZ A LA CAISSE</div>` : ""}
      ${isOrder ? "" : `
        <div class="divider"></div>
        <section class="payment-state">
          <div class="total-row"><span>Payé</span><strong>${escapeHtml(formatMoney(paid, currency))}</strong></div>
          ${balanceDue ? `<div class="total-row"><span>Reste à payer</span><strong>${escapeHtml(formatMoney(balanceDue, currency))}</strong></div>` : ""}
          <div class="total-row"><span>Statut</span><strong>${escapeHtml(paymentStatus)}</strong></div>
          ${(source?.payments || []).length ? `<div class="payment-list small">${source.payments.map((payment) => `<div>${escapeHtml(formatISODate(payment.paidAt))} · ${escapeHtml(paymentMethodLabel(payment.method))} · ${escapeHtml(formatMoney(payment.amount, currency))}</div>`).join("")}</div>` : ""}
        </section>
      `}

      ${isOrder ? "" : `<div class="thanks">MERCI DE VOTRE CONFIANCE</div>`}
    </main>
  </body>
</html>`;
}

export function buildThermalOrderHtml({ order, client, settings = {} }) {
  return buildThermalTicketHtml({
    kind: "order",
    document: order,
    client: client || order?.client,
    settings
  });
}
