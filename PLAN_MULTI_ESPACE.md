# Plan d’implémentation — passage au multi-Bureau

Dernière mise à jour : 2 décembre 2026

> État au 2 décembre 2026 : les phases 1 à 6 sont déjà implémentées dans la branche `master` pour le périmètre actuellement couvert. La phase 7 reste un chantier de durcissement, de vérification en production et de suppression éventuelle des compatibilités historiques.

## 1. Objectif

Faire évoluer Ozotoo Invoice d’un fonctionnement mono-espace vers un fonctionnement multi-Bureau, afin qu’une même organisation puisse gérer plusieurs sièges, agences ou points de vente.

Dans le vocabulaire fonctionnel de l’application, un **Bureau** désigne un espace de travail, un siège, une agence ou un point de vente. Le terme technique `Workspace` pourra être conservé dans le code et la base de données pour limiter les changements internes, mais l’interface et la documentation métier utiliseront « Bureau ».

Chaque espace de travail doit disposer de ses propres opérations :

- factures et paiements ;
- pro forma ;
- commandes et événements de commande ;
- bons de livraison ;
- clients ;
- sorties et versements de caisse ;
- sessions de caisse et rapports ;
- états de besoins ;
- journal d’audit ;
- paramètres commerciaux et documents imprimés.

Un utilisateur pourra être membre d’un ou plusieurs espaces et se voir attribuer un rôle différent selon l’espace.

## 2. État actuel et impact

Le dépôt était mono-espace avant la première tranche de migration. Il fonctionne désormais avec un contexte de Bureau :

- `Organization`, `Workspace` et `WorkspaceMembership` existent ;
- les principaux modèles métier possèdent un `workspaceId` et sont filtrés par Bureau ;
- le rôle porté par l’adhésion est utilisé pour les autorisations ;
- le frontend web et l’application mobile sélectionnent et transmettent le Bureau actif ;
- les compteurs opérationnels sont rattachés au Bureau historique `bureau_main` ou au Bureau courant ;
- le dashboard, la trésorerie, les commandes et les documents utilisent le contexte de Bureau.

Le chantier est donc une évolution de modèle de données, de sécurité et d’interface, pas uniquement l’ajout d’un sélecteur visuel.

## 3. Modèle fonctionnel cible

### 3.1 Hiérarchie

```text
Organisation / entreprise
├── Bureau « Siège »
├── Bureau « Point de vente A »
└── Bureau « Point de vente B »
    └── Membres avec un rôle dans cet espace
```

Le terme technique retenu dans le code sera `Workspace`, avec un libellé fonctionnel « Bureau ». Un Bureau pourra préciser son type : siège, agence ou point de vente.

### 3.2 Entités principales

#### `Organization`

Représente l’entreprise ou le compte client propriétaire des espaces.

Champs initiaux recommandés :

- `id` ;
- `name` ;
- `status` ;
- `createdAt`, `updatedAt`.

#### `Workspace` — Bureau

Représente un Bureau, c’est-à-dire un siège, une agence ou un point de vente.

Champs initiaux recommandés :

- `id` ;
- `organizationId` ;
- `name` ;
- `code` unique dans l’organisation ;
- `type` : `headquarters`, `branch` ou `store` ;
- `status` : `active` ou `inactive` ;
- `isDefault` ;
- `createdAt`, `updatedAt`.

Les paramètres actuellement stockés dans `WorkspaceSetting` deviennent des paramètres propres à un Bureau. Le nom du modèle peut rester `WorkspaceSetting`, mais il devra être lié par `workspaceId` avec une contrainte d’unicité.

#### `WorkspaceMembership`

Associe un utilisateur à un espace.

Champs initiaux recommandés :

- `id` ;
- `userId` ;
- `workspaceId` ;
- `role` ;
- `status` : `active` ou `inactive` ;
- `createdAt`, `updatedAt`.

Contrainte : `@@unique([userId, workspaceId])`.

Le rôle doit être porté par l’adhésion, et non plus uniquement par `User`, afin qu’un même utilisateur puisse être directeur dans un espace et opérateur dans un autre.

