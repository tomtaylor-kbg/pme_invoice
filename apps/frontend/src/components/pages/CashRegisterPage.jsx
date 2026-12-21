import { useEffect, useState } from "react";
import { addCashMovement, closeCashSession, createCashCurrencyConversion, createCashDisbursement, deleteCashMovement, getActiveCashSession, getCashCarryForward, getDailyCashReport, getNeedRequests, openCashSession, resetCashRegister, validateNeedRequest } from "../../api";
import { useWorkspace } from "../WorkspaceProvider";
import { CashSubtabs, DataLoadingState, OverlayActionButton, OverlayDialog, OverlaySaveIcon, TableAction } from "../ui";
import { money } from "../../utils/formatters";
import { buildCashDailyReportPrintHtml } from "../../utils/print/cashDailyReportPrint";

const currencies = [["USD", "Dollar américain"], ["CDF", "Franc congolais"]];

export function CashRegisterPage() {
  const { token, data, dataRefreshVersion, user, workspaceSettings, notifySuccess, notifyError } = useWorkspace();
  const defaultCurrency = workspaceSettings.defaultCurrency || "USD";
  const [session, setSession] = useState(undefined);
  const [report, setReport] = useState(null);
  const [carryForward, setCarryForward] = useState(null);
  const [openingOpen, setOpeningOpen] = useState(false);
  const [closingOpen, setClosingOpen] = useState(false);
  const [movementOpen, setMovementOpen] = useState(false);
  const [conversionOpen, setConversionOpen] = useState(false);
  const [conversion, setConversion] = useState({ sourceCurrency: "USD", sourceAmount: "", targetCurrency: "CDF", targetAmount: "", description: "Conversion interne" });
  const [opening, setOpening] = useState("");
  const [openingBalances, setOpeningBalances] = useState({});
  const [currency, setCurrency] = useState(currencies.some(([value]) => value === defaultCurrency) ? defaultCurrency : "USD");
  const [closingBalances, setClosingBalances] = useState({});
  const [movement, setMovement] = useState({ type: "in", currency: defaultCurrency, amount: "", description: "", needRequestId: "" });
  const [needRequests, setNeedRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirmation, setResetConfirmation] = useState("");
  const [resetting, setResetting] = useState(false);
  const [movementFilter, setMovementFilter] = useState("all");
  const configuredRate = Number(workspaceSettings.exchangeRateCdfPerUsd) || 2300;

  useEffect(() => {
    const sourceAmount = Number(conversion.sourceAmount);
    if (!Number.isFinite(sourceAmount) || sourceAmount <= 0) return;
    const targetAmount = conversion.sourceCurrency === "USD" ? sourceAmount * configuredRate : sourceAmount / configuredRate;
    setConversion((current) => ({ ...current, targetAmount: targetAmount.toFixed(2) }));
  }, [conversion.sourceAmount, conversion.sourceCurrency, configuredRate]);

  async function refresh() {
    setLoading(true);
    setLoadError("");
    try {
      const [activeSession, dailyReport, previousClosing] = await Promise.all([getActiveCashSession(token), getDailyCashReport(token), getCashCarryForward(token)]);
      setSession(activeSession);
      setReport(dailyReport);
      setCarryForward(previousClosing);
      if (!activeSession && previousClosing?.balances) {
        setOpeningBalances(Object.fromEntries(Object.entries(previousClosing.balances).map(([key, amount]) => [key, String(amount)])));
      }
      if (activeSession) {
        setCurrency(activeSession.currency);
        setClosingBalances(Object.fromEntries(Object.entries(activeSession.expectedBalances || { [activeSession.currency]: activeSession.expectedBalance }).map(([key, amount]) => [key, String(amount)])));
        setMovement((current) => ({ ...current, currency: current.currency || activeSession.currency }));
      }
    } catch (error) {
      setLoadError(error.message || "La caisse est momentanément indisponible.");
      notifyError("Caisse indisponible", error.message || "La caisse est momentanément indisponible.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { refresh(); }, [token, dataRefreshVersion]);
  useEffect(() => {
    if (!movementOpen || !["admin", "director", "cashier"].includes(user?.role)) return;
    getNeedRequests(token).then((result) => setNeedRequests(result.items || result || [])).catch(() => setNeedRequests([]));
  }, [movementOpen, token, user?.role, dataRefreshVersion]);

  async function openRegister(event) {
    event.preventDefault();
    try {
      await openCashSession(token, { openingBalance: openingBalances[currency] || opening || 0, openingBalances, currency });
      setOpeningOpen(false);
      setOpening("");
      setOpeningBalances({});
      await refresh();
      notifySuccess("Caisse ouverte", `Session active en ${currency}.`);
    } catch (error) {
      notifyError("Ouverture impossible", error.message || "La session de caisse n’a pas pu être ouverte.");
    }
  }

  async function closeRegister(event) {
    event.preventDefault();
    try {
      const primaryClosing = closingBalances[session.currency] ?? session.expectedBalances?.[session.currency] ?? session.expectedBalance ?? 0;
      await closeCashSession(token, session.id, { closingBalance: primaryClosing, closingBalances });
      setClosingBalances({});
      setClosingOpen(false);
      await refresh();
      notifySuccess("Caisse clôturée", "Le rapprochement a été enregistré.");
    } catch (error) {
      notifyError("Clôture impossible", error.message || "La session de caisse n’a pas pu être clôturée.");
    }
  }

  async function saveMovement(event) {
    event.preventDefault();
    if (movement.type === "out") {
      try {
        await createCashDisbursement(token, { amount: movement.amount, currency: movement.currency, category: "autre", beneficiary: "Décaissement manuel", reason: movement.description, paidAt: new Date().toISOString().slice(0, 10), notes: "Créé depuis le journal de caisse" });
        setMovement({ type: "in", currency: session.currency, amount: "", description: "", needRequestId: "" });
        setMovementOpen(false);
        await refresh();
        notifySuccess("Décaissement effectué", "Le bon de sortie a été enregistré dans la caisse.");
      } catch (error) {
        notifyError("Décaissement impossible", error.message || "La sortie de caisse n’a pas pu être enregistrée.");
      }
      return;
    }
    if (movement.type === "need") {
      if (!movement.needRequestId) {
        notifyError("État de besoins requis", "Sélectionnez un état de besoins à décaisser.");
        return;
      }
      try {
        const result = await validateNeedRequest(token, movement.needRequestId);
        setMovement({ type: "in", currency: session.currency, amount: "", description: "", needRequestId: "" });
        setMovementOpen(false);
        await refresh();
        notifySuccess("Décaissement effectué", result.cashDisbursement?.number ? `Bon ${result.cashDisbursement.number}` : "L’état de besoins a été validé.");
      } catch (error) {
        notifyError("Décaissement impossible", error.message || "L’état de besoins n’a pas pu être validé.");
      }
      return;
    }
    try {
      await addCashMovement(token, { ...movement, sessionId: session.id });
      setMovement({ type: "in", currency: session.currency, amount: "", description: "", needRequestId: "" });
      setMovementOpen(false);
      await refresh();
      notifySuccess("Mouvement enregistré", `${money(Number(movement.amount), movement.currency)} · ${movement.type === "in" ? "Encaissement" : "Sortie"}`);
    } catch (error) {
      notifyError("Mouvement non enregistré", error.message || "Le mouvement n’a pas pu être enregistré.");
    }
  }

  async function saveConversion(event) {
    event.preventDefault();
    try {
      await createCashCurrencyConversion(token, { ...conversion, sessionId: session.id });
      setConversionOpen(false);
      setConversion({ sourceCurrency: "USD", sourceAmount: "", targetCurrency: "CDF", targetAmount: "", description: "Conversion interne" });
      await refresh();
      notifySuccess("Conversion enregistrée", `${money(Number(conversion.sourceAmount), conversion.sourceCurrency)} → ${money(Number(conversion.targetAmount), conversion.targetCurrency)}`);
    } catch (error) {
      notifyError("Conversion impossible", error.message || "La conversion n’a pas pu être enregistrée.");
    }
  }

  async function removeMovement(item) {
    if (!window.confirm(`Supprimer le mouvement « ${readableMovementDescription(item)} » ?`)) return;
    try {
      await deleteCashMovement(token, item.id);
      await refresh();
      notifySuccess("Mouvement supprimé", "Le solde théorique a été recalculé.");
    } catch (error) {
      notifyError("Suppression impossible", error.message || "Le mouvement n’a pas pu être supprimé.");
    }
  }

  async function resetRegister(event) {
    event.preventDefault();
    if (resetting || resetConfirmation !== "SUPPRIMER CAISSE") return;
    setResetting(true);
    try {
      const result = await resetCashRegister(token, resetConfirmation);
      setResetOpen(false);
      setResetConfirmation("");
      await refresh();
      notifySuccess("Caisse réinitialisée", `${Object.values(result.deleted || {}).reduce((sum, count) => sum + Number(count || 0), 0)} élément(s) supprimé(s). Les clients, factures et paiements ont été conservés.`);
    } catch (error) {
      notifyError("Réinitialisation impossible", error.message || "Les données de caisse n’ont pas pu être supprimées.");
    } finally {
      setResetting(false);
    }
  }

  function printDailyReport() {
    const printWindow = window.open("", "_blank");
    if (!printWindow) return;
    printWindow.document.open();
    printWindow.document.write(buildCashDailyReportPrintHtml({ report, settings: workspaceSettings }));
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => { if (!printWindow.closed) printWindow.print(); }, 250);
  }

  function readableMovementDescription(item) {
    const description = String(item.description || "—");
    const match = description.match(/^(.*?facture\s+)([^\s]+)$/i);
    if (!match) return description;
    const invoice = (data.invoices || []).find((candidate) => candidate.id === match[2]);
    return invoice?.number ? `${match[1]}${invoice.number}` : description;
  }

  const balanceEntries = Object.entries(session?.expectedBalances || (session ? { [session.currency]: session.expectedBalance } : {}));
  const openingBalanceEntries = Object.entries(session?.openingBalances || (session ? { [session.currency]: session.openingBalance } : {}));
  const displayedMovements = (session?.movements || []).filter((item) => movementFilter === "all" || item.currency === movementFilter);
  const sessionDate = report?.date || session?.businessDate || new Date().toISOString().slice(0, 10);
  const formattedSessionDate = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${sessionDate}T00:00:00`));

  if (loading) return <div className="page-shell"><DataLoadingState label="Chargement de la caisse…" /></div>;

  return (
    <div className="page-shell cash-register-page">
      <CashSubtabs />
      {loadError && <section className="panel empty-card-state text-danger" role="alert"><h2>Caisse indisponible</h2><p>{loadError}</p><button className="secondary-button" type="button" onClick={refresh}>Réessayer</button></section>}
      {["admin", "director"].includes(user?.role) && <div className="cash-reset-toolbar"><button className="text-button danger" type="button" onClick={() => setResetOpen(true)}>Réinitialiser les données de caisse</button></div>}
      {!session ? <section className="panel cash-register-empty"><div className="cash-register-empty-icon" aria-hidden="true">₿</div><h2>Ouvrir une session de caisse</h2><p>Définissez le fonds de départ et la devise de cette vacation pour commencer les opérations.</p><button className="primary-button" type="button" onClick={() => setOpeningOpen(true)}>Configurer le fonds de départ</button></section> : <>
          <section className="panel cash-register-card">
          <header className="cash-register-card-header"><div><h1>Caisse du {formattedSessionDate}</h1><p>Session ouverte, soldes théoriques par devise</p></div><div className="cash-register-card-actions"><TableAction icon="refresh" label={loading ? "Actualisation…" : "Actualiser"} onClick={refresh} disabled={loading} /><TableAction icon="print" label="Imprimer le rapport" onClick={printDailyReport} /><TableAction icon="close" label="Clôturer la caisse" onClick={() => setClosingOpen(true)} /><TableAction icon="convert" label="Conversion interne" onClick={() => setConversionOpen(true)} /><TableAction icon="add" label="Nouveau mouvement" className="primary-action" onClick={() => setMovementOpen(true)} /></div></header>
          <div className="cash-register-balances">{balanceEntries.map(([balanceCurrency, amount]) => { const openingAmount = openingBalanceEntries.find(([currencyKey]) => currencyKey === balanceCurrency)?.[1] || 0; return <div className="cash-register-balance" key={balanceCurrency}><span>Report / fonds de départ {balanceCurrency}</span><strong className="cash-register-opening-balance">{money(openingAmount, balanceCurrency)}</strong><span>Solde actuel {balanceCurrency}</span><strong>{money(amount, balanceCurrency)}</strong></div>; })}</div>
          <section className="cash-register-movements"><div className="cash-register-movements-header"><h2>Mouvements récents</h2><div className="cash-movement-filter" role="group" aria-label="Filtrer les mouvements par devise">{[["all", "Tous"], ...balanceEntries.map(([value]) => [value, value])].map(([value, label]) => <button key={value} type="button" className={movementFilter === value ? "active" : ""} onClick={() => setMovementFilter(value)}>{label}</button>)}</div></div>{displayedMovements.length ? <div className="cash-movement-list">{displayedMovements.map((item) => <div key={item.id}><span className={item.type === "in" ? "text-success" : "text-danger"}>{item.type === "in" ? "+" : "−"}{money(item.amount, item.currency)}</span><span className="cash-movement-description">{readableMovementDescription(item)}</span><span className="cash-movement-currency">{item.currency}</span>{["admin", "director"].includes(user?.role) && !item.payment && !item.cashDisbursement && !item.cashDeposit && !item.invoiceId && <TableAction icon="delete" iconOnly danger label="Supprimer ce mouvement" onClick={() => removeMovement(item)} />}</div>)}</div> : <p className="text-muted">Aucun mouvement pour cette devise.</p>}</section>
        </section>
      </>}

      <OverlayDialog open={openingOpen} title="Ouvrir une session de caisse" onClose={() => setOpeningOpen(false)} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="cash-opening-form">Ouvrir la caisse</OverlayActionButton>}><form id="cash-opening-form" className="stack-form cash-opening-form" onSubmit={openRegister}><div className="cash-opening-intro">{carryForward?.sourceDate ? `Report de la clôture du ${carryForward.sourceDate} repris automatiquement par devise. Vérifiez ou ajustez les fonds de départ.` : "Aucun report précédent trouvé. Saisissez les fonds de départ par devise."}</div><label>Devise principale<select value={currency} onChange={(event) => setCurrency(event.target.value)}>{currencies.map(([value, label]) => <option key={value} value={value}>{value} — {label}</option>)}</select></label>{currencies.map(([value]) => <label key={value}>Report / fonds de départ ({value})<input autoFocus={value === currency} type="number" min="0" step="0.01" value={openingBalances[value] ?? (value === currency ? opening : "0")} onChange={(event) => setOpeningBalances((current) => ({ ...current, [value]: event.target.value }))} placeholder="0,00" /></label>)}</form></OverlayDialog>
      <OverlayDialog open={movementOpen && Boolean(session)} title="Nouveau mouvement de caisse" onClose={() => setMovementOpen(false)} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="cash-movement-form">{movement.type === "out" ? "Créer un bon de sortie" : movement.type === "need" ? "Valider et décaisser" : "Enregistrer le mouvement"}</OverlayActionButton>}>{session && <form id="cash-movement-form" className="stack-form cash-opening-form" onSubmit={saveMovement}><div className="cash-opening-intro">Enregistrez un encaissement, un décaissement manuel ou un état de besoins dans la session active.</div><label>Type<select value={movement.type} onChange={(event) => setMovement({ ...movement, type: event.target.value, needRequestId: "" })}><option value="in">Encaissement</option><option value="out">Décaissement manuel</option>{user?.role === "director" && <option value="need">État de besoins</option>}</select></label>{movement.type === "out" && <p className="field-hint">Un bon de sortie sera créé et lié à la session de caisse.</p>}{movement.type === "need" ? <label>État de besoins<select required value={movement.needRequestId} onChange={(event) => setMovement({ ...movement, needRequestId: event.target.value })}><option value="">Sélectionner un état</option>{needRequests.filter((record) => ["draft", "submitted"].includes(record.status)).map((record) => <option key={record.id} value={record.id}>{record.number} · {record.purpose} · {money(record.total, record.currency)}</option>)}</select></label> : <><label>Devise<select value={movement.currency} onChange={(event) => setMovement({ ...movement, currency: event.target.value })}>{currencies.map(([value, label]) => <option key={value} value={value}>{value} — {label}</option>)}</select></label><label>Montant ({movement.currency})<input autoFocus type="number" min="0.01" step="0.01" required value={movement.amount} onChange={(event) => setMovement({ ...movement, amount: event.target.value })} /></label><label>Description<input required value={movement.description} onChange={(event) => setMovement({ ...movement, description: event.target.value })} placeholder="Ex. Paiement facture FAC-2026-0001" /></label></>}</form>}</OverlayDialog>
    <OverlayDialog open={conversionOpen && Boolean(session)} title="Conversion interne de caisse" onClose={() => setConversionOpen(false)} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="cash-conversion-form">Convertir</OverlayActionButton>}>{session && <form id="cash-conversion-form" className="stack-form cash-opening-form" onSubmit={saveConversion}><div className="cash-opening-intro">Le taux configuré est appliqué automatiquement : 1 USD = {workspaceSettings.exchangeRateCdfPerUsd} CDF.</div><label>Devise source<select value={conversion.sourceCurrency} onChange={(event) => setConversion({ ...conversion, sourceCurrency: event.target.value, targetCurrency: event.target.value === "USD" ? "CDF" : "USD" })}>{currencies.map(([value, label]) => <option key={value} value={value}>{value} — {label}</option>)}</select></label><label>Montant sorti ({conversion.sourceCurrency})<input type="number" min="0.01" step="0.01" required value={conversion.sourceAmount} onChange={(event) => setConversion({ ...conversion, sourceAmount: event.target.value })} /></label><label>Devise reçue<select value={conversion.targetCurrency} disabled>{currencies.filter(([value]) => value !== conversion.sourceCurrency).map(([value, label]) => <option key={value} value={value}>{value} — {label}</option>)}</select></label><label>Montant encaissé ({conversion.targetCurrency})<input type="number" readOnly value={conversion.targetAmount} /></label><label>Description<input required maxLength="240" value={conversion.description} onChange={(event) => setConversion({ ...conversion, description: event.target.value })} /></label></form>}</OverlayDialog>
      <OverlayDialog open={closingOpen && Boolean(session)} title="Clôturer la caisse" onClose={() => setClosingOpen(false)} topbarActions={<OverlayActionButton icon={<OverlaySaveIcon />} className="primary-button overlay-save-button" type="submit" form="cash-closing-form">Confirmer la clôture</OverlayActionButton>}>{session && <form id="cash-closing-form" className="stack-form cash-opening-form" onSubmit={closeRegister}><div className="cash-opening-intro">Saisissez le montant réellement compté pour chaque devise. La session du jour sera définitivement clôturée et le rapport journalier pourra être imprimé.</div>{Object.keys(session.expectedBalances || { [session.currency]: session.expectedBalance }).map((balanceCurrency) => <label key={balanceCurrency}>Fonds final ({balanceCurrency})<input autoFocus={balanceCurrency === session.currency} type="number" min="0" step="0.01" required value={closingBalances[balanceCurrency] ?? ""} onChange={(event) => setClosingBalances((current) => ({ ...current, [balanceCurrency]: event.target.value }))} /></label>)}</form>}</OverlayDialog>
    <OverlayDialog open={resetOpen} title="Réinitialiser les données de caisse" onClose={() => { if (!resetting) { setResetOpen(false); setResetConfirmation(""); } }} topbarActions={<><TableAction icon="cancel" iconOnly label="Annuler" onClick={() => { setResetOpen(false); setResetConfirmation(""); }} disabled={resetting} /><TableAction icon="reset" iconOnly danger submit label={resetting ? "Suppression…" : "Supprimer définitivement"} form="cash-reset-form" disabled={resetting || resetConfirmation !== "SUPPRIMER CAISSE"} /></>}><form id="cash-reset-form" className="stack-form cash-opening-form" onSubmit={resetRegister}><div className="cash-reset-warning"><strong>Action irréversible</strong><p>Cette opération supprimera les sessions, mouvements, décaissements, versements et rapports de caisse.</p><p>Les clients, factures et paiements seront conservés.</p></div><label>Saisissez <strong>SUPPRIMER CAISSE</strong> pour confirmer<input autoFocus value={resetConfirmation} onChange={(event) => setResetConfirmation(event.target.value)} autoCapitalize="characters" autoCorrect={false} /></label></form></OverlayDialog>
    </div>
  );
}
