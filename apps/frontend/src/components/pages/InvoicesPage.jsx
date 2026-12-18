import { useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useWorkspace } from "../WorkspaceProvider";
import {
  DataLoadingState,
  OverlayActionButton,
  OverlayDialog,
  OverlayPreviewIcon,
  OverlaySaveIcon,
  Table,
  TableAction
} from "../ui";
import {
  createInvoiceLineDraft,
  buildInvoicesCsv,
  invoiceLinesTotal,
  invoicePaymentTotal,
  invoiceDisplayLabel,
  convertCurrencyAmount,
  invoicePaymentStatusLabel,
  invoiceSettlementStatus,
  paymentMethodLabel,
  downloadTextFile,
  localDateStamp,
  formatDate,
  invoiceGroupKey,
  invoiceGroupLabel,
  invoicePeriodBounds,
  money,
  suggestInvoiceNumber,
  toMoneyValue
} from "../../utils/formatters";
import { buildInvoicePrintHtml } from "../../utils/print/invoicePrintA4";
import { buildThermalInvoiceHtml } from "../../utils/print/invoicePrintThermal";
import { ClientSearchField } from "../ClientSearchField";

export function InvoicesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    token,
    data,
    forms,
    setForms,
    editor,
    beginCreateInvoiceWithPreset,
    beginEditInvoice,
    loadInvoiceDetails,
    beginManagePayments,
    beginEditPayment,
    saveInvoice,
    savePayment,
    removeInvoice,
    cancelInvoice,
    removePayment,
    loading,
    isHydrating,
    closeEditor,
    user,
    workspaceSettings,
    notifyError,
    refresh: refreshWorkspace
  } = useWorkspace();
  const canDeleteRecords = ["admin", "director"].includes(user?.role);
  const canManageInvoices = ["admin", "director", "cashier"].includes(user?.role);
  const directorUser = user?.role === "director" ? user : data.users.find((item) => item.role === "director") || null;

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") || "all");
  const [clientFilter, setClientFilter] = useState("all");
  const [currencyFilter, setCurrencyFilter] = useState("all");
  const [periodFilter, setPeriodFilter] = useState("all");
  const [grouping, setGrouping] = useState("none");
  const [invoiceConfirmation, setInvoiceConfirmation] = useState(null);

  const isEditing = editor.kind === "invoice" && Boolean(editor.id);
  const invoiceLines = forms.invoice.lines?.length ? forms.invoice.lines : [createInvoiceLineDraft()];
  const invoiceTotalHT = invoiceLinesTotal(invoiceLines);
  const taxRateVal = Number(forms.invoice.taxRate ?? 0);
  const isVatActive = taxRateVal > 0;
  const taxAmountVal = invoiceTotalHT * (taxRateVal / 100);
  const invoiceTotalTTC = invoiceTotalHT + taxAmountVal;
  const selectedCurrency = forms.invoice.currency || "USD";

  const selectedClient = data.clients.find((client) => client.id === forms.invoice.clientId) || (forms.invoice.clientMode === "manual" && forms.invoice.manualClientName.trim() ? {
    firstName: forms.invoice.manualClientName.trim().split(/\s+/)[0],
    lastName: forms.invoice.manualClientName.trim().split(/\s+/).slice(1).join(" "),
    company: forms.invoice.manualClientCompany || "",
    email: forms.invoice.manualClientEmail || ""
  } : null);
  const hasInvoiceClient = forms.invoice.clientMode === "manual" ? Boolean(forms.invoice.manualClientName.trim()) : Boolean(forms.invoice.clientId);
  const canAddInvoiceLine = (() => {
    const lastLine = invoiceLines[invoiceLines.length - 1] || createInvoiceLineDraft();
    const description = String(lastLine.description || "").trim();
    const quantity = String(lastLine.quantity ?? "").trim();
    const unitPrice = String(lastLine.unitPrice ?? "").trim();
    return !(description === "" && unitPrice === "" && (quantity === "" || Number(quantity) === 1));
  })();
  const paymentInvoice = editor.kind === "payment" ? data.invoices.find((invoice) => invoice.id === editor.invoiceId) || null : null;
  const paymentRows = paymentInvoice?.payments || [];
  const paymentRowsTotal = invoicePaymentTotal(paymentRows);
  const paymentBalance = Math.max(0, Number(paymentInvoice?.total || 0) - paymentRowsTotal);
  const editingPayment = paymentRows.find((payment) => payment.id === editor.id);
  const paymentMaximum = paymentBalance + Number(editingPayment?.amount || 0);

  function keepInvoiceActionMenuExclusive(event) {
    const openedMenu = event.currentTarget;
    if (!openedMenu.open) return;
    document.querySelectorAll(".invoice-actions-menu[open]").forEach((menu) => {
      if (menu !== openedMenu) menu.open = false;
    });
  }

  function requestInvoiceAction(invoice) {
    const protectedInvoice = invoiceSettlementStatus(invoice) === "paid" || ["sent", "overdue"].includes(invoice.status);
    if (invoice.status === "cancelled") return;
    setInvoiceConfirmation({ invoice, mode: protectedInvoice ? "cancel" : "delete" });
  }

  async function confirmInvoiceAction() {
    if (!invoiceConfirmation) return;
    const { invoice, mode } = invoiceConfirmation;
    setInvoiceConfirmation(null);
    if (mode === "cancel") await cancelInvoice(invoice.id);
    else await removeInvoice(invoice.id);
  }

  useEffect(() => {
    const requested = location.state?.invoiceAction;
    if (!requested?.id) return;
    const invoice = data.invoices.find((item) => item.id === requested.id);
    if (!invoice) return;
    if (requested.mode === "payments") beginManagePayments(invoice);
    else openInvoicePdf(invoice);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [data.invoices, location.key, location.pathname, location.search, location.state, navigate, beginManagePayments]);

  useEffect(() => {
    setStatusFilter(searchParams.get("status") || "all");
  }, [searchParams]);

  function invoiceListStatus(invoice) {
    const settlementStatus = invoiceSettlementStatus(invoice);
    if (settlementStatus === "paid") return "paid";
    return Number(invoice.amountPaid || 0) > 0 ? "partial" : "unpaid";
  }

  const filteredInvoices = data.invoices.filter((invoice) => {
    const listStatus = invoiceListStatus(invoice);
    const isOpen = listStatus !== "paid";
    if (statusFilter === "open" && !isOpen) return false;
    if (statusFilter !== "all" && statusFilter !== "open" && listStatus !== statusFilter) {
      return false;
    }
    if (clientFilter !== "all" && invoice.clientId !== clientFilter) {
      return false;
    }
    if (currencyFilter !== "all" && (invoice.currency || "USD") !== currencyFilter) return false;
    const period = invoicePeriodBounds(periodFilter);
    if (period) {
      const issueDate = String(invoice.issueDate || invoice.createdAt || "").slice(0, 10);
      if (issueDate < period.from || issueDate > period.to) return false;
    }
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      const numMatch = String(invoice.number || "").toLowerCase().includes(query);
      const notesMatch = String(invoice.notes || "").toLowerCase().includes(query);
      const clientName = [invoice.client?.firstName, invoice.client?.lastName].filter(Boolean).join(" ").toLowerCase();
      const clientCompany = String(invoice.client?.company || "").toLowerCase();
      const clientMatch = clientName.includes(query) || clientCompany.includes(query);
      return numMatch || notesMatch || clientMatch;
    }
    return true;
  });

  const groupedInvoices = Array.from(filteredInvoices.reduce((groups, invoice) => {
    const key = invoiceGroupKey(invoice, grouping);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(invoice);
    return groups;
  }, new Map()).entries());

  function invoiceTableRow(invoice) {
    return [
      <div className="table-primary-cell"><strong>{invoiceDisplayLabel(invoice)}</strong><small>{invoice.client?.clientType === "company" ? invoice.client.company : [invoice.client?.firstName, invoice.client?.lastName].filter(Boolean).join(" ") || invoice.client?.company || "Client"}</small>{(invoice.deliveryNotes || []).map((note) => <small key={note.id} className="document-link-label">BL lié : {note.number}</small>)}</div>,
      formatDate(invoice.issueDate),
      invoice.creator?.name || invoice.creator?.email || "—",
      <span className={`badge ${invoiceListStatus(invoice)}`}>{invoicePaymentStatusLabel(invoice)}</span>,
      invoice.payments?.length ? `${invoice.payments.length} paiement${invoice.payments.length > 1 ? "s" : ""}` : "Aucun paiement",
      <strong>{money(invoice.total, invoice.currency)}</strong>,
      money(invoice.amountPaid ?? 0, invoice.currency),
      money(invoice.balanceDue ?? invoice.total ?? 0, invoice.currency),
      <div className="table-row-actions invoice-table-actions"><TableAction icon="open" label="Ouvrir" onClick={() => openInvoicePdf(invoice)} />{canManageInvoices && <details className="invoice-actions-menu" onToggle={keepInvoiceActionMenuExclusive}><summary aria-label={`Autres actions pour ${invoiceDisplayLabel(invoice)}`} title="Autres actions">⋯</summary><div className="invoice-actions-popover">{invoice.status !== "cancelled" && invoiceSettlementStatus(invoice) !== "paid" && <button type="button" onClick={() => beginEditInvoice(invoice)}>Modifier</button>}<button type="button" onClick={() => beginManagePayments(invoice)}>Paiements</button><button type="button" onClick={() => printThermalTicket(invoice)}>Imprimer ticket</button>{canDeleteRecords && invoice.status !== "cancelled" && <button type="button" className="danger" onClick={() => requestInvoiceAction(invoice)}>{invoiceSettlementStatus(invoice) === "paid" || ["sent", "overdue"].includes(invoice.status) ? "Annuler la facture" : "Supprimer la facture"}</button>}</div></details>}</div>
    ];
  }

  function groupAmountLabel(invoices) {
    const amounts = invoices.reduce((result, invoice) => {
      const currency = invoice.currency || "USD";
      result[currency] = (result[currency] || 0) + Number(invoice.total || 0);
      return result;
    }, {});
    return ["USD", "CDF"].filter((currency) => amounts[currency] !== undefined)
      .map((currency) => money(amounts[currency], currency)).join(" · ");
  }

  function exportInvoicesCsv() {
    const filename = `factures-${localDateStamp()}.csv`;
    downloadTextFile(filename, buildInvoicesCsv(filteredInvoices), "text/csv;charset=utf-8");
  }

  function updateInvoiceLine(index, field, value) {
    setForms((current) => ({
      ...current,
      invoice: {
        ...current.invoice,
        lines: (current.invoice.lines?.length ? current.invoice.lines : [createInvoiceLineDraft()]).map((line, lineIndex) =>
          lineIndex === index ? { ...line, [field]: value } : line
        )
      }
    }));
  }

  function changeInvoiceCurrency(nextCurrency) {
    setForms((current) => {
      const previousCurrency = current.invoice.currency || "USD";
      const lines = (current.invoice.lines?.length ? current.invoice.lines : [createInvoiceLineDraft()]).map((line) => ({
        ...line,
        unitPrice: line.unitPrice === "" ? "" : String(Number(convertCurrencyAmount(line.unitPrice, previousCurrency, nextCurrency, workspaceSettings.exchangeRateCdfPerUsd)).toFixed(2))
      }));
      return { ...current, invoice: { ...current.invoice, currency: nextCurrency, lines } };
    });
  }

  function addInvoiceLine() {
    if (!canAddInvoiceLine) {
      return;
    }

    setForms((current) => ({
      ...current,
      invoice: {
        ...current.invoice,
        lines: [...(current.invoice.lines?.length ? current.invoice.lines : [createInvoiceLineDraft()]), createInvoiceLineDraft()]
      }
    }));
  }

  function removeInvoiceLine(index) {
    setForms((current) => {
      const lines = current.invoice.lines?.length ? current.invoice.lines : [createInvoiceLineDraft()];
      const nextLines = lines.filter((_, lineIndex) => lineIndex !== index);
      return {
        ...current,
        invoice: {
          ...current.invoice,
          lines: nextLines.length > 0 ? nextLines : [createInvoiceLineDraft()]
        }
      };
    });
  }

  async function openInvoicePdf(invoice = null) {
    if (invoice) invoice = await loadInvoiceDetails(invoice);
    if (!invoice && !forms.invoice.lines?.length) return;
    const sourceInvoice = invoice || {
      ...forms.invoice,
      lines: invoiceLines
    };
    const a4PrintHtml = buildInvoicePrintHtml({
      invoice: sourceInvoice,
      client: invoice ? invoice.client : selectedClient,
      creator: invoice?.creator || user,
      director: directorUser,
      settings: workspaceSettings
    });
    const previewWindow = window.open("", "_blank");
    if (!previewWindow) return;
    previewWindow.document.open();
    previewWindow.document.write(a4PrintHtml);
    previewWindow.document.close();
    previewWindow.focus();
  }

  async function printThermalTicket(invoice) {
    const printWindow = window.open("", "_blank", "width=420,height=800");
    if (!printWindow) {
      notifyError("Impression impossible", "Autorisez les fenêtres contextuelles pour imprimer le ticket.");
      return;
    }

    const detailedInvoice = await loadInvoiceDetails(invoice);
    if (!detailedInvoice) {
      printWindow.close();
      return;
    }

    printWindow.document.open();
    printWindow.document.write(buildThermalInvoiceHtml({
      invoice: detailedInvoice,
      client: detailedInvoice.client,
      settings: workspaceSettings
    }));
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => {
      if (!printWindow.closed) printWindow.print();
    }, 350);
  }

  function printReceipt(payment) {
    if (!payment.receipt || !paymentInvoice) return;
    const receipt = payment.receipt;
    const clientLabel = paymentInvoice.client?.company || [paymentInvoice.client?.firstName, paymentInvoice.client?.lastName].filter(Boolean).join(" ") || "Client";
    const html = `<html><head><title>${receipt.number}</title><style>body{font:14px Arial;max-width:560px;margin:40px auto;color:#17202a}h1{margin-bottom:4px;border-bottom:2px solid #17202a;padding-bottom:12px}p{line-height:1.7}.amount{font-size:24px;font-weight:bold;margin:28px 0}</style></head><body><h1>REÇU DE PAIEMENT</h1><p><strong>${receipt.number}</strong><br>Client : ${clientLabel}<br>Facture : ${paymentInvoice.number}<br>Date : ${formatDate(receipt.receivedAt)}<br>Moyen : ${paymentMethodLabel(receipt.method)}</p><p class="amount">Montant reçu : ${money(receipt.amount, paymentInvoice.currency)}</p><p>Solde restant : ${money(receipt.balanceDue, paymentInvoice.currency)}</p></body></html>`;
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  }

  return (
    <div className="page-shell invoices-page">
      <header className="hero list-page-header">
        <div>
          <span className="eyebrow">Facturation</span>
          <h1>Factures</h1>
        </div>
        <div className="hero-actions">
          <TableAction icon="refresh" label={loading ? "Actualisation…" : "Actualiser"} onClick={() => refreshWorkspace()} disabled={loading} />
          <TableAction icon="invoice" label="Nouvelle facture" className="primary-action" onClick={() => beginCreateInvoiceWithPreset()} />
          <TableAction icon="export" label="Exporter en CSV" onClick={exportInvoicesCsv} />
        </div>
      </header>

      <div className="page-scroll">
        <section className="list-view-content">
            <div className="filters-panel list-filters">
              <div className="filters-grid">
                <label className="filter-field search">
                Rechercher
                <input
                  className="filter-input"
                  type="text"
                  placeholder="N° facture, client, notes..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                </label>
                <label className="filter-field">
                Statut
                <select
                  className="filter-select"
                  value={statusFilter}
                  onChange={(e) => {
                    const next = new URLSearchParams(searchParams);
                    if (e.target.value === "all") next.delete("status");
                    else next.set("status", e.target.value);
                    setSearchParams(next, { replace: true });
                    setStatusFilter(e.target.value);
                  }}
                >
                  <option value="all">Tous les statuts</option>
                  <option value="unpaid">Impayées</option>
                  <option value="partial">Avec acompte</option>
                  <option value="paid">Payées</option>
                </select>
                </label>
                <label className="filter-field">
                Client
                <select
                  className="filter-select"
                  value={clientFilter}
                  onChange={(e) => setClientFilter(e.target.value)}
                >
                  <option value="all">Tous les clients</option>
                  {data.clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.clientType === "company" ? c.company : `${c.firstName} ${c.lastName}`.trim() || c.company}
                    </option>
                  ))}
                </select>
                </label>
                <label className="filter-field">
                Devise
                <select className="filter-select" value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)}>
                  <option value="all">Toutes les devises</option>
                  <option value="USD">USD</option>
                  <option value="CDF">CDF</option>
                </select>
                </label>
                <label className="filter-field">
                Période
                <select className="filter-select" value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value)}>
                  <option value="all">Toutes les dates</option>
                  <option value="2days">2 derniers jours</option>
                  <option value="week">Cette semaine</option>
                  <option value="month">Ce mois</option>
                </select>
                </label>
                <label className="filter-field">
                Regrouper par
                <select className="filter-select" value={grouping} onChange={(e) => setGrouping(e.target.value)}>
                  <option value="none">Aucun regroupement</option>
                  <option value="day">Jour</option>
                  <option value="week">Semaine</option>
                  <option value="month">Mois</option>
                </select>
                </label>
              </div>
            </div>

            {isHydrating ? <DataLoadingState label="Chargement des factures…" className="page-loading-state" /> : filteredInvoices.length > 0 ? groupedInvoices.map(([key, invoices]) => <section className={`panel entity-list-panel${grouping !== "none" ? " grouped-invoice-panel" : ""}`} key={key}>{grouping !== "none" && <div className="invoice-group-header"><div><h2>{invoiceGroupLabel(key, grouping)}</h2><span>{invoices.length} facture{invoices.length > 1 ? "s" : ""}</span></div><strong>{groupAmountLabel(invoices)}</strong></div>}<Table className="entity-list-table invoices-table" columns={["Facture / Client", "Date", "Créateur·trice", "Statut", "Paiement", "Total", "Encaissé", "Reste dû", "Actions"]} rows={invoices.map(invoiceTableRow)} /></section>) : <div className="empty-card-state">Aucune facture ne correspond à vos critères.</div>}
        </section>
      </div>

        <OverlayDialog
        open={editor.kind === "invoice"}
        title={isEditing ? "Modifier facture" : "Créer facture"}
        onClose={() => {
          closeEditor();
          if (location.state?.invoiceAction) {
            navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
          }
        }}
        topbarActions={
          <>
            <OverlayActionButton
              icon={<OverlayPreviewIcon />}
              className="overlay-preview-button"
              type="button"
              onClick={openInvoicePdf}
              disabled={!hasInvoiceClient}
            >
              Aperçu PDF
            </OverlayActionButton>
            <OverlayActionButton
              icon={loading ? <span className="loading-spinner" /> : <OverlaySaveIcon />}
              className="primary-button overlay-save-button"
              type="submit"
              form="invoice-form"
              disabled={loading || !hasInvoiceClient}
              aria-busy={loading}
            >
              {loading ? (isEditing ? "Enregistrement…" : "Création…") : isEditing ? "Enregistrer" : "Créer facture"}
            </OverlayActionButton>
          </>
        }
        className="invoice-editor-modal"
      >
        <form className="stack-form invoice-form-grid" id="invoice-form" onSubmit={(event) => { event.preventDefault(); saveInvoice(); }}>

          <label className="invoice-form-field">
            Numéro
            <input
              value={forms.invoice.number}
              readOnly={!isEditing}
              onChange={(event) => setForms((current) => ({
                ...current,
                invoice: { ...current.invoice, number: event.target.value }
              }))}
            />
          </label>
          <ClientSearchField
            token={token}
            value={forms.invoice.clientId}
            clients={data.clients}
            status="active"
            clientType="all"
            label="Client"
            allowManual
            manualValue={forms.invoice.manualClientName}
            onManualChange={(manualClientName) => setForms((current) => ({
              ...current,
              invoice: { ...current.invoice, clientId: "", clientMode: "manual", manualClientName }
            }))}
            onChange={(clientId) => setForms((current) => ({
              ...current,
              invoice: {
                ...current.invoice,
                clientId,
                clientMode: clientId ? "crm" : "manual",
                ...(clientId ? { manualClientName: "", manualClientCompany: "", manualClientEmail: "" } : {})
              }
            }))}
          />
          {!forms.invoice.clientId && <>
            <label className="invoice-form-field">Société (facultatif)
              <input autoComplete="organization" value={forms.invoice.manualClientCompany} onChange={(event) => setForms((current) => ({ ...current, invoice: { ...current.invoice, manualClientCompany: event.target.value } }))} />
            </label>
            <label className="invoice-form-field">E-mail (facultatif)
              <input type="email" autoComplete="email" value={forms.invoice.manualClientEmail} onChange={(event) => setForms((current) => ({ ...current, invoice: { ...current.invoice, manualClientEmail: event.target.value } }))} />
            </label>
          </>}
          <label className="invoice-form-field">
            Devise
            <select
              value={forms.invoice.currency}
              onChange={(event) => changeInvoiceCurrency(event.target.value)}
            >
              <option value="USD">USD</option>
              <option value="CDF">CDF</option>
            </select>
          </label>
          <label className="invoice-form-field">
            Taux de TVA (%)
            <input
              type="number"
              min="0"
              step="0.1"
              value={forms.invoice.taxRate}
              onChange={(event) => setForms((current) => ({
                ...current,
                invoice: { ...current.invoice, taxRate: event.target.value }
              }))}
            />
          </label>
          <label className="invoice-form-field">
            Date d’édition
            <input
              type="date"
              value={forms.invoice.issueDate}
              onChange={(event) => setForms((current) => ({
                ...current,
                invoice: { ...current.invoice, issueDate: event.target.value }
              }))}
            />
          </label>
          <div className="invoice-lines-editor invoice-form-span-2">
            <div className="invoice-lines-head">
              <div>
                <strong>Lignes de facture</strong>
              </div>
              <TableAction icon="add" label="Ajouter une ligne" onClick={addInvoiceLine} disabled={!canAddInvoiceLine} />
            </div>

            <div className="invoice-lines-table">
              <div className="invoice-lines-row invoice-lines-row-head">
                <span>N°</span>
                <span>Désignation</span>
                <span>Qte</span>
                <span>PU ({selectedCurrency})</span>
                <span>PT ({selectedCurrency})</span>
                <span>Action</span>
              </div>
              {invoiceLines.map((line, index) => {
                const lineTotal = toMoneyValue(line.quantity) * toMoneyValue(line.unitPrice);

                return (
                  <div className="invoice-lines-row" key={index}>
                    <span className="invoice-line-index">{index + 1}</span>
                    <label className="invoice-line-field">
                      <span className="sr-only">Désignation ligne {index + 1}</span>
                      <input
                        value={line.description}
                        onChange={(event) => updateInvoiceLine(index, "description", event.target.value)}
                        placeholder="Ex. Impression de flyers"
                      />
                    </label>
                    <label className="invoice-line-field compact">
                      <span className="sr-only">Quantité ligne {index + 1}</span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={line.quantity}
                        onChange={(event) => updateInvoiceLine(index, "quantity", event.target.value)}
                      />
                    </label>
                    <label className="invoice-line-field compact">
                      <span className="sr-only">Prix unitaire ligne {index + 1}</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unitPrice}
                        onChange={(event) => updateInvoiceLine(index, "unitPrice", event.target.value)}
                        placeholder={`0.00 ${selectedCurrency}`}
                      />
                    </label>
                    <strong className="invoice-line-total">{money(lineTotal, selectedCurrency)}</strong>
                    <TableAction icon="delete" danger className="invoice-line-remove" label="Supprimer" onClick={() => removeInvoiceLine(index)} />
                  </div>
                );
              })}
            </div>

            <div className="invoice-lines-summary">
              <span>{isVatActive ? "Total HT" : "Montant net"}</span>
              <strong>{money(invoiceTotalHT, selectedCurrency)}</strong>
              {isVatActive && <><span>TVA ({taxRateVal}%)</span><strong>{money(taxAmountVal, selectedCurrency)}</strong></>}
              <span className="invoice-total-label">{isVatActive ? "Total TTC" : "Total net à payer"}</span>
              <strong className="invoice-total-value">{money(invoiceTotalTTC, selectedCurrency)}</strong>
            </div>
          </div>
          {!isEditing && <>
            <label className="invoice-form-field">
              Montant payé à la création
              <input
                type="number"
                min="0"
                max={Math.max(0, invoiceTotalTTC)}
                step="0.01"
                value={forms.invoice.paymentAmount}
                onChange={(event) => setForms((current) => ({ ...current, invoice: { ...current.invoice, paymentAmount: event.target.value } }))}
              />
              <small className="field-hint">0 = impayée · inférieur au total = acompte · égal au total = soldée</small>
            </label>
            <label className="invoice-form-field">
              Mode de paiement
              <select value={forms.invoice.paymentMethod} onChange={(event) => setForms((current) => ({ ...current, invoice: { ...current.invoice, paymentMethod: event.target.value } }))}>
                <option value="cash">Espèces</option>
                <option value="card">Carte</option>
                <option value="bank_transfer">Virement</option>
                <option value="mobile_money">Mobile money</option>
                <option value="check">Chèque</option>
                <option value="other">Autre</option>
              </select>
            </label>
            <label className="invoice-form-field">
              Date du paiement
              <input type="date" value={forms.invoice.paymentDate} onChange={(event) => setForms((current) => ({ ...current, invoice: { ...current.invoice, paymentDate: event.target.value } }))} />
            </label>
            <label className="invoice-form-field">
              Référence du paiement
              <input value={forms.invoice.paymentReference} onChange={(event) => setForms((current) => ({ ...current, invoice: { ...current.invoice, paymentReference: event.target.value } }))} />
            </label>
          </>}
          <label className="invoice-form-field invoice-form-span-2">
            Notes
            <textarea
              rows="3"
              value={forms.invoice.notes}
              onChange={(event) => setForms((current) => ({
                ...current,
                invoice: { ...current.invoice, notes: event.target.value }
              }))}
            />
          </label>
        </form>
      </OverlayDialog>

      <OverlayDialog
        open={editor.kind === "payment"}
        title={`Paiements${paymentInvoice ? ` · ${invoiceDisplayLabel(paymentInvoice)}` : ""}`}
        onClose={closeEditor}
        className="payment-editor-modal"
        topbarActions={
          <button className="primary-button overlay-head-button" type="submit" form="payment-form" disabled={loading || !paymentInvoice}>
            {editor.id ? "Enregistrer" : "Ajouter le paiement"}
          </button>
        }
      >
        {paymentInvoice ? (
          <form className="stack-form invoice-form-grid" id="payment-form" onSubmit={(event) => { event.preventDefault(); savePayment(); }}>
            <label className="invoice-form-field">
              Montant
              <input
                type="number"
                min="0"
                max={paymentMaximum}
                step="0.01"
                value={forms.payment.amount}
                onChange={(event) => setForms((current) => ({
                  ...current,
                  payment: { ...current.payment, amount: event.target.value }
                }))}
              />
            </label>

            <label className="invoice-form-field">
              Méthode
              <select
                value={forms.payment.method}
                onChange={(event) => setForms((current) => ({
                  ...current,
                  payment: { ...current.payment, method: event.target.value }
                }))}
              >
                <option value="cash">Espèces</option>
                <option value="card">Carte</option>
                <option value="bank_transfer">Virement</option>
                <option value="mobile_money">Mobile money</option>
                <option value="check">Chèque</option>
                <option value="other">Autre</option>
              </select>
            </label>

            <label className="invoice-form-field">
              Date de paiement
              <input
                type="date"
                value={forms.payment.paidAt}
                onChange={(event) => setForms((current) => ({
                  ...current,
                  payment: { ...current.payment, paidAt: event.target.value }
                }))}
              />
            </label>

            <label className="invoice-form-field">
              Référence
              <input
                value={forms.payment.reference}
                onChange={(event) => setForms((current) => ({
                  ...current,
                  payment: { ...current.payment, reference: event.target.value }
                }))}
              />
            </label>

            <div className="invoice-form-span-2">
              <small className="field-hint">Reste dû : {money(paymentMaximum, paymentInvoice.currency)}</small>
            </div>

            <label className="invoice-form-field invoice-form-span-2">
              Notes
              <textarea
                rows="3"
                value={forms.payment.notes}
                onChange={(event) => setForms((current) => ({
                  ...current,
                  payment: { ...current.payment, notes: event.target.value }
                }))}
              />
            </label>

            <div className="invoice-form-span-2">
              <div className="quick-list">
                {paymentRows.length ? (
                  paymentRows.map((payment) => (
                    <article key={payment.id}>
                      <div>
                        <strong>{money(payment.amount, paymentInvoice.currency)}</strong>
                        <span>{paymentMethodLabel(payment.method)} · {formatDate(payment.paidAt)}</span>
                      </div>
                      <div className="entity-actions">
                        <TableAction icon="edit" label="Modifier" onClick={() => beginEditPayment(payment, paymentInvoice)} />
                        {payment.receipt && <TableAction icon="receipt" label="Reçu" onClick={() => printReceipt(payment)} />}
                        {canDeleteRecords && <TableAction icon="delete" label="Supprimer" danger onClick={() => removePayment(payment.id)} />}
                      </div>
                    </article>
                  ))
                ) : (
                  <article>
                    <div>
                      <strong>Aucun paiement</strong>
                    </div>
                  </article>
                )}
              </div>
            </div>
          </form>
        ) : (
          <div className="overlay-hint">
            <strong>Facture introuvable</strong>
            <span>La facture sélectionnée n’est plus disponible.</span>
          </div>
        )}
      </OverlayDialog>
      <OverlayDialog
        open={Boolean(invoiceConfirmation)}
        title={invoiceConfirmation?.mode === "cancel" ? `Annuler la facture ${invoiceConfirmation.invoice.number}` : `Supprimer la facture ${invoiceConfirmation?.invoice?.number || ""}`}
        onClose={() => setInvoiceConfirmation(null)}
      >
        {invoiceConfirmation && (() => {
          const invoice = invoiceConfirmation.invoice;
          const client = invoice.client?.clientType === "company"
            ? invoice.client.company
            : [invoice.client?.firstName, invoice.client?.lastName].filter(Boolean).join(" ") || invoice.client?.company || "Client";
          const isCancellation = invoiceConfirmation.mode === "cancel";
          return <div className="invoice-confirmation">
            <p>{isCancellation ? "Une facture payée ne peut pas être supprimée. Son annulation conserve une trace dans le journal et les rapports." : "Cette action est définitive. La facture disparaîtra de la liste et de vos rapports."}</p>
            <dl className="invoice-confirmation-summary"><div><dt>Client</dt><dd>{client}</dd></div><div><dt>Montant</dt><dd>{money(invoice.total, invoice.currency)}</dd></div><div><dt>Statut</dt><dd>{invoicePaymentStatusLabel(invoice)}</dd></div></dl>
            {isCancellation && <div className="invoice-confirmation-warning">⚠ Le paiement de {money(invoice.amountPaid ?? invoice.total, invoice.currency)} devra être remboursé ou ajusté.</div>}
            <div className="invoice-confirmation-actions"><button type="button" className="secondary-button" onClick={() => setInvoiceConfirmation(null)}>Garder</button><button type="button" className={isCancellation ? "primary-button" : "danger-button"} onClick={confirmInvoiceAction} disabled={loading}>{isCancellation ? "Annuler la facture" : "Supprimer la facture"}</button></div>
          </div>;
        })()}
      </OverlayDialog>
    </div>
  );
}
