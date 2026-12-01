# État du projet Ozotoo Invoice

Dernière mise à jour : 28 novembre 2026

## Vue d’ensemble

Ozotoo Invoice est une application de facturation et de gestion de caisse organisée en monorepo npm :

- `apps/frontend/` : interface web React 19 avec Vite.
- `apps/backend/` : API Express avec Prisma et base de données relationnelle.
- `apps/mobile/` : application mobile React Native/Expo pour Android et iOS.

Le projet couvre la facturation, les clients, les pro forma, les bons de livraison, les commandes, les demandes de besoins, les sorties et versements de caisse, les sessions de caisse, les rapports et les utilisateurs.

## Sécurité et configuration mobile

- La configuration Firebase mobile (`apps/mobile/google-services.json`, ainsi que les variantes `google-service.json` et `googleServiceFile.json`) est locale et ne doit jamais être commitée. Elle est explicitement ignorée par `.gitignore`.

## État Git actuel

- Branche : `master`.
- Le dernier commit est `62604e2` — `Align role workflows and dashboards`.
- Les fichiers Markdown de suivi restent volontairement non suivis et ne sont pas inclus dans les commits.
- Le dernier commit regroupe les évolutions de parcours de commandes, de caisse, de dashboards et de permissions par rôle.

## Dernières évolutions fonctionnelles

### Application mobile

La dernière évolution committée a migré l’application mobile vers Expo SDK 58, React Native 0.88 et React 19.3. Elle comprend notamment :

- mise à jour de la configuration Android et des dépendances natives ;
- configuration de l’API via `EXPO_PUBLIC_API_URL` ;
- stockage sécurisé de la session avec Expo Secure Store ;
- tableau de bord mobile orienté trésorerie, avec sélection CDF/USD ;
- affichage des recettes, dépenses, solde et factures à encaisser ;
- distinction entre factures impayées, partiellement payées et payées ;
- tests Jest/React Native pour les filtres de factures.

### Trésorerie et multi-devise

Les commits précédents ont ajouté ou harmonisé :

- la gestion multi-devise ;
- les recettes du jour ;
- les sessions de caisse ;
- les sorties et versements ;
- les vues web de trésorerie et les rapports de caisse.

### Parcours commandes et rôles opérationnels

- Ajout du rôle `cashier` avec encaissement, génération de facture/reçu et transmission à la production.
- Le Caissier dispose maintenant de toutes les opérations de caisse : sorties, versements, états de besoins/BS, journal et rapports.
- Le décaissement manuel depuis le journal crée directement un bon de sortie lié à la session active.
- Le Réceptionniste suit les commandes depuis un dashboard dédié : recherche client/commande, indicateurs, parcours, relation client et clients récents.
- Le Réceptionniste ne gère plus les factures : l’onglet, les routes frontend, les routes API factures/paiements et la conversion BL → facture lui sont interdits.
- Les commandes payées sont verrouillées sur leurs données financières et client ; seule l’affectation opérateur reste modifiable.
- Une commande encaissée peut être transmise à la production même sans opérateur déjà affecté.

### Facturation et données clients

- Les sur-paiements sont bloqués dans le formulaire et côté API, y compris lors de la modification d’un paiement.
- Le nom du client ponctuel est conservé sur les factures imprimées.
- Le champ e-mail client est désormais réellement facultatif ; les valeurs vides sont normalisées en `NULL` par la migration `20261128180000_make_client_email_optional`.
- L’impression des factures n’ajoute plus automatiquement le suffixe « Utilisateur » après le nom de l’auteur.

## Modification récente de l’interface web

Le fichier `apps/frontend/src/styles.css` a été mis à jour pour rapprocher l’interface de la proposition visuelle fournie :

- onglets de navigation inactifs transparents ;
- texte et icônes des onglets inactifs atténués ;
- onglet actif avec fond bleu doux ;
- barre d’accent à gauche sur l’onglet actif ;
- badges de notifications rouges et indicateur vert de caisse conservés comme éléments prioritaires ;
- prise en compte du même langage visuel dans les thèmes sombre et clair ;
- meilleure organisation du CSS et adaptations pour les petits écrans.

La logique de navigation, les permissions par rôle et les compteurs de factures, commandes et demandes de besoins n’ont pas été modifiés.

## Fonctionnalités web actuellement présentes

- Tableau de bord et activité récente.
- Factures et paiements.
- Clients.
- Pro forma.
- Bons de livraison.
- Commandes.
- Journal d’audit.
- Sorties de caisse.
- Versements.
- États de besoins.
- Caisse et sessions ouvertes/fermées.
- Rapports de caisse.
- Utilisateurs et paramètres de l’espace de travail.
- Thèmes sombre et clair.
- Navigation responsive et mode sidebar réduit.

