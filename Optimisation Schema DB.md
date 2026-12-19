# Optimisation Schema DB

## 19 décembre 2026 — Personnes et rôles en DEV

- Paramètres → Personnes et rôles. Une ligne par identifiant de personne et quatre colonnes triables. Les rôles proviennent des liens avec agents, vendeurs et acheteurs, indépendamment du nombre de recherches ou mandats.
- La fonction `person_directory` vérifie le statut SuperUser en base. Elle réunit tous les portefeuilles et ne renvoie que l’identifiant technique, le nom affiché, l’e-mail et les trois indicateurs de rôle. Les droits de consultation des fiches détaillées restent inchangés.
- Migration `supabase/dev/20261219190000_person_directory.sql`. Les tests couvrent les rôles cumulés, les recherches multiples, les accès et les deux sens de tri.

## 19 décembre 2026 — Contrôle des doublons en DEV

- Index global `personnes_nom_prenom_email_unique` sur nom, prénom et e-mail. La comparaison ignore la casse, les espaces en bordure et les espaces répétés. Les accents et les valeurs originales sont conservés.
- Seuls les triplets complets sont uniques. Les fiches incomplètes peuvent être renseignées ultérieurement. Aucune fusion automatique, aucune modification des comptes Auth.
- Au moment de créer une recherche, un vendeur ou un contact agent, `find_personne` cherche dans le portefeuille courant. La confirmation réutilise la fiche et ses coordonnées. L’annulation conserve la saisie. Une fiche agent déjà existante ne peut pas être ajoutée une deuxième fois.
- La recherche propose aussi un nom complet identique avec le même e-mail lorsque les deux champs de nom séparés manquent. Un conflit sur un triplet complet hors portefeuille empêche l’écriture, sans donner accès à la fiche.
- Les contrôles automatisés vérifient la réutilisation, l’unicité et l’isolation. Migration `20261219180000_personne_unique.sql`.

## 19 décembre 2026 — Normalisation finale de Personne en DEV

- Migration `supabase/dev/20261219111000_normalisation_personnes.sql`. Les tables agents, buyers et vendeurs perdent respectivement 7, 8 et 24 colonnes. Suppression des déclencheurs personne_prepare et personne_sync, maintien du nettoyage différé des personnes sans rôle.
- Les vues agent_forms, buyer_forms et seller_forms lisent les identités de personnes. Les écritures passent par save_agent, save_buyer et save_mandate. Les comptes Auth, les clés des rôles et les règles de visibilité des portefeuilles sont conservés.
- Les brouillons partagent les coordonnées. Après signature, les vendeurs affichés proviennent de mandate_signatures. Les profils publics utilisent seulement les champs de la fiche agent.
- La transaction compare agents, acheteurs, vendeurs et formulaires avant validation. Pour les quatre contacts dont le nom complet était vide, la vue affiche désormais le prénom et le nom de la personne.
- Tests locaux dans check-normalisation.cjs et simulation DEV avec les identités des deux agents de test. Vérification des accès publics et privés, des rôles cumulés et de la signature.
- Retour arrière coordonné nécessaire. Avant de redéployer une ancienne version de l’application, reconstituer les anciennes colonnes depuis les vues et restaurer les fonctions et déclencheurs de la migration précédente. Ne pas supprimer les personnes ni les archives.

## 19 décembre 2026 — Personne en DEV

- Migration `supabase/dev/20261219094829_personnes.sql` réservée au projet DEV. Une personne par fiche initiale (13 agents dont 4 contacts, 42 acheteurs et 3 vendeurs). Aucune fusion selon le nom ou l’adresse électronique. Les identifiants des rôles et les comptes Auth restent inchangés.
- Les trois rôles référencent `personnes` par `personne_id`. Personnes physiques et morales, sélection explicite dans le portefeuille de l’agent. Les anciennes colonnes restent synchronisées pour les clients existants. La fiche agent fait autorité pour ses coordonnées partagées.
- Les vendeurs conservent leurs données contractuelles. La première signature est archivée dans `mandate_signatures` pendant la durée de conservation du mandat. Le formulaire gère les associations séparément du contenu imprimé.
- Le contrôle de reprise compare les fiches et les formulaires dans la transaction. Les tests de `check-personnes.cjs` couvrent notamment les rôles cumulés, les homonymes, les droits et la conservation des signatures.
- En cas de retour applicatif, redéployer la version précédente de develop et conserver les relations et archives en base. Une suppression du schéma ferait perdre les associations créées depuis la migration.

