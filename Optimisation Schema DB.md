# Optimisation Schema DB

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
