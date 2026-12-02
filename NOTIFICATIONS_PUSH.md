# Notifications push mobiles

## État actuel

Le mobile utilise Expo Push Service pour les notifications distantes :

1. l’application demande la permission sur un appareil physique ;
2. elle obtient un `ExpoPushToken` avec le `projectId` EAS configuré dans `app.json` ;
3. elle enregistre ce token auprès de `POST /api/push-tokens` ;
4. le backend envoie les notifications de commandes à Expo Push Service ;
5. les tokens invalides sont désactivés automatiquement.

L’enregistrement est automatique après la connexion. Le bouton Notifications des réglages permet de réessayer après une autorisation refusée ou différée. Une notification ouverte depuis une application fermée redirige vers la commande concernée.

## Prérequis secrets

Les fichiers suivants ne doivent pas être commités :

- `apps/mobile/google-services.json` : fichier Firebase Android du même projet que le projet EAS `11c6a5bd-77eb-45f5-b6c8-e771e82a2953` ;
- credentials Android FCM et credentials iOS/APNs gérés par EAS ;
- toute clé privée Firebase Admin/FCM.

Le fichier `google-services.json` est référencé par `apps/mobile/app.json` et ignoré par `.gitignore`. Sans lui, un build Android natif peut être généré mais les notifications Android ne seront pas correctement configurées.

## Configuration EAS

Depuis `apps/mobile/`, après connexion au compte Expo propriétaire du projet :

```bash
eas project:info
eas credentials -p android
eas credentials -p ios
```

Pour Android, importer le fichier Firebase dans les credentials EAS ou l’utiliser lors du build conformément à la configuration du projet. Pour iOS, créer ou vérifier les credentials Push Notifications/APNs dans EAS.

Les variables d’environnement de build doivent aussi contenir l’URL publique de l’API :

```bash
eas env:create --name EXPO_PUBLIC_API_URL --value https://api.example.com --environment production --visibility plaintext
```

Utiliser l’URL réelle de l’API de l’organisation, jamais une URL `localhost` dans un build installé sur un téléphone.

## Tests de validation

Les notifications push distantes nécessitent un appareil physique et un build development/preview ou production. Expo Go ne suffit pas pour valider les credentials FCM/APNs.

1. Installer le build sur deux appareils ou comptes de test.
2. Se connecter avec un opérateur et un gestionnaire du même Bureau.
3. Vérifier que le token est créé dans `PushToken`.
4. Affecter une commande et vérifier la notification de l’opérateur.
5. Démarrer, bloquer, reprendre ou terminer la commande et vérifier la notification du gestionnaire.
6. Toucher la notification et vérifier l’ouverture du détail de la commande.
7. Désinstaller/réinstaller l’application et vérifier que l’ancien token est désactivé ou remplacé.

Les notifications locales de badge continuent de fonctionner indépendamment des credentials FCM/APNs.
