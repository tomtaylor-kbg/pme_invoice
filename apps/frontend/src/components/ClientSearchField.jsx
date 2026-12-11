import { useEffect, useState } from "react";
import { getClients } from "../api";

function clientLabel(client) {
  return client?.displayName || client?.company || `${client?.firstName || ""} ${client?.lastName || ""}`.trim() || "Client";
}

export function ClientSearchField({ token, value, onChange, clients = [], status = "all", clientType = "all", label = "Client", allowManual = false, manualValue = "", onManualChange = () => {}, hidePlaceholder = false }) {
  const selectedClient = clients.find((client) => client.id === value);
  const [query, setQuery] = useState(() => selectedClient ? clientLabel(selectedClient) : manualValue);
  const [results, setResults] = useState(selectedClient ? [selectedClient] : []);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (selectedClient && value) setQuery(clientLabel(selectedClient));
    else if (!value && allowManual) setQuery(manualValue || "");
  }, [allowManual, manualValue, selectedClient?.id, value]);

  useEffect(() => {
    if (value) {
      setResults(selectedClient ? [selectedClient] : []);
      setLoading(false);
      return undefined;
    }
    const search = query.trim();
    if (search.length < 2) {
      setResults(value && selectedClient ? [selectedClient] : []);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const payload = await getClients(token, {
          page: 1,
          pageSize: 10,
          search,
          ...(status !== "all" ? { status } : {}),
          ...(clientType !== "all" ? { clientType } : {})
        });
        if (!cancelled) setResults(payload?.items || payload || []);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [clientType, query, selectedClient?.id, status, token, value]);

  return <div className="invoice-form-field order-client-picker">
    <label htmlFor={`client-search-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>{label}</label>
    <input
      id={`client-search-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
      required={!value}
      value={query}
      onChange={(event) => { setQuery(event.target.value); onChange(""); if (allowManual) onManualChange(event.target.value); }}
      {...(!hidePlaceholder ? { placeholder: "Rechercher par nom ou société" } : {})}
      autoComplete="off"
    />
    {loading && <small className="overlay-hint">Recherche…</small>}
    {query.trim().length < 2 && !value && <small className="overlay-hint">Saisissez au moins 2 caractères.</small>}
    {query.trim().length >= 2 && !value && !loading && !results.length && <small className="overlay-hint">Aucun client trouvé : ce nom sera utilisé comme client ponctuel.</small>}
    {results.length > 0 && !value && <div className="order-client-results" role="listbox">
      {results.map((client) => <button key={client.id} type="button" role="option" className="order-client-result" onClick={() => { onChange(client.id); setQuery(clientLabel(client)); setResults([client]); }}>
        {clientLabel(client)}<small>{client.phone || client.email || "Client enregistré"}</small>
      </button>)}
    </div>}
    {value && <small className="overlay-hint">Client sélectionné : {query}</small>}
  </div>;
}