## 18 décembre 2026 — Gestion partagée des critères en DEV

- [Migration](supabase/dev/20261218211934_shared_criteria_management.sql). Tous les SuperUsers peuvent modifier les critères personnalisés, quel que soit leur créateur. La colonne `created_by` conserve l’auteur initial. Les agents ordinaires gardent leurs droits de lecture et les protections des formats et des valeurs privées restent en place.

## 18 décembre 2026 — Visibilité des filtres en DEV

- [Migration](supabase/dev/20261218211320_search_visibility.sql). Dans Gestion des critères, les SuperUsers peuvent masquer puis réafficher chaque filtre du catalogue et des minisites. La case est cochée par défaut. Les bornes de prix et de superficie sont regroupées par critère.
- La fonction `set_search_visible` ne modifie que `criteres.search_visible`. Les valeurs publiques, les préférences acheteurs, le matching et les pondérations sont conservés. Une définition privée ne peut pas être rendue publique depuis cette liste.

## 18 décembre 2026 — Pondérations du matching en DEV

- [Migration](supabase/dev/20261218205244_matching_weights.sql) et [tests](supabase/dev/check-weights.cjs). La colonne `criteres.match_weight` reprend le type (20), le budget (30), le district (10), le concelho (10), la freguesia (5), les chambres (15) et la superficie (10). Les quatre nouvelles définitions de budget et de localisation utilisent les champs existants.
- Dans Paramètres → Gestion des critères, les SuperUsers répartissent 100 points entiers. Le budget pair conserve un demi-score en cas de tolérance. Le seuil de 60 et les comparaisons restent identiques. Une écriture concurrente périmée est refusée.
- Un critère personnalisé actif vaut zéro au départ. Si l’acheteur le demande, sa satisfaction rapporte les points configurés et un échec exclut le bien, même à zéro point. « Pas important » efface la préférence. Le poids absent est exclu du total applicable et le score est ramené sur 100, arrondi à l’entier le plus proche. Si aucun point ne s’applique, le score est nul. Remettre le poids à zéro avant de désactiver le critère.
- Le prochain calcul manuel utilise les nouveaux poids. L’enregistrement ne relance aucun calcul ni envoi. Pour restaurer le barème historique, choisir « Barème initial » puis enregistrer.

## 18 décembre 2026 — Administration et nouvelles images en DEV

- [Migration](supabase/dev/20261218202112_superuser_directory.sql). Le statut SuperUser conditionne la gestion des critères dans Paramètres et les écritures via `save_criterion`. Les autres agents continuent à utiliser le catalogue. Chaque créateur SuperUser conserve la gestion de ses critères.
- L’annuaire du tableau de bord utilise `agency_directory`. La base vérifie le compte connecté, limite les résultats aux noms et conserve la confidentialité des contacts privés. Les agents sans agence sont regroupés séparément.
- Les nouvelles images des biens, des annonces importées, des dossiers et des profils sont limitées à 1280 × 720 ou 720 × 1280 avant stockage, sans agrandissement. Les PDF et les images existantes sont conservés. Aucun traitement en masse.

## 18 décembre 2026 — SuperUsers et récupération des comptes en DEV

[Migration](supabase/dev/20261218145353_agent_mail_dev.sql) · [Droits](supabase/dev/check-mail-db.cjs) · [Tests des envois](supabase/dev/check-mail-routes.cjs)