## Commandes utiles

Depuis la racine du dépôt :

```bash
npm install
npm run dev
npm run dev:backend
npm run dev:frontend
npm run dev:mobile
npm run build
npm run test
npm run lint
npm run db:generate
npm run db:migrate
npm run db:seed
```

## Vérifications

Le build actuel du backend et du frontend a réussi après la mise à jour de `styles.css`. Vite signale seulement que le bundle JavaScript principal dépasse 500 kB après minification.

Le lint frontend affiche actuellement `Frontend lint: not configured yet`. Le backend utilise `node --check` pour son contrôle de syntaxe.

## Prochaines vérifications recommandées

1. Tester manuellement les parcours complets Réceptionniste → Caissier → Production → Livraison.
2. Vérifier les droits du Caissier sur chaque opération de caisse et l’absence d’accès aux factures pour le Réceptionniste.
3. Créer un second Bureau et vérifier l’isolation réelle des données et des compteurs.
4. Tester l’affectation et le changement de Bureau pour plusieurs utilisateurs.
5. Vérifier la navigation en thème sombre et clair, ainsi que les dashboards et menus d’actions.
6. Prévoir le redémarrage/rebuild du backend après toute évolution des routes ou migrations en environnement Docker.

## Prochain chantier structurant

Le passage du mono-espace au multi-espace est formalisé dans [PLAN_MULTI_ESPACE.md](./PLAN_MULTI_ESPACE.md). Le plan couvre la migration Prisma, l’isolation backend, les rôles par espace, le sélecteur web/mobile et la stratégie de migration des données historiques.

### Première tranche implémentée — multi-Bureau

- Ajout des modèles Prisma `Organization`, `Workspace` et `WorkspaceMembership`.
- Création du Bureau historique `bureau_main` et de l’organisation principale dans la migration.
- Création automatique d’une adhésion pour les utilisateurs existants.
- Ajout de `GET /api/workspaces` pour lister les Bureaux accessibles à l’utilisateur connecté.
- Retour des Bureaux accessibles dans la réponse d’authentification.
- Ajout de l’en-tête CORS `X-Workspace-Id` pour préparer le contexte de Bureau.
- Correction du mode client ponctuel pour les factures et commandes : aucun client CRM n’est créé ; les informations sont conservées dans un instantané du document.
- Ajout de `workspaceId` aux données opérationnelles et aux compteurs, avec migration historique vers `bureau_main`.
- Filtrage backend par Bureau pour les clients, factures, commandes, pro forma, bons de livraison, paiements, caisse, besoins, paramètres et journal d’audit.
- Sécurisation du Bureau courant par adhésion active ; le rôle de l’adhésion est utilisé pour les autorisations.
- Ajout du sélecteur de Bureau dans l’interface web et de l’affectation de Bureaux dans la gestion des utilisateurs.
- Ajout du contexte de Bureau dans l’application mobile, avec en-tête `X-Workspace-Id`, mémorisation du Bureau actif et sélecteur pour les utilisateurs multi-Bureaux.
- Ajout de `POST /api/workspaces` pour créer un Bureau et y rattacher automatiquement l’administrateur créateur.
- Extension de la règle client ponctuel aux pro forma et reçus, sans création de fiche CRM.
- Extension de la règle client ponctuel aux bons de livraison, avec propagation de l’instantané lors de la conversion en facture.
- Correction de la création d’un bon de livraison depuis une commande ponctuelle : le nom et les coordonnées du client sont maintenant propagés comme instantané lorsque la commande n’a pas de `clientId` CRM.
- Usage monétaire limité à `CDF` et `USD` pour les nouvelles saisies, avec conservation des anciennes opérations historiques dans leur devise d’origine.
- Contrôles anti-références croisées entre Bureaux pour les clients, commandes, pro forma, bons de livraison et documents liés.
- Migration de nettoyage des anciennes fiches artificielles de clients ponctuels : leurs informations sont conservées dans les instantanés, puis les fiches CRM sont supprimées.

Les 44 migrations sont présentes dans le projet et la migration du champ e-mail client a été vérifiée via le conteneur backend Docker : `prisma migrate deploy` ne signale aucune migration en attente. Les tests backend/frontend, le build et le contrôle de syntaxe passent. Les données historiques sont rattachées à `bureau_main` et les anciennes fiches ponctuelles ne remontent plus dans le CRM. La base Neon de production n’a pas été modifiée ; son application devra être précédée d’une sauvegarde et d’une vérification d’isolation entre deux Bureaux.

