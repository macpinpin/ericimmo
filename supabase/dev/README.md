# Ericimmo en DEV

Après les deux migrations du 16 décembre, appliquer `20261217_vendeurs.sql` avant d'utiliser l'éditeur de mandats. Le test `check-seed.cjs` inclut les contrôles de `check-vendeurs.cjs`. Ne pas exécuter le jeu de données sur une copie habitée.

La branche develop part du commit 65d03b5. Les contrôles se lancent depuis la racine du dépôt sous Node 24, sans accès à Supabase.

Sur une base DEV vide, appliquer le snapshot du 15 décembre, puis `20261216_agents_agences.sql` et `20261216_buyers_agents.sql` avant le jeu de test. Pour la seconde migration, sauvegarder le résultat de `select coalesce(jsonb_agg(to_jsonb(p) order by id)::text,'[]') from public.profiles p` en UTF-8. Vérifier la copie et définir `ericimmo.profiles_backup_md5` dans la même session avec le MD5 du texte sauvegardé sans saut de ligne. La branche DEV actuelle est déjà migrée. Ne pas y rejouer le seed.

- `node supabase/dev/check-env.cjs` teste le chargement de next.config.ts dans des processus distincts.
- `node supabase/dev/check-seed.cjs` utilise PGlite 0.6.3 en mémoire. Installer cette dépendance séparément ou définir PGTEST avec le chemin absolu de son point d'entrée index.cjs. Le test simule Auth et Storage, charge le schéma, vérifie le refus sans cible puis applique deux fois le jeu de données. Il ne valide ni les droits réels des utilisateurs ni le stockage. Le PDF est une référence fictive.

## Paramètres

Le fichier local .env.development.local est ignoré par Git. Il reste dans ce dossier en cas de changement de branche. Un démarrage de l'application peut utiliser des ressources distantes. Pour Vercel, cibler exclusivement Preview sur develop et conserver les variables partagées intactes.

| Variable | Valeur |
| --- | --- |
| NEXT_PUBLIC_APP_ENV | dev |
| NEXT_PUBLIC_SUPABASE_URL | https://zumzvmeewcdsihecwuck.supabase.co |
| NEXT_PUBLIC_SUPABASE_ANON_KEY | clé publique du projet DEV |
| NEXT_PUBLIC_SITE_URL | https://test.e-mo-tec.com (http://localhost:3000 en local) |
| RESEND_API_KEY | clé partagée héritée sur Preview develop, vide en local |
| CRON_SECRET, SUPABASE_SERVICE_ROLE_KEY | chacune vide, sans héritage |
| ANTHROPIC_API_KEY | vide sauf si l'import d'annonces utilise explicitement le compte partagé |
| DEV_IMPORT_LISTING_AI | `shared` ou `dedicated`, uniquement sur Preview develop ; vide pour désactiver |
| DEV_IMPORT_ANTHROPIC_API_KEY | clé dédiée DEV uniquement si le mode `dedicated` est choisi |

Le matching DEV reste manuel. Les inscriptions, les autres routes IA, le cron et le renvoi des confirmations d'inscription restent désactivés. Les règles de messagerie du 18 décembre s'appliquent aux contacts, invitations, nouvelles correspondances et récupérations de compte.

## Import d'annonces en DEV

- Activer uniquement sur Preview develop : `DEV_IMPORT_LISTING_AI=shared` pour le compte Anthropic partagé (la surcharge vide `ANTHROPIC_API_KEY` de develop doit alors être retirée), ou `dedicated` avec `DEV_IMPORT_ANTHROPIC_API_KEY` et la surcharge `ANTHROPIC_API_KEY` toujours vide. Ne modifier aucune variable PROD. Les appels IA sont facturés sur le compte de la clé sélectionnée.
- Sur develop, la lecture structurée des annonces en français de www.idealista.com fonctionne sans clé IA, par lien ou par copie du texte et des URL des photos (40 maximum). En modification, vérifier les critères avant enregistrement.
- L'API vérifie la session DEV avant de lire l'annonce. Le stockage des photos utilise la clé publique DEV et le jeton de l'agent, sans clé administrateur. Les autres routes IA restent désactivées.
- Pour suspendre l'import IA, remettre `ANTHROPIC_API_KEY` et `DEV_IMPORT_ANTHROPIC_API_KEY` à vide sur develop, retirer `DEV_IMPORT_LISTING_AI`, puis redéployer la Preview. Vérifier via `node supabase/dev/check-env.cjs` et `node supabase/dev/check-import-listing.cjs`.