### 3.3 Portée des données

Par défaut, les données opérationnelles sont isolées par espace. Les modèles suivants devront recevoir un `workspaceId` obligatoire après migration :

- `Client` ;
- `Invoice` ;
- `InvoiceCounter` ;
- `Proforma` ;
- `ProformaCounter` ;
- `DeliveryNote` ;
- `DeliveryNoteCounter` ;
- `Order` ;
- `Payment` ;
- `CashDisbursement` ;
- `CashDeposit` ;
- `CashRegisterSession` ;
- `CashRegisterMovement` ;
- `NeedRequest` ;
- `AuditLog` ;
- `Receipt`.

Les relations entre documents devront être contrôlées afin qu’un document d’un espace ne puisse pas référencer un client, une commande ou une pro forma d’un autre espace.

### 3.4 Règle métier — client ponctuel

Un client ponctuel/passager ne doit **jamais** être enregistré dans la table `Client`.

Il doit néanmoins apparaître complètement sur les documents concernés. Pour cela, les documents qui peuvent être créés pour un client ponctuel doivent accepter :

- `clientId` nullable lorsqu’il s’agit d’un client CRM ;
- des champs d’instantané client directement sur le document, par exemple `customerName`, `customerCompany`, `customerEmail`, `customerPhone` et `customerAddress` selon les besoins du document.

Règles impératives :

1. Le mode « client ponctuel » ne crée aucune ligne dans `Client`.
2. La facture ou la commande conserve les informations saisies même si le client n’est pas dans le CRM.
3. L’impression, l’aperçu, les exports et les détails affichent l’instantané du client ponctuel.
4. Une facture ou une commande ne doit pas utiliser un faux client générique tel que « Client ponctuel ».
5. Lorsqu’un document est converti ou lié à un autre document, l’instantané client doit être propagé si aucune relation CRM n’existe.
6. Le changement ultérieur d’un client CRM ne doit pas réécrire l’instantané imprimé d’un document déjà créé.

Les champs d’instantané sont une copie historique des informations utilisées au moment de la vente. Ils ne constituent pas une fiche client et ne doivent pas apparaître dans la liste CRM.

Pour éviter les divergences, cette règle doit être appliquée au minimum aux factures et commandes, et être propagée aux pro forma, bons de livraison et reçus lorsqu’ils sont générés à partir de ces documents.

## 4. Règles d’accès et de sécurité

### 4.1 Détermination de l’espace courant

Après authentification, l’utilisateur reçoit la liste de ses espaces accessibles. Le frontend sélectionne un espace courant et l’envoie à l’API via un mécanisme centralisé, par exemple :

```text
X-Workspace-Id: <workspace-id>
```

Le backend doit toujours vérifier que l’utilisateur possède une adhésion active à cet espace. L’en-tête ne constitue jamais une autorisation à lui seul.

Une alternative URL (`/api/workspaces/:workspaceId/...`) est possible, mais l’en-tête centralisé limite les changements de toutes les routes existantes. Le choix doit être fixé avant l’implémentation.

### 4.2 Contexte d’authentification

Étendre `req.user` avec un contexte résolu par middleware :

```js
req.workspace = {
  id,
  organizationId,
  role,
  membershipId
};
```

Créer des helpers communs :

- `requireWorkspace` : vérifie l’espace courant et l’adhésion active ;
- `requireWorkspaceRole(...roles)` : vérifie le rôle dans l’espace courant ;
- `workspaceWhere(req)` : produit le filtre Prisma obligatoire ;
- `assertSameWorkspace(...)` : empêche les relations croisées.

Les routes ne doivent pas accepter librement `workspaceId` dans le corps d’une création ou d’une modification. L’espace doit être injecté depuis le contexte authentifié.

### 4.3 Administration

Prévoir deux niveaux :

- administration de l’organisation : création/désactivation des espaces et gestion globale des membres ;
- administration d’un espace : gestion des opérations et des utilisateurs autorisés dans cet espace.

Pour une première version, `admin` et `director` peuvent conserver un accès d’administration organisationnel, sous réserve de définir clairement la différence entre ces deux rôles.