- `agents.superuser` est un booléen à NON par défaut. Les deux comptes confirmés désignés sont à OUI, les sept autres comptes et les quatre contacts privés à NON. Le statut est visible en lecture seule sur le profil DEV. Il n’élargit aucun droit sur les dossiers.
- Les invitations, contacts, évaluations, résumés des nouveaux matchs et réinitialisations utilisent un filtre serveur. En DEV, seul un compte SuperUser dont Supabase Auth confirme l’adresse est admissible. L’adresse de contact éditable ne permet pas de rediriger le courrier de récupération. Le hook PostgreSQL `dev_block_auth_mail` neutralise les envois directs d’Auth. Les e-mails DEV portent la mention `[DEV]` et utilisent l’expéditeur `invitation@e-mo-tec.com`.
- L’écran de connexion permet de demander un lien temporaire à usage unique. La réponse ne distingue pas un compte inconnu, non autorisé ou déjà sollicité. Le lien ouvre une page à double saisie. Seule la validation du nouveau mot de passe consomme le lien. L’envoi seul ne modifie aucun mot de passe.
- Tests en base isolée et avec doubles HTTP pour les rôles, les limites d’envoi, la séparation DEV/PROD, le refus des destinataires multiples et les liens invalides ou réutilisés. Aucune migration ni publication en production.
- Après deux refus HTTP 403 du compte de test sans domaine vérifié, la Preview `develop` hérite de la clé Resend partagée. Seule la surcharge vide de cette branche a été retirée. Le code ignore les variables de test Resend. Le contrôle de la branche, de la base DEV et du jeton de la fonction Edge précède tout envoi.
- Pour couper les envois ou reconstruire une version antérieure, rétablir une surcharge vide de `RESEND_API_KEY` sur Preview `develop` et redéployer. Conserver la colonne, les permissions et le hook DEV. Le code `74ee7dc` ne propose pas de récupération des comptes.

## 18 décembre 2026 — Intervenants des mandats et transactions, DEV uniquement

[Migration](supabase/dev/20261218_transactions.sql) · [Tests de reprise et de droits](supabase/dev/check-transactions.cjs)

- Les colonnes facultatives `consultant_agent_id` et `angariador_agent_id` de `property_mandates` référencent `agents.id`. L'agent responsable du dossier reste `agent_id`. Le texte du contrat, le NIF et les pièces restent indépendants des changements de l'annuaire. La saisie libre reste possible.
- Sur 12 mandats, 10 consultants ont été rattachés au responsable du dossier par correspondance unique du nom, et 10 Angariadores par correspondance unique du nom et du téléphone. Deux mandats sans identification suffisante restent sans lien. Contrôle avant/après des colonnes historiques, vendeurs, agents, biens, acheteurs, documents et rapprochements sans écart.
- `transactions` rattache une vente à un mandat et à un acheteur. Le bien reste celui du mandat. Le responsable du mandat peut choisir un de ses acheteurs ou la référence d'un acheteur d'un confrère ayant une correspondance active sur le bien. Les coordonnées de ce dernier restent privées.
- `transactions_agents` mémorise les rôles, les agents, les agences et les parts de commission. La fonction `save_transaction` enregistre les deux tables ensemble, recalcule les montants par différence des cumuls arrondis au centime et refuse les données périmées, les doublons de rôle pour une même personne et les répartitions supérieures à 100 %.
- Une vente finalisée exige un bien rattaché, une date, un prix positif, un acheteur et au moins un intervenant. La commission doit être intégralement répartie si elle est positive. Une seule vente finalisée par mandat. Les états finalisé et annulé sont en lecture seule. La publication du bien reste gérée séparément.
- Dans le tableau de bord, Transactions regroupe les ventes de l'agent et ses participations. Le responsable gère le dossier. Un autre agent désigné peut consulter le résumé et ses propres lignes uniquement. Aucun accès anonyme, aucune écriture directe des agents sur ces deux tables.
- En cas de retour à la version `6b10b39`, conserver les deux tables et les liens. Les appels historiques de `save_mandate` restent compatibles. L'ancien écran ne sait pas présenter une transaction ni signaler correctement le refus de supprimer un dossier lié. Éviter les suppressions de dossiers depuis cette ancienne version.

## 17 décembre 2026 — Matching manuel en DEV

[Migration DEV](supabase/dev/20261217_matching_manuel.sql) · [Contrôles SQL](supabase/dev/check-manual-matching.cjs) · [Contrôles de la route](supabase/dev/check-match-route.cjs)