## E-mails et récupération du mot de passe

- Appliquer une seule fois `20261218145353_agent_mail_dev.sql` après les migrations des mandats et du matching. Vérifier la référence du projet puis fournir dans la session `ericimmo.criteria_target` et `ericimmo.mail_accounts` (les deux adresses de connexion confirmées, en minuscules, séparées par une virgule sans espaces). Les adresses de déploiement et les secrets restent hors du dépôt.
- Activer le hook PostgreSQL Send Email sur `public.dev_block_auth_mail` dans Supabase DEV. Il n’expédie aucun message. Le serveur passe par la fonction Edge `dev-agent-mail` du dossier `agent-mail`, qui vérifie son propre jeton Bearer, utilise les clés natives du projet DEV, contrôle le destinataire et génère les liens de récupération. Le serveur Vercel ne reçoit aucune clé administrateur Supabase DEV.
- Définir `DEV_MAIL_GATEWAY_TOKEN` uniquement sur Preview develop. Ce jeton est une valeur aléatoire de 32 octets encodée en hexadécimal. Seule son empreinte SHA-256 est déployée dans la fonction Edge avec authentification personnalisée. Pour une rotation, mettre à jour l’empreinte et la fonction.
- Le serveur utilise `RESEND_API_KEY` pour envoyer depuis le domaine vérifié de production. Les variables de test `DEV_RESEND_API_KEY` et `DEV_RESEND_TEST_TO` sont ignorées. La clé partagée est acceptée en DEV uniquement pour Preview develop avec le jeton de la fonction Edge et la base DEV. Le contrôle des destinataires reste obligatoire, y compris pour les réinitialisations. Pour suspendre les envois, surcharger `RESEND_API_KEY` avec une valeur vide sur Preview develop et redéployer.
- Le lien DEV cible l’alias stable Vercel de develop, protégé par Vercel. Il vaut mieux ouvrir la Preview dans le navigateur avant de suivre le lien. Le fragment de récupération est retiré de la barre d’adresse. Après actualisation, rouvrir le lien du message. Le délai entre demandes pour un même compte est de 90 secondes.
- Le filtre de récupération est réservé au rôle serveur. Un passage futur en production nécessitera une migration adaptée pour la colonne, les droits et la fonction `reserve_agent_mail`. Ne pas y installer le hook de blocage, la fonction Edge ni le matching de DEV. Le code PROD conserve son expéditeur et accepte les agents sans distinction de statut.
- Exécuter `node supabase/dev/check-mail-routes.cjs` hors ligne et `node supabase/dev/check-seed.cjs` avec PGTEST pour les permissions et la reprise.

## Activation distante en attente

1. Vérifier les coûts et les automatisations avant la création distante de develop, y compris les builds automatiques. Ne publier que la version protégée.
2. Configurer les variables de branche puis vérifier la cible DEV avant de lancer une Preview. Conserver la protection Vercel.
3. Sur DEV uniquement, créer deux comptes de test confirmés sans envoi de mail, vendeur@example.invalid et acheteur@example.invalid. Vérifier les agents générés et la destination réelle de la connexion. Le paramètre de session ericimmo.seed_target doit correspondre à la référence DEV. Ce verrou déclaratif ne vérifie pas le serveur. Charger seed.sql hors migrations et vérifier les accès avec chaque compte.
4. Associer uniquement test.e-mo-tec.com à la Preview develop. Confirmer la cible CNAME auprès de Vercel avant de créer l'entrée test chez OVH. Vérifier TLS, accès des testeurs, redirections Auth DEV et requêtes réseau vers DEV. Ne modifier ni le domaine racine ni la production.

## Critères des biens

Le jeu historique de test s'installe avant la migration des critères. En base isolée, après la séparation des vendeurs, vérifier que la cible est DEV, définir `set ericimmo.criteria_target='zumzvmeewcdsihecwuck'` dans la même session, puis appliquer une seule fois `20261217_criteres.sql`. Cette migration est coordonnée avec les écrans de la branche develop. Les contrôles de rôles et de transaction sont inclus dans `check-seed.cjs`. Exécuter également `node supabase/dev/check-matching.cjs` pour les filtres et la notation hors ligne.

## Matching manuel en DEV

Après les critères, appliquer une seule fois `20261217_matching_manuel.sql` avec la même vérification de cible. Le bouton « Lancer le matching » envoie la session de l'agent à `POST /api/match/run`. Le serveur vérifie cette session auprès du projet DEV, puis appelle `run_dev_matching()` avec les droits de cet agent. Aucun secret serveur supplémentaire n'est requis. La fonction est propre à DEV. Elle renvoie uniquement des compteurs.

