import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { formatAmount, getUserFacingError, listItems, request } from "../api";
import { ListRow, Loading, SectionTitle } from "../components/Common";
import { PaginationControls } from "../components/PaginationControls";
import { useThemeStyles } from "../styles";

function CashSummary({ daily, session }) {
  const styles = useThemeStyles();
  const currencies = ["USD", "CDF"];
  const openingBalances = session?.openingBalances || daily?.carryForward?.balances || {};
  const hasDeposits = Object.values(daily?.depositTotals || {}).some(
    (amount) => Number(amount || 0) > 0,
  );
  return (
    <View style={styles.reportCard}>
      <Text style={styles.reportTitle}>Synthèse du jour</Text>
      {currencies.map((currency) => (
        <View key={currency} style={styles.cashCurrencyBlock}>
          <Text style={styles.cashCurrencyTitle}>{currency}</Text>
          <View style={styles.reportRow}>
            <Text style={styles.muted}>Report / fonds de départ</Text>
            <Text style={styles.cashOpeningAmount}>
              {formatAmount(openingBalances[currency] || 0, currency)}
            </Text>
          </View>
          <View style={styles.reportRow}>
            <Text style={styles.muted}>Encaissements</Text>
            <Text style={styles.rowAmount}>
              {formatAmount(daily?.inTotals?.[currency] || 0, currency)}
            </Text>
          </View>
          <View style={styles.reportRow}>
            <Text style={styles.muted}>Décaissements</Text>
            <Text style={styles.rowAmount}>
              {formatAmount(daily?.outTotals?.[currency] || 0, currency)}
            </Text>
          </View>
          {hasDeposits && (
            <View style={styles.reportRow}>
              <Text style={styles.muted}>Versements</Text>
              <Text style={styles.rowAmount}>
                {formatAmount(daily?.depositTotals?.[currency] || 0, currency)}
              </Text>
            </View>
          )}
          <View style={[styles.reportRow, styles.cashNetRow]}>
            <Text style={styles.cashNetLabel}>Solde</Text>
            <Text style={styles.cashNetAmount}>
              {formatAmount(daily?.totals?.[currency] || 0, currency)}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function ExternalDeposits({ daily }) {
  const styles = useThemeStyles();
  const deposits = (daily?.sessions || []).flatMap((session) =>
    (session.movements || []).filter((movement) =>
      Boolean(movement.cashDepositId || movement.cashDisbursement?.kind === "external_deposit"),
    ),
  );
  if (!deposits.length) return null;
  return (
    <View style={styles.reportCard}>
      <Text style={styles.reportTitle}>Versements externes</Text>
      {deposits.map((deposit, index) => (
        <View style={styles.reportRow} key={deposit.id || `${deposit.createdAt}-${index}`}>
          <View style={styles.rowBody}>
            <Text style={styles.rowTitle}>{deposit.description || "Versement externe"}</Text>
            <Text style={styles.muted}>Versement externe</Text>
          </View>
          <Text style={styles.cashDepositAmount}>
            {formatAmount(deposit.amount, deposit.currency)}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function CashScreen({ apiUrl, token, notificationSessionId, onNotificationHandled }) {
  const styles = useThemeStyles();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [historyPagination, setHistoryPagination] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const handledNotificationId = useRef("");
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    Promise.all([
      request(apiUrl, "/api/cash-register/active", { token }),
      request(apiUrl, `/api/cash-register/reports/daily?date=${today}`, {
        token,
      }),
      request(apiUrl, `/api/cash-register/reports/monthly?month=${month}`, {
        token,
      }),
      request(
        apiUrl,
        `/api/cash-register/reports/history?page=${historyPage}&pageSize=20`,
        { token },
      ),
    ])
      .then(([session, daily, monthly, history]) => {
        setData({ session, daily, monthly, history: listItems(history) });
        setHistoryPagination(history.pagination || null);
      })
      .catch((requestError) => setError(getUserFacingError(requestError)))
      .finally(() => setLoading(false));
  }, [apiUrl, token, historyPage]);
  const targetedSessionId = notificationSessionId ? String(notificationSessionId) : "";
  const targetedSession = targetedSessionId
    ? data?.session?.id && String(data.session.id) === targetedSessionId
      ? { kind: "active", ...data.session }
      : data?.history?.find((item) => String(item.id) === targetedSessionId)
        ? { kind: "history", ...data.history.find((item) => String(item.id) === targetedSessionId) }
        : null
    : null;
  useEffect(() => {
    if (!targetedSessionId) {
      handledNotificationId.current = "";
      return;
    }
    if (loading || handledNotificationId.current === targetedSessionId) return;
    handledNotificationId.current = targetedSessionId;
    if (!targetedSession && !error) setError("Session de caisse introuvable ou inaccessible.");
    onNotificationHandled?.();
  }, [targetedSessionId, targetedSession, loading, error, onNotificationHandled]);
  if (loading) return <Loading />;
  if (error)
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.error}>{error}</Text>
      </ScrollView>
    );
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SectionTitle title="Caisse et rapports" />
      {targetedSession ? (
        <View style={styles.reportCard}>
          <Text style={styles.reportTitle}>Session ciblée</Text>
          <Text style={styles.cardLabel}>
            {targetedSession.kind === "active" ? "Session active" : targetedSession.date || "Session clôturée"}
          </Text>
          {targetedSession.kind === "history" ? (
            <Text style={styles.muted}>
              {Object.entries(targetedSession.closingBalances || {})
                .map(([currency, amount]) => `${formatAmount(amount, currency)}`)
                .join(" · ")}
            </Text>
          ) : (
            <Text style={styles.muted}>
              Devise principale : {targetedSession.currency || "USD"}
            </Text>
          )}
        </View>
      ) : null}
      <View style={styles.heroCard}>
        <Text style={styles.cardLabel}>Session active</Text>
        <Text style={styles.heroAmount}>
          {data?.session ? "Ouverte" : "Fermée"}
        </Text>
        <Text style={styles.cardLabel}>
          {data?.session
            ? `Devise principale : ${data.session.currency || "USD"}`
            : "Aucune session de caisse ouverte."}
        </Text>
      </View>
      <CashSummary daily={data?.daily} session={data?.session} />
      <ExternalDeposits daily={data?.daily} />
      <View style={styles.reportCard}>
        <Text style={styles.reportTitle}>Solde net du mois</Text>
        {Object.entries(data?.monthly?.netTotals || {}).map(
          ([currency, amount]) => (
            <View style={styles.reportRow} key={currency}>
              <Text style={styles.muted}>{currency}</Text>
              <Text style={styles.cashNetAmount}>
                {formatAmount(amount, currency)}
              </Text>
            </View>
          ),
        )}
      </View>
      <SectionTitle title="Anciens rapports" />
      {data?.history?.length ? (
        data.history.map((report) => (
          <ListRow
            key={report.id}
            title={report.date}
            subtitle={report.operator?.name || "Session clôturée"}
            right={
              <Text style={styles.rowAmount}>
                {Object.entries(report.closingBalances || {})
                  .map(
                    ([currency, amount]) => `${formatAmount(amount, currency)}`,
                  )
                  .join(" · ")}
              </Text>
            }
          />
        ))
      ) : (
        <Text style={styles.muted}>Aucun ancien rapport.</Text>
      )}
      <PaginationControls
        pagination={historyPagination}
        onPrevious={() => setHistoryPage((current) => Math.max(1, current - 1))}
        onNext={() => setHistoryPage((current) => current + 1)}
      />
    </ScrollView>
  );
}
