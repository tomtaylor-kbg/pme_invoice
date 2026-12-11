import test from "node:test";
import assert from "node:assert/strict";
import { buildThermalTicketHtml } from "./print/thermalTicketPrint.js";

test("le ticket thermique facture conserve les lignes, TVA et paiements", () => {
  const html = buildThermalTicketHtml({
    kind: "invoice",
    document: {
      number: "2026-12-0001",
      issueDate: "2026-12-11",
      currency: "USD",
      taxRate: 20,
      amountPaid: 40,
      balanceDue: 80,
      notes: "Note hors ticket",
      lines: [{ description: "Flyers", quantity: 2, unitPrice: 50 }]
    },
    client: { company: "ACME" },
    settings: { companyName: "Ozotoo", vatRate: 20, rccm: "RCCM-01", bankNumber1: "RAWBANK-01" }
  });

  assert.match(html, /<div class="doc-title">FACTURE N° 2026-12-0001<\/div>/);
  assert.match(html, /Libellé \/ détails/);
  assert.match(html, /Flyers/);
  assert.match(html, /Total HT/);
  assert.match(html, /Reste à payer/);
  assert.match(html, /MERCI DE VOTRE CONFIANCE/);
  assert.doesNotMatch(html, /Note hors ticket|RCCM-01|RAWBANK-01|Signature et sceau/);
});

test("le ticket thermique facture affiche le statut conforme au montant payé", () => {
  const unpaidHtml = buildThermalTicketHtml({
    kind: "invoice",
    document: {
      number: "2026-12-0040",
      issueDate: "2026-12-11",
      currency: "USD",
      total: 0,
      amountPaid: 0,
      lines: []
    }
  });
  assert.match(unpaidHtml, /<span>Statut<\/span><strong>Impayée<\/strong>/);

  const paidHtml = buildThermalTicketHtml({
    kind: "invoice",
    document: {
      number: "2026-12-0041",
      issueDate: "2026-12-11",
      currency: "USD",
      total: 100,
      amountPaid: 100,
      lines: [{ description: "Prestation", quantity: 1, unitPrice: 100 }]
    }
  });
  assert.match(paidHtml, /<span>Statut<\/span><strong>Payée<\/strong>/);

  const partialHtml = buildThermalTicketHtml({
    kind: "invoice",
    document: {
      number: "2026-12-0042",
      issueDate: "2026-12-11",
      currency: "USD",
      total: 100,
      amountPaid: 25,
      balanceDue: 75,
      lines: [{ description: "Prestation", quantity: 1, unitPrice: 100 }]
    }
  });
  assert.match(partialHtml, /<span>Reste à payer<\/span><strong>[^<]*75/);
  assert.match(partialHtml, /<span>Statut<\/span><strong>Acompte<\/strong>/);
});

test("le ticket thermique commande utilise les mêmes sections que le ticket facture", () => {
  const html = buildThermalTicketHtml({
    kind: "order",
    document: {
      number: "CMD-2026-001",
      issueDate: "2026-12-11",
      dueDate: "2026-12-12",
      currency: "CDF",
      status: "processing",
      paymentStatus: "paid",
      priority: "urgent",
      operator: { name: "Jean Operator" },
      notes: "Note interne",
      blockedReason: "Motif interne",
      lines: [{ description: "Banderole", quantity: 1, unit: "pièce", unitPrice: 25000 }]
    },
    client: { company: "ACME" },
    settings: { companyName: "Ozotoo", rccm: "RCCM-01", idNat: "ID-02", taxNumber: "TAX-03" }
  });

  assert.match(html, /<div class="doc-title">COMMANDE N° CMD-2026-001<\/div>/);
  assert.match(html, /Banderole/);
  assert.match(html, /Travail demandé/);
  assert.doesNotMatch(html, /PAYEZ A LA CAISSE/);
  assert.doesNotMatch(html, /<span>Statut<\/span>|Échéance|Priorité/);
  assert.doesNotMatch(html, /Jean Operator|Note interne|Motif interne/);
  assert.doesNotMatch(html, /footer-legal|RCCM-01|ID-02|TAX-03|Signature et sceau/);
});

test("le ticket commande affiche l’avis de paiement uniquement pour une commande impayée", () => {
  const html = buildThermalTicketHtml({
    kind: "order",
    document: {
      number: "CMD-2026-002",
      status: "pending",
      paymentStatus: "unpaid",
      lines: []
    }
  });

  assert.match(html, /PAYEZ A LA CAISSE/);
});