- Dans le tableau de bord, « Lancer le matching » actualise les couples impliquant au moins un bien ou un acheteur de l'agent connecté. L'onglet Matchs affiche le bilan et la liste. La session Supabase DEV est requise. L'exécution planifiée, la route de diagnostic et les e-mails restent désactivés.
- Seule la base DEV compare les critères des différents agents. La fonction `run_dev_matching()` déduit le compte de la session et renvoie des compteurs. Les permissions existantes sur les informations des acheteurs et des biens confidentiels restent applicables.
- Le seuil reste fixé à 60/100. La clé unique acheteur-bien empêche les doublons. Une relance actualise les scores concernés et masque les rapprochements obsolètes via `matches.dev_active`. Si le couple correspond à nouveau, il retrouve son état antérieur. Les agents peuvent modifier le statut de leurs matchs. Les nouveaux rapprochements gardent `notified_at` vide.
- La migration a conservé les 85 lignes historiques et leurs dates de notification. La simulation de contrôle a comparé 504 couples en DEV avant les tests fonctionnels, sans différence de score. Les tests isolés vérifient également les critères personnalisés, la confidentialité, le seuil, les relances et la conservation des statuts.
- Pour revenir au comportement précédent, rétablir le code `55292b8` et révoquer le droit d'exécution des deux fonctions `run_dev_matching()` pour le rôle `authenticated`. Conserver les lignes de résultats. L'ancien écran ignore la colonne de visibilité et peut afficher les rapprochements masqués.

## 17 décembre 2026 — Critères des biens et des acheteurs en DEV

[Migration](supabase/dev/20261217_criteres.sql) · [Droits et sauvegarde des fiches](supabase/dev/check-criteria.cjs) · [Recherche et scores](supabase/dev/check-matching.cjs)

- Le catalogue commun comprend `categories_criteres`, `criteres` et `criteres_options`. Un agent peut ajouter ses propres définitions dans Paramètres → Gestion des critères. Les agents partagent les définitions. Seul le créateur peut modifier les siennes. Le format reste stable et les choix existants sont conservés. Une définition privée déjà renseignée sur un bien ne peut pas devenir publique.
- Les huit attributs physiques de chaque bien passent dans `biens_criteres`. Les quatre préférences historiques des acheteurs passent dans `acheteurs_criteres`. Les valeurs sont identifiées par la fiche et le code du critère. Une absence de valeur, un zéro et la réponse « Non » restent distincts. La superficie de référence est la surface brute privative ou, à défaut, la surface utile. Le terrain reste séparé.
- Les vues `property_forms` et `buyer_forms` reconstruisent les fiches avec les droits de l'appelant. Les RPC `save_property` et `save_buyer` enregistrent chaque fiche et ses valeurs dans la même transaction. Le catalogue et les deux minisites utilisent les mêmes filtres. Un changement de type conserve les valeurs masquées. Les importations et les mandats continuent d'utiliser la fiche reconstituée.
- Le matching conserve le barème sur 100 et le seuil de 60. Un critère personnalisé activé pour le matching et renseigné par l'acheteur doit correspondre. Les bornes sont inclusives, un choix multiple requiert toutes les options cochées, le texte recherche une sous-chaîne sans distinction de casse. Le diagnostic ne supprime plus de rapprochements. L'historique déjà enregistré est conservé. Lors de cette première étape, le calcul et l'envoi étaient désactivés en DEV.
- La migration compare chaque fiche avant validation et garde les valeurs initiales hors de l'API dans `criteria_private.original_properties` et `criteria_private.original_buyers`. Les comptes Auth, les mandats, les vendeurs, les documents et les rapprochements n'ont aucune transformation à subir.

### Contrôles sur DEV

- Migration appliquée et version `8b981a9` testée sur l'URL Vercel de develop avec les deux agents de test. Création et renommage d'un critère, saisie d'un appartement de 87,5 m² avec zéro chambre et d'une recherche de 87,5 à 88 m². Données conservées après rechargement. Le deuxième agent peut exploiter le critère sans le modifier.
- En navigation déconnectée, la valeur « Oui » isole le bien fictif, « Non » ne sélectionne aucun des biens sans réponse. Vérification du détail, des deux minisites et de la remise à zéro des filtres.
- Calcul hors ligne avec le code du moteur et les champs utiles de DEV. Les 451 scores des 41 acheteurs face aux 11 biens actifs sont identiques à la simulation précédant la migration. Pour le couple fictif, le score passe de 100 à 0 si le critère demandé n'est pas satisfait. Aucun courriel envoyé.
- Après retrait des seules fiches d'essai, les empreintes des 12 biens, 41 acheteurs, 85 rapprochements enregistrés, 11 mandats, 3 vendeurs et 20 documents sont identiques aux empreintes initiales. Le catalogue contient 9 définitions de base. Les tables de valeurs comptent 55 lignes pour les biens et 101 pour les acheteurs.