## 5. Plan par phases

### Phase 0 — Décisions et préparation — Terminée

Objectif : verrouiller le modèle avant toute migration destructive.

Travaux :

1. Valider le vocabulaire officiel : Bureau, siège, agence et point de vente.
2. Valider la règle du client ponctuel : aucun enregistrement CRM, instantané sur le document.
3. Confirmer que les fiches clients CRM sont propres à chaque Bureau en V1.
4. Confirmer la hiérarchie organisation → Bureaux.
5. Définir les rôles globaux et les rôles par Bureau.
6. Choisir le transport du Bureau courant : en-tête recommandé.
7. Inventorier les routes qui retournent des données métier.
8. Ajouter des tests de non-fuite entre deux Bureaux et des tests de non-création du client ponctuel.

Livrable : décision d’architecture validée et matrice des permissions.

### Phase 1 — Schéma Prisma compatible avec l’existant — Implémentée

Objectif : introduire les nouvelles entités sans casser l’application actuelle.

Travaux :

1. Ajouter `Organization`, `Workspace` et `WorkspaceMembership`.
2. Ajouter une organisation et un espace par défaut via migration/seed.
3. Ajouter les relations `organizationId` et `workspaceId` en nullable temporairement sur les modèles existants.
4. Ajouter les index de portée, par exemple `@@index([workspaceId, createdAt])` et les contraintes utiles sur les numéros.
5. Relier `WorkspaceSetting` à `Workspace` et remplacer le singleton par une relation unique par espace.
6. Écrire un script de backfill qui affecte toutes les données existantes à l’espace par défaut.
7. Vérifier la cohérence des relations avant de rendre `workspaceId` obligatoire.

Livrable : migration réversible ou sauvegardée, schéma Prisma généré, données existantes conservées.

### Phase 2 — Authentification et middleware d’espace — Implémentée

Objectif : rendre le contexte d’espace fiable côté backend.

Travaux :

1. Faire retourner les espaces et adhésions de l’utilisateur par `/api/auth/me` ou une route dédiée.
2. Ajouter le middleware `requireWorkspace`.
3. Ajouter la résolution d’un espace par défaut pour les utilisateurs mono-espace.
4. Refuser clairement les accès sans espace sélectionné lorsque plusieurs espaces sont disponibles.
5. Ajouter la vérification organisationnelle et les rôles par adhésion.
6. Journaliser les changements d’espace sensibles dans l’audit.

Livrable : toute requête métier possède un espace courant validé.

### Phase 3 — Isolation des routes API — Implémentée pour les domaines couverts

Objectif : filtrer et créer toutes les données dans l’espace courant.

Ordre recommandé :

1. paramètres et utilisateurs ;
2. clients et instantanés de clients ponctuels ;
3. factures et paiements ;
4. pro forma ;
5. commandes et événements ;
6. bons de livraison ;
7. caisse, sorties, versements et rapports ;
8. états de besoins, dashboard et audit.

Pour chaque route :

- ajouter le middleware de contexte ;
- filtrer chaque lecture par `workspaceId` ;
- imposer `workspaceId` sur chaque création ;
- vérifier la portée des relations entrantes ;
- traiter séparément le mode client CRM et le mode client ponctuel, sans créer de `Client` pour ce dernier ;
- empêcher la modification/suppression d’une donnée d’un autre espace ;
- appliquer la portée aux compteurs et aux numéros.

Livrable : test automatisé démontrant qu’un utilisateur de l’espace A ne peut ni lire ni modifier les données de l’espace B.

### Phase 4 — Numérotation et documents — Implémentée pour les compteurs

Les compteurs sont rattachés au Bureau et les documents historiques ont été backfillés. La stratégie définitive de préfixes visibles par Bureau et la réévaluation des contraintes d’unicité restent à formaliser avant un changement de format des numéros.

Objectif : éviter les collisions et garder une numérotation lisible par site.

Recommandation : rendre les compteurs propres à l’espace et utiliser un préfixe configurable par espace.

Exemples :

```text
SIEGE-FAC-2026-0001
KIN-FAC-2026-0001
SHOP1-CMD-2026-0001
```