Le calcul concerne les biens actifs et les acheteurs, pour les couples dont l'agent connecté gère au moins une des deux fiches. Les résultats se consultent dans Matchs → Tous. Les annonces confidentielles participent au calcul et conservent leurs restrictions de lecture. Une relance ne crée pas de doublon. Elle masque les correspondances devenues obsolètes et conserve les statuts existants.

Le diagnostic public et le calcul planifié restent bloqués en DEV. Depuis le 18 décembre, le calcul renvoie au serveur les identifiants distincts des agents ayant de nouveaux rapprochements. L’application tente un résumé par SuperUser concerné, sans les données des dossiers. Elle ne modifie pas le champ historique `notified_at` et ne renvoie au navigateur que les compteurs. Conserver les protections de `next.config.ts`.

Tests hors ligne depuis la racine du dépôt sous Node 24, avec PGlite pour la suite de base de données.

- `node supabase/dev/check-env.cjs`
- `node supabase/dev/check-match-route.cjs`
- `node supabase/dev/check-matching.cjs`
- `node supabase/dev/check-seed.cjs` inclut les contrôles de parité du calcul SQL avec `computeScore` et les tests d'isolation. Relancer ces contrôles lors de toute évolution du barème ou des critères.

## Ventes et intervenants

La migration DEV `20261218_transactions.sql` vient après le matching manuel et requiert le même contrôle de cible. Elle est déjà appliquée à la branche DEV. Les tests de `check-transactions.cjs` sont exécutés dans la base jetable de `check-seed.cjs`. Aucun compte distant ni message sortant ne sont nécessaires pour ces tests.

L'onglet Transactions du dossier sert à enregistrer une vente. Le tableau de bord réunit les dossiers et participations accessibles à l'agent. La personne qui finalise vérifie les intervenants, les agences et les parts avant confirmation. La mise en vente ou le passage au statut vendu restent pilotés dans l'onglet Annonce.

## Campagne de non-régression DEV

Exécuter depuis la racine du dépôt avec Node 24, après `npm ci`. Pour les tests PostgreSQL en mémoire, installer `npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3` ou définir `PGTEST` avec le chemin absolu de son fichier `index.cjs`.

- `npm run test:dev` lance les neuf suites locales. Les tests de migration chargent les données fictives en mémoire. Les fournisseurs d'e-mails, les liens de récupération, l'import d'annonces et le navigateur de redimensionnement sont simulés. Le contrôle ESLint porte sur les quatre pages publiques modifiées et le hook de langue.
- `npm run test:dev -- --api` ajoute les contrôles REST sur DEV. Utiliser la configuration publique DEV de `.env.development.local`. Les variables facultatives `DEV_TEST_VENDEUR_PASSWORD` et `DEV_TEST_ACHETEUR_PASSWORD` permettent aussi une connexion Auth et une déconnexion de la session de test uniquement. Sans elles, la suite indique SKIP pour chaque connexion. Ne jamais enregistrer les secrets dans Git.
- Pour les dix scénarios réels, lancer **tout** le fichier `supabase/dev/regression-dev.sql` dans le connecteur Supabase du projet DEV `zumzvmeewcdsihecwuck`. Variante automatisée si un jeton de gestion est déjà disponible dans `SUPABASE_ACCESS_TOKEN`, utiliser `npm run test:dev -- --api --sql`. La cible est fixe. Le seul résultat valide comporte les lignes 1 à 10. Un message d’erreur, une expiration ou une ligne manquante invalide cette exécution.
- Le scénario vérifie la migration et l’empreinte des deux comptes, puis applique leurs droits via le rôle PostgreSQL authenticated et le sujet JWT local. Il couvre les accès anonymes, les contacts, les deux SuperUsers, les critères, les annonces, le matching, les mandats et les commissions. Les écritures sont temporaires et la transaction finit par ROLLBACK. Ne pas exécuter des fragments. En cas d’erreur dans une session SQL persistante, exécuter ROLLBACK avant de la réutiliser.
- Le test de photo utilise une URL fictive. Le contrôle d’impression vérifie le contenu enregistré. Le marquage de synchronisation des contacts ne modifie aucun carnet externe. Le parcours SQL ne valide pas les mots de passe, les clics dans un navigateur, la livraison réelle des mails ou les fichiers du stockage distant.