### Retour arrière

En cas d'échec de la migration, annuler la transaction. Après validation, conserver une sauvegarde fraîche des cinq tables puis rétablir les huit et quatre colonnes avec leurs types et contraintes initiaux à partir des vues courantes avant de rétablir le code `e5c8f06`. Restaurer le droit d'insertion de l'agent sur les biens. Les copies initiales servent à contrôler la reprise et ne reflètent pas les écritures ultérieures. Conserver les tables personnalisées pour éviter toute perte de données. Le code précédent seul ne suffit pas.

## 17 décembre 2026 — Vendeurs des mandats, DEV uniquement

[Migration SQL](supabase/dev/20261217_vendeurs.sql) · [Tests](supabase/dev/check-vendeurs.cjs)

- Chaque fiche de `vendeurs` correspond à une position dans un mandat et à un type de vendeur. La clé étrangère composée de `mandate_id` et `agent_id` empêche le rattachement au mandat d'un autre agent. La suppression du mandat supprime ses fiches. Aucun rapprochement automatique entre contrats sur la base du nom ou du NIF.
- Les données personnelles, les droits de propriété et les informations de société ont quitté la colonne `owners` et les clés `data.owners`, `data.empresa`, `data.ownerKind`. Les valeurs de l'autre onglet restent disponibles si l'agent change de type de vendeur. Le représentant reste structuré en JSON dans la fiche société. Les corrections HTML et le compte rendu de lecture restent des éléments du dossier.
- La vue `mandate_forms` reconstitue le formulaire en appliquant les droits de l'appelant. `save_mandate` enregistre mandat et vendeurs dans une transaction. `edit_mandate_print` modifie uniquement le texte corrigé. Les liens aux biens et documents sont inchangés.
- Reconstitution exacte des 11 mandats DEV avec leurs synthèses et contrôle des 20 documents. Trois vendeurs renseignés sur deux mandats. Les neuf formulaires individuels vides restent modifiables sans créer de fiches fictives.
- Retour arrière avant réinstallation de l'ancien code : sauvegarder les données récentes, réintégrer les données de la vue dans les mandats et recalculer la synthèse `owners` depuis les vendeurs actifs. Vérifier la concordance avant de retirer la vue, les fonctions et la table. Ne pas redéployer l'ancien éditeur seul.

## 16 décembre 2026 — Suppression de profiles sur DEV

[Migration des acquéreurs](supabase/dev/20261216_buyers_agents.sql) appliquée sur Supabase `dev` uniquement. La branche Git est `develop`.

- Les quatre lignes de `profiles` ont été sauvegardées en JSON chiffré avec Windows DPAPI hors du dépôt. La transaction vérifie l'empreinte de la sauvegarde et la correspondance des comptes avant suppression. Les deux biographies des comptes de démonstration ont été complétées. Deux biographies et une mention de réseau divergentes restent dans la sauvegarde, avec priorité aux valeurs déjà publiées dans `agents`.
- `buyers.agent_id` est obligatoire et référence `agents.account_id`. Un contact privé ne peut pas posséder d'acquéreur. Réaffecter les acquéreurs avant de supprimer un compte. Le formulaire fixe le propriétaire à la création et le vérifie à la modification.
- Sur DEV, les 41 acquéreurs et les 85 rapprochements ont conservé leurs données et relations. Les neuf comptes ont réussi les essais SQL de création, lecture, modification, suppression et isolation en transaction annulée. Les tests en mémoire couvrent aussi un nouveau compte, le refus d'une sauvegarde absente et la réaffectation.
- Pour revenir à l'ancien schéma, recréer la table et ses règles depuis le snapshot, restaurer les quatre lignes sauvegardées et compléter les profils de tous les autres comptes avant de rétablir l'ancienne clé. La version précédente du site fonctionne avec la nouvelle relation.

## 16 décembre 2026 — Fusion des agents et des collègues

Migration appliquée sur Supabase `dev` (`zumzvmeewcdsihecwuck`). Code sur Git `develop`. Production et branche `main` inchangées.

[Migration SQL](supabase/dev/20261216_agents_agences.sql) · [Test en mémoire](supabase/dev/check-seed.cjs)

### Modèle retenu