Les contraintes globales actuelles sur `Invoice.number`, `Proforma.number`, `Order.number` et `DeliveryNote.number` devront être réévaluées. Deux options :

- conserver des numéros globalement uniques en incluant toujours le code d’espace ;
- autoriser une séquence identique par espace et stocker l’espace dans la clé d’unicité.

La première option est recommandée pour simplifier les recherches, les impressions et les intégrations externes.

### Phase 5 — Frontend web — Implémentée

Objectif : permettre de sélectionner et gérer l’espace courant sans mélanger les données.

Travaux :

1. Ajouter `workspaces` et `currentWorkspace` au `WorkspaceProvider`.
2. Charger les espaces accessibles après connexion.
3. Ajouter un sélecteur d’espace dans la barre supérieure ou la barre latérale.
4. Persister uniquement l’identifiant de l’espace courant, puis le revalider côté serveur.
5. Ajouter l’en-tête `X-Workspace-Id` dans un point unique de `api.js`.
6. Recharger le cache métier lors du changement d’espace.
7. Afficher le nom, le code et éventuellement le type de l’espace actif.
8. Ajouter une page d’administration des espaces.
9. Étendre la page utilisateurs avec les affectations et rôles par espace.
10. Adapter les paramètres de l’espace de travail pour qu’ils soient propres à l’espace sélectionné.

Le changement d’espace doit vider les listes, compteurs et dashboard avant de charger les nouvelles données, afin d’éviter l’affichage transitoire de données du précédent espace.

### Phase 6 — Mobile — Implémentée

Objectif : reproduire le même contexte multi-espace dans l’application Expo.

Travaux :

1. Charger les espaces accessibles après connexion.
2. Ajouter un écran ou une modale de sélection d’espace.
3. Stocker l’espace sélectionné avec la session, sans considérer ce stockage comme une autorisation.
4. Envoyer l’identifiant d’espace dans toutes les requêtes.
5. Recharger dashboard, factures et caisse après changement.
6. Empêcher l’accès à une route mobile si l’espace n’est plus accessible.

### Phase 7 — Migration finale et durcissement

Objectif : supprimer le mode de compatibilité mono-espace.

Travaux :

1. Rendre tous les `workspaceId` obligatoires.
2. Supprimer le singleton historique `WorkspaceSetting`.
3. Supprimer le rôle global de `User` si les rôles par adhésion le remplacent entièrement, après vérification des scripts et de la compatibilité.
4. Ajouter les contraintes d’unicité et index définitifs.
5. Mettre à jour les seeds, exemples `.env`, documentation et procédures Docker.
6. Faire une sauvegarde avant migration en production.
7. Déployer d’abord le schéma, puis le backend compatible, puis les clients web/mobile.

## 6. Matrice de permissions initiale

La matrice exacte devra être validée, mais une base raisonnable est :

| Action | Admin organisation | Directeur espace | Réceptionniste | Comptable | Gestionnaire commandes | Opérateur commandes |
|---|---:|---:|---:|---:|---:|---:|
| Changer d’espace autorisé | Oui | Oui | Oui | Oui | Oui | Oui |
| Créer un espace | Oui | Non | Non | Non | Non | Non |
| Gérer les membres | Oui | Selon décision | Non | Non | Non | Non |
| Gérer les paramètres espace | Oui | Oui | Non | Non | Non | Non |
| Factures / clients | Oui | Oui | Oui | Lecture selon besoin | Non | Non |
| Commandes | Oui | Oui | Oui | Non | Oui | Oui |
| Caisse | Oui | Oui | Oui | Oui | Non | Non |
| Rapports de caisse | Oui | Oui | Oui | Oui | Non | Non |
| Journal d’audit | Oui | Oui | Selon décision | Selon décision | Non | Non |

Cette matrice doit être appliquée au niveau du rôle de l’adhésion, jamais uniquement à partir d’un rôle envoyé par le frontend.

## 7. Stratégie de migration des données

