import { escapeHtml, formatISODate, formatMoney } from "../formatters";
import { formatWorkspaceAddress, formatWorkspaceBankInfo, formatWorkspaceContact, formatWorkspaceLegalInfo } from "./invoicePrintShared";

function operationType(operation) {
  if (operation.conversionId) return "Conversion interne";
  if (operation.type === "in") return "Encaissement";
  if (operation.cashDepositId || operation.cashDisbursement?.kind === "external_deposit") return "Versement";
  return "Décaissement";
}

function isDepositOperation(operation) {
  return Boolean(operation.cashDepositId || operation.cashDisbursement?.kind === "external_deposit");
}

function operationDescription(operation) {
  if (!operation.conversion) return operation.description || "—";
  return `${operation.description || "Conversion interne"} · ${operation.conversion.sourceCurrency} ${operation.conversion.sourceAmount} → ${operation.conversion.targetCurrency} ${operation.conversion.targetAmount} · taux ${operation.conversion.exchangeRate}`;
}

export function buildCashDailyReportPrintHtml({ report, settings = {} }) {
  const companyName = settings.companyName || "Mon entreprise";
  const address = formatWorkspaceAddress(settings);
  const contact = formatWorkspaceContact(settings);
  const legal = formatWorkspaceLegalInfo(settings);
  const bank = formatWorkspaceBankInfo(settings);
  const isMonthly = report?.period === "month" || /^\d{4}-\d{2}$/.test(String(report?.period || ""));
  const sessions = report?.sessions || [];
  const carryForward = !isMonthly ? report?.carryForward : null;
  const carryForwardEntries = Object.entries(carryForward?.balances || {});
  const inTotals = report?.inTotals || {};
  const outTotals = report?.outTotals || {};
  const depositTotals = report?.depositTotals || {};
  const hasDeposits = Object.values(depositTotals).some((amount) => Number(amount || 0) > 0);
  const netTotals = report?.netTotals || {};
  const balances = report?.totals || {};
  const currencies = [...new Set([...Object.keys(inTotals), ...Object.keys(outTotals), ...Object.keys(depositTotals), ...Object.keys(netTotals), ...Object.keys(balances)])];
  const operations = sessions
    .flatMap((session) => (session.movements || []).map((movement) => ({ ...movement, operator: session.operator?.name || session.operator?.email || "—" })))
    .sort((first, second) => new Date(first.createdAt) - new Date(second.createdAt));
  const ordinaryOperations = operations.filter((movement) => !movement.conversionId && !isDepositOperation(movement));
  const collectionOperations = ordinaryOperations.filter((movement) => movement.type === "in");
  const disbursementOperations = ordinaryOperations.filter((movement) => movement.type !== "in");
  const depositOperations = operations.filter((movement) => !movement.conversionId && isDepositOperation(movement));
  const conversionOperations = operations.filter((movement) => movement.conversionId);
  const summary = currencies.map((currency) => `<tr><th>${escapeHtml(currency)}</th><td class="in">${escapeHtml(formatMoney(inTotals[currency] || 0, currency))}</td><td class="out">${escapeHtml(formatMoney(outTotals[currency] || 0, currency))}</td>${hasDeposits ? `<td class="out">${escapeHtml(formatMoney(depositTotals[currency] || 0, currency))}</td>` : ""}<td class="balance">${escapeHtml(formatMoney(isMonthly ? netTotals[currency] || 0 : balances[currency] || 0, currency))}</td></tr>`).join("");
  const rowFor = (movement, index) => `<tr><td>${index + 1}</td>${isMonthly ? `<td>${escapeHtml(formatISODate(movement.createdAt))}</td>` : ""}<td>${escapeHtml(movement.operator)}</td><td>${escapeHtml(operationType(movement))}</td><td>${escapeHtml(operationDescription(movement))}</td><td class="amount ${movement.conversionId ? "" : movement.type === "in" ? "in" : "out"}">${escapeHtml(formatMoney(movement.amount, movement.currency))}</td></tr>`;
  const collectionRows = collectionOperations.map(rowFor).join("");
  const disbursementRows = disbursementOperations.map(rowFor).join("");
  const depositRows = depositOperations.map(rowFor).join("");
  const conversionRows = conversionOperations.map(rowFor).join("");
  const operationsHeader = `<thead><tr><th>#</th>${isMonthly ? "<th>Date</th>" : ""}<th>Opérateur</th><th>Type</th><th>Description</th><th>Montant</th></tr></thead>`;
  const reportTitle = isMonthly ? "Rapport mensuel de caisse" : "Rapport journalier de caisse";
  const reportDate = isMonthly ? `Mois de ${formatISODate(report?.date).replace(/^1 /, "")}` : formatISODate(report?.date);

  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <title>${escapeHtml(reportTitle)}</title>
    <style>
      @page { size: A4; margin: 12mm 14mm; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; background: #fff; color: #0f172a; }
      body { font: 10px Inter, Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .page { width: 100%; min-height: 273mm; margin: 0; padding: 0; display: flex; flex-direction: column; }
      .top { display: grid; justify-items: center; gap: 4px; margin-bottom: 12px; padding: 0 0 10px; border-bottom: 2px solid #0f172a; text-align: center; }
      .logo { max-width: 130px; max-height: 55px; object-fit: contain; }
      .company { font-size: 18px; font-weight: 750; line-height: 1.15; }
      .muted { color: #475569; }
      .sector { color: #1d4ed8; font-weight: 600; }
      .title { margin-bottom: 12px; text-align: center; }
      .title h1 { margin: 0; font-size: 16px; line-height: 1.2; text-transform: uppercase; }
      .title p { margin: 4px 0 0; color: #64748b; }
      .summary-table, .operations { width: 100%; border-collapse: collapse; }
      .summary-table { margin-bottom: 14px; }
      .summary-table thead, .operations thead { display: table-header-group; }
      .summary-table tr, .operations tr { break-inside: avoid; page-break-inside: avoid; }
      .summary-table th, .summary-table td, .operations th, .operations td { padding: 6px 6px; border-bottom: 1px solid #e2e8f0; text-align: left; vertical-align: top; }
      .summary-table thead th, .operations th { color: #64748b; font-size: 9px; text-transform: uppercase; }
      .summary-table td:not(:first-child), .summary-table th:not(:first-child), .amount { text-align: right !important; white-space: nowrap; }
      .summary-table .in, .amount.in { color: #15803d; }
      .summary-table .out, .amount.out { color: #b91c1c; }
      .summary-table .balance { font-size: 12px; font-weight: 800; }
      .carry-forward { margin-bottom: 14px; break-inside: avoid; page-break-inside: avoid; }
      .carry-forward h2 { margin: 0 0 4px; font-size: 12px; }
      .carry-forward p { margin: 0 0 6px; color: #64748b; }
      .carry-forward table { width: 100%; border-collapse: collapse; }
      .carry-forward th, .carry-forward td { padding: 6px; border-bottom: 1px solid #e2e8f0; text-align: left; }
      .carry-forward th:last-child, .carry-forward td:last-child { text-align: right; }
      .carry-forward th { color: #64748b; font-size: 9px; text-transform: uppercase; }
      .operations { font-size: 9.5px; }
      .operations td:nth-last-child(2) { overflow-wrap: anywhere; }
      .empty { padding: 20px; color: #64748b; text-align: center; }
      .closing { flex: 1; display: flex; flex-direction: column; margin-top: 16px; break-inside: avoid; page-break-inside: avoid; }
      .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 0; break-inside: avoid; page-break-inside: avoid; }
      .signature { text-align: center; }
      .signature .seal { height: 13mm; margin-bottom: 4px; border-bottom: 1px dashed #94a3b8; color: #94a3b8; font-size: 9px; }
      .signature strong { display: block; }
      .footer { margin-top: auto; padding-top: 8px; border-top: 1px solid #cbd5e1; color: #475569; line-height: 1.4; text-align: center; }
      .footer span { display: block; }
      .small { margin-top: 2px; font-size: 9px; }
      @media print { .page { border: 0; } }
    </style>
  </head>
  <body>
    <main class="page">
      <header class="top">
        ${settings.logoDataUrl ? `<img class="logo" src="${escapeHtml(settings.logoDataUrl)}" alt="Logo ${escapeHtml(companyName)}">` : ""}
        <strong class="company">${escapeHtml(companyName)}</strong>
        ${address ? `<span class="muted">${escapeHtml(address)}</span>` : ""}
        ${contact ? `<span class="muted">${escapeHtml(contact)}</span>` : ""}
        ${settings.businessSector ? `<span class="muted sector">${escapeHtml(settings.businessSector)}</span>` : ""}
      </header>
      <section class="title"><h1>${escapeHtml(reportTitle)}</h1><p>${escapeHtml(reportDate)}</p></section>
      ${carryForward?.sourceDate ? `<section class="carry-forward"><h2>Report de caisse</h2><p>Soldes finaux de la clôture du ${escapeHtml(formatISODate(carryForward.sourceDate))}, repris à l’ouverture de cette journée.</p><table><thead><tr><th>Devise</th><th>Montant reporté</th></tr></thead><tbody>${carryForwardEntries.map(([currency, amount]) => `<tr><th>${escapeHtml(currency)}</th><td>${escapeHtml(formatMoney(amount, currency))}</td></tr>`).join("")}</tbody></table></section>` : ""}
      <table class="summary-table">
        <thead><tr><th>Devise</th><th>Entrées</th><th>Décaissements</th>${hasDeposits ? "<th>Versements</th>" : ""}<th>Solde</th></tr></thead>
        <tbody>${summary || `<tr><td colspan="4" class="empty">Aucune opération pour cette période.</td></tr>`}</tbody>
      </table>
      ${collectionRows ? `<h2 style="margin:16px 0 6px;font-size:12px">Encaissements</h2><table class="operations">${operationsHeader}<tbody>${collectionRows}</tbody></table>` : ""}
      ${disbursementRows ? `<h2 style="margin:16px 0 6px;font-size:12px">Décaissements</h2><table class="operations">${operationsHeader}<tbody>${disbursementRows}</tbody></table>` : ""}
      ${conversionRows ? `<h2 style="margin:16px 0 6px;font-size:12px">Conversions internes</h2><p class="muted">Flux internes entre devises, présentés séparément pour le suivi.</p><table class="operations">${operationsHeader}<tbody>${conversionRows}</tbody></table>` : ""}
      ${depositRows ? `<h2 style="margin:16px 0 6px;font-size:12px">Versements externes</h2><table class="operations">${operationsHeader}<tbody>${depositRows}</tbody></table>` : ""}
      <div class="closing">
        <section class="signatures"><div class="signature"><div class="seal">Signature et sceau</div><strong>Caissier·ère</strong></div><div class="signature"><div class="seal">Signature et sceau</div><strong>Directeur</strong></div></section>
        <footer class="footer"><span>${escapeHtml(companyName)}</span>${legal ? `<span class="small">${escapeHtml(legal)}</span>` : ""}${bank ? `<span class="small">${escapeHtml(bank)}</span>` : ""}</footer>
      </div>
    </main>
  </body>
</html>`;
}