- `agents` contient 7 comptes et 3 contacts privés. Les UUID sont conservés. Un compte a `owner_id IS NULL` et un `account_id` calculé égal à son UUID Auth. Un contact a un propriétaire et aucun compte Auth. Deux fiches ayant le même courriel restent distinctes.
- `colleagues` est une vue modifiable qui applique les droits de l'appelant. Elle expose les 15 champs historiques et traduit `owner_id` en `agent_id`. La migration compare toutes les valeurs dans les deux sens avant de supprimer l'ancienne table.
- Biens, documents, mandats et les deux rôles de chaque rapprochement référencent `agents.account_id`. Un contact ne peut donc pas devenir leur titulaire. La suppression d'un bien détache sa fiche contact. Le lien existant de `buyers` vers `profiles` reste inchangé.
- `agences_immo` contient 3 agences. Chaque compte possède son répertoire pour préserver la confidentialité. Le même nom peut exister chez deux propriétaires. La recherche ignore la casse et les espaces de début et de fin.
- `agents.agency_id` est facultatif. Le déclencheur `link_agent_agency` relie le libellé saisi à une agence ou la crée. Le champ `agency` conserve le texte original pour les exports. Vider le champ détache la fiche. Supprimer une agence met la référence à NULL. Les 7 comptes restent sans agence tant qu'aucune n'est renseignée. Le réseau commercial reste indépendant.

### Application

Le tableau de bord utilise directement `agents` pour les contacts, leur édition, la suppression et le suivi des exports vCard. Le profil propose une agence facultative dont le libellé est public. Les pages publiques et les notifications de rapprochement filtrent les comptes. Les contacts et le répertoire d'agences sont privés.

### Contrôles effectués

Les empreintes MD5 des lignes JSON triées par UUID, limitées aux colonnes historiques, sont identiques avant et après sur les huit ensembles.

| Ensemble | Avant | Après |
|---|---:|---:|
| Comptes | 7 | 7 |
| Contacts | 3 | 3 |
| Biens | 11 | 11 |
| Acquéreurs | 40 | 40 |
| Rapprochements | 84 | 84 |
| Mandats | 11 | 11 |
| Documents | 20 | 20 |
| Profils | 2 | 2 |

- Sur DEV, les 84 rapprochements retrouvent les deux agents. L'API anonyme retourne 7 comptes et aucun contact. Les jointures PostgREST par rôle sont acceptées.
- Sur DEV, création, modification et suppression d'un contact en transaction annulée. Après annulation, 10 fiches et 3 agences.
- En mémoire avec PGlite 0.6.3, tests de reprise du jeu de données, droits de deux utilisateurs, agences, clés étrangères, suppressions et création de compte. Exécuter `node supabase/dev/check-seed.cjs` avec PGTEST pointant vers index.cjs si nécessaire.
- TypeScript et les 10 contrôles de configuration DEV passent. Parcours navigateur connecté, envoi d'e-mails et déploiement web non testés. Supabase indiquait déjà MIGRATIONS_FAILED pour la branche avant cette intervention. L'application de cette migration a réussi.

### Retour à l'interface précédente

La version Git `dee332c` peut utiliser la vue de compatibilité en conservant le schéma fusionné. Pour une séparation physique ultérieure, sauvegarder d'abord les données courantes, y compris les agences et liens créés depuis la fusion. Reconstituer les contacts depuis la vue et vérifier toutes les références avant de rétablir les anciennes contraintes. Le snapshot du 15 décembre ne contient aucune donnée et ne permet pas de les restaurer. Ne pas rejouer la migration sur une base déjà fusionnée.

## Tableau des agents et recherche dans les annuaires (DEV)

- Paramètres → Agents et contacts. Accès réservé aux SuperUsers dans le menu et en base via agent_relations().
- Une ligne par couple agent et vendeur distinct. Les agents sans vendeur restent visibles. Les collègues partagent la même agence renseignée. Les acheteurs sont regroupés par personne, même en cas de recherches multiples.
- Les quatre colonnes sont triables. Les listes sont triées par nom et le premier contact détermine le tri de la colonne.
- Recherche par nom, prénom ou e-mail sur les deux annuaires, sans distinction de casse ou d’accents. Aucun changement des données existantes.

## Agents et contacts — une ligne par agent (DEV)

Les vendeurs sont désormais regroupés par agent et triés par nom comme les acheteurs. Le filtre recherche dans la liste complète. Aucun changement de schéma ni de données.
