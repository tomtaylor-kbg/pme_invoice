function errorHandler(error, _req, res, _next) {
  if (["CASH_SESSION_CLOSED", "CASH_SESSION_REQUIRED", "CASH_MOVEMENT_LINKED", "CASH_INSUFFICIENT_FUNDS", "ORDER_ALREADY_PAID", "ORDER_NOT_PAYABLE", "ORDER_AMOUNT_MISMATCH", "ORDER_ACTION_FORBIDDEN", "ORDER_INVALID_TRANSITION", "ORDER_OPERATOR_REQUIRED", "ORDER_BLOCK_REASON_REQUIRED"].includes(error?.code)) {
    return res.status(409).json({ message: error.message });
  }
  console.error(error);
  if (error && error.code === "P2025") {
    return res.status(404).json({ message: "Élément introuvable." });
  }
  if (error && error.code === "P2002") {
    return res.status(409).json({ message: "Cet élément existe déjà." });
  }
  if (error && ["P1001", "P1002", "P2024", "P2028"].includes(error.code)) {
    return res.status(503).json({ message: "Base de données temporairement indisponible. Réessayez dans quelques instants." });
  }
  res.status(500).json({
    message: "Une erreur interne est survenue. Veuillez réessayer.",
    error: process.env.NODE_ENV === "production" ? undefined : error.message
  });
}

module.exports = { errorHandler };
