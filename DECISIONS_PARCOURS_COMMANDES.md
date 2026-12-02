# Phase 0 — Décisions du parcours des commandes

Dernière mise à jour : 2 décembre 2026

> Statut : décisions intégrées dans le code sur la branche `master` au 2 décembre 2026. Ce document conserve les choix métier de référence ; les écarts éventuels sont à traiter comme des bugs ou comme une nouvelle décision explicite.

## Objectif

Formaliser le parcours métier avant de modifier le schéma Prisma, les permissions et les écrans.

Le parcours cible est :

```text
Réception → Bon de commande → Encaissement → Facture/reçu → Production → Livraison
```

## 1. Acteurs

### Réceptionniste

- crée le bon de commande ;
- sélectionne un client CRM ou saisit un client ponctuel ;
- renseigne les lignes, quantités, priorité, échéance et consignes ;
- peut modifier la commande tant qu’elle n’est pas encaissée ;
- consulte l’avancement ;
- peut effectuer la livraison finale dans la première version.

Le réceptionniste ne crée pas de paiement et ne modifie pas le journal de caisse.

### Caissier

Nouveau rôle : `cashier`.

- consulte les commandes à encaisser de son Bureau ;
- vérifie le montant et le contenu de la commande ;
- encaisse via une session de caisse ouverte ;
- génère la facture et le reçu ;
- inscrit le paiement dans le journal de caisse ;
- libère la commande pour la production.

Le caissier ne modifie pas les lignes, le prix ou les consignes de production.

### Opérateur

- consulte les commandes payées et libérées ;
- commence le travail ;
- signale un blocage ;
- reprend le travail après résolution ;
- termine le travail.

Les montants financiers ne sont pas affichés à l’opérateur.

### Livraison

La livraison reste assurée par le réceptionniste ou le gestionnaire des commandes en V1. Aucun rôle de livreur séparé n’est ajouté pour l’instant.

## 2. Statuts retenus

Le statut de commande représente le parcours opérationnel :

```text
pending    → commande créée, en attente d’encaissement
ready      → commande payée et prête à être remise à la production
assigned   → opérateur affecté
processing → travail en cours
blocked    → travail temporairement bloqué
completed  → travail terminé
delivered  → commande remise au client
cancelled  → commande annulée
```

Transitions principales :

```text
pending → ready → assigned → processing → completed → delivered
                         ↘ blocked ↗
```

Le statut `invoiced` actuel ne doit plus être le statut final du parcours. La facture et le paiement sont des éléments financiers liés à la commande, pas une étape de production.

## 3. Paiement

Le paiement est obligatoire avant la remise à la production.

L’action principale du caissier sera :

```text
Encaisser et facturer
```

Cette action doit créer dans une seule transaction :

1. la facture liée à la commande ;
2. le paiement ;
3. le reçu ;
4. le mouvement de caisse ;
5. la mise à jour de la commande ;
6. l’événement d’audit.

Une commande ne peut pas passer à `ready` si l’encaissement échoue.

### Décision proposée pour la V1

Le paiement complet est requis avant la production. Le paiement partiel peut rester supporté techniquement par les factures existantes, mais ne libère pas automatiquement la commande.

## 4. Session de caisse

Le caissier doit avoir une session de caisse ouverte pour encaisser.

Chaque mouvement doit conserver :

- Bureau ;
- session de caisse ;
- caissier ;
- commande ;
- facture ;
- paiement ;
- montant ;
- devise ;
- moyen de paiement ;
- date et heure ;
- description lisible.

Pour un paiement par carte, virement ou mobile money, le paiement reste enregistré dans le journal financier, mais ne constitue pas nécessairement une entrée physique de caisse. Le comportement exact du journal devra être confirmé avec la comptabilité.

## 5. Règles d'édition

### Avant encaissement

Le réceptionniste peut modifier :

- client ;
- lignes ;
- quantités ;
- priorité ;
- échéance ;
- notes.

### Après encaissement

Les lignes, prix et informations ayant servi à la facture sont verrouillés.

Une correction nécessite une procédure séparée : annulation, avoir ou remboursement selon le besoin métier.

### Après remise à la production

La commande ne peut plus être modifiée par la réception. Seules les actions de production et de livraison sont autorisées.

## 6. Correspondance avec l’existant

Le code actuel possède désormais :

- les rôles `receptionist`, `accountant`, `cashier`, `order_manager` et `order_operator` ;
- les statuts `pending`, `assigned`, `processing`, `blocked`, `completed`, `validated`, `delivered`, `invoiced` et `cancelled` ;
- le paiement d’une commande par le caissier, avec création de facture, reçu et mouvement de caisse selon le parcours financier ;
- les sessions de caisse par Bureau ;
- les contrôles d’isolation multi-Bureau.

Les limites restantes sont :

1. le statut technique `invoiced` subsiste pour la compatibilité des documents historiques ;
2. la validation comptable détaillée des moyens non physiques reste à confirmer ;
3. les tests métier de bout en bout entre deux Bureaux doivent encore être complétés manuellement.

## 7. Points confirmés et limites restantes

Les choix suivants sont désormais appliqués dans le parcours courant :

| Point | Proposition V1 |
|---|---|
| Paiement obligatoire avant production | Oui |
| Paiement partiel | Autorisé financièrement, mais ne libère pas la commande |
| Session de caisse obligatoire | Oui pour les encaissements nécessitant la caisse active |
| Facture et reçu | Créés lors de l’encaissement |
| Libération vers production | Action de paiement/libération du caissier |
| Affectation opérateur | Obligatoire avant le démarrage |
| Livraison | Réceptionniste ou gestionnaire |
| Correction après paiement | Annulation/avoir/remboursement, pas d’édition directe |
| Nouveau rôle de livraison | Non en V1 |
| Devise | Même devise que la commande et le paiement ; nouvelles saisies limitées à USD/CDF |

La validation comptable détaillée du traitement physique des paiements par carte, virement et mobile money reste à confirmer. Elle ne doit pas modifier l’isolation par Bureau ni permettre une production sans paiement complet.

## 8. Tests métier attendus

Avant de considérer la refonte terminée, les tests devront vérifier :

- un réceptionniste peut créer une commande ;
- un caissier peut voir uniquement les commandes de son Bureau à encaisser ;
- un opérateur ne peut pas encaisser ;
- une commande non payée ne peut pas entrer en production ;
- une commande ne peut pas être encaissée deux fois ;
- facture, paiement, reçu et mouvement sont atomiques ;
- un client ou une commande d’un autre Bureau est refusé ;
- un opérateur ne reçoit pas les montants financiers ;
- les transitions interdites sont rejetées ;
- une commande terminée peut seulement être livrée par un rôle autorisé.

## Décision de sortie de phase 0

La phase 1 est implémentée dans le modèle suivant :

```text
Commande créée par réception
  → paiement complet par caissier
  → facture + reçu + journal de caisse
  → libération vers production
  → production
  → livraison
```

Les points du tableau de confirmation restent les seuls éléments métier à valider explicitement avant une migration de données.