1. Sauvegarder la base.
2. Créer l’organisation historique `Organisation principale`.
3. Créer le Bureau historique `Siège principal` avec le code `MAIN`.
4. Créer une adhésion active pour chaque utilisateur existant dans ce Bureau.
5. Convertir le rôle global actuel en rôle de cette adhésion.
6. Affecter tous les paramètres singleton à `Siège principal`.
7. Affecter tous les clients CRM et documents existants à `Siège principal`.
8. Recalculer/vérifier les compteurs et relations.
9. Activer le contexte d’espace par défaut.
10. Contrôler les totaux du dashboard et des rapports avant/après migration.

Le backfill doit être idempotent ou posséder un mécanisme de reprise. Il ne doit pas créer de doublons si la migration est relancée.

## 8. Tests indispensables

### Backend

- un utilisateur d’un seul espace reçoit automatiquement cet espace ;
- un utilisateur multi-espace peut sélectionner chaque espace autorisé ;
- une requête sans Bureau est refusée ou reçoit le Bureau par défaut selon la règle définie ;
- une lecture dans le Bureau A ne retourne aucune donnée du Bureau B ;
- une modification avec un identifiant de B est refusée ;
- une facture ne peut pas référencer un client d’un autre espace ;
- la création d’une facture ou commande en mode client ponctuel ne crée aucune ligne dans `Client` ;
- le nom et les coordonnées du client ponctuel restent visibles sur la facture et la commande ;
- la conversion facture/commande/pro forma conserve l’instantané du client ponctuel ;
- les compteurs de documents sont indépendants par espace ;
- les rapports et le dashboard ne mélangent pas les devises/données des espaces ;
- la désactivation d’une adhésion invalide l’accès immédiatement.

### Frontend web et mobile

- le sélecteur affiche uniquement les espaces accessibles ;
- le changement d’espace purge puis recharge les données ;
- le nom de l’espace actif est visible ;
- un rafraîchissement conserve un espace valide ;
- un espace supprimé ou désactivé provoque une sélection contrôlée ;
- les permissions de navigation correspondent au rôle dans l’espace actif.

## 9. Risques et mesures de réduction

| Risque | Mesure |
|---|---|
| Fuite de données entre Bureaux | Middleware central, filtres Prisma obligatoires, tests d’isolation et revue de toutes les routes |
| Création involontaire de clients ponctuels dans le CRM | `clientId` nullable, validation métier explicite et test de non-création |
| Migration incomplète | Backfill contrôlé, rapports de cohérence et sauvegarde préalable |
| Numéros dupliqués | Compteurs par espace et stratégie de préfixe arrêtée avant migration |
| Données obsolètes après changement d’espace | Invalidation complète du cache frontend |
| Rôles contradictoires | Rôle porté par `WorkspaceMembership`, matrice documentée |
| Compatibilité mobile/web | Déploiement backend compatible avant mise à jour des clients |
| Relations croisées | Validation de la portée du client, commande, pro forma et documents liés |

## 10. Ordre de livraison recommandé

1. Valider les décisions métier de la phase 0, en particulier la règle du client ponctuel.
2. Implémenter le schéma et le backfill.
3. Implémenter le middleware d’espace et les routes d’administration.
4. Migrer les routes métier par domaine.
5. Activer le sélecteur web.
6. Tester la migration avec deux espaces de démonstration.
7. Adapter l’application mobile.
8. Rendre les contraintes obligatoires et supprimer la compatibilité mono-espace.

## 11. Critères de fin du chantier

Le passage au multi-espace sera considéré comme terminé lorsque :

- une organisation peut créer plusieurs Bureaux actifs ;
- un utilisateur peut être affecté à un ou plusieurs Bureaux ;
- son rôle peut varier selon le Bureau ;
- toutes les opérations métier sont isolées par Bureau ;
- le changement de Bureau est disponible sur web et mobile ;
- les paramètres, numéros et caisses sont propres à chaque Bureau ;
- un client ponctuel n’est jamais créé dans `Client`, mais reste complet sur ses documents ;
- les tests d’isolation passent ;
- les données historiques ont été migrées sans perte ;
- aucune route métier ne dépend encore implicitement d’un singleton global.
