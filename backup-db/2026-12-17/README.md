# EricImmo — point de retour du 17 décembre 2026

Relevé de PROD à 19 h 35 (Bruxelles), soit 18 h 35 UTC. Le [code de référence](https://github.com/macpinpin/ericimmo/commit/e5867c3af3c7528a73e3f7fb659805aab12da1b3) correspond à la branche main à cette date.

## Contenu

Le [schéma SQL](schema-production.sql) contient la structure des huit tables applicatives, les contraintes, index, fonctions, déclencheurs, droits, politiques RLS et la configuration des trois buckets. Il est destiné à une cible Supabase vide. Il ne contient aucune fiche métier.

Le fichier privé `ericimmo-prod-2026-12-17.sql` comprend déjà ce schéma et les données de production. Il reste hors du dépôt public avec `SHA256.txt` et `inventaire-storage.json`. Les fichiers binaires Storage, les comptes Auth, leurs secrets, les sessions et les paramètres du projet nécessitent une sauvegarde indépendante. Le script ne doit pas servir à écraser une base en service.

## Revenir à la version précédente du site

1. Vérifier la compatibilité avec la base active et prendre une nouvelle sauvegarde avant toute intervention.
2. En urgence, réaffecter le précédent déploiement de production compatible via Vercel Instant Rollback s'il est disponible. La base et les données ne changent pas.
3. Pour réaligner GitHub, annuler la pull request fautive par une nouvelle pull request de revert vers main. Si plusieurs changements sont concernés, préparer une branche de restauration à partir de la main courante et y restaurer les fichiers applicatifs du commit de référence. Conserver les migrations et les sauvegardes. Vérifier le diff, tester et valider avant publication. Ne pas forcer de réécriture de main.

## Répéter une restauration des données

1. Geler les écritures avant une bascule réelle. Sauvegarder l'état courant et identifier les changements à préserver depuis le relevé. Utiliser une cible isolée avec les services, rôles et extensions Supabase, sans tables applicatives, politiques Storage personnalisées ou déclencheur d'inscription concurrent.
2. Préparer les utilisateurs Auth avec leurs UUID d'origine avant de créer le déclencheur d'inscription. Les clés étrangères rejettent les comptes manquants. Vérifier séparément les buckets et fichiers avec l'inventaire privé.
3. Vérifier l'empreinte du SQL privé avec `Get-FileHash -Algorithm SHA256` et le manifeste privé. Pour restaurer les données, exécuter uniquement ce fichier, dans une session psql connectée à la cible vérifiée avec le rôle postgres. Exemple depuis le dossier privé en configurant le service libpq de restauration au préalable.

   ```powershell
   psql -X -v ON_ERROR_STOP=1 -d "service=ericimmo_restore" -f ericimmo-prod-2026-12-17.sql
   ```

4. Vérifier les lignes, les relations, les politiques et les accès avec deux sessions distinctes. Tester aussi le catalogue, les photos et documents. Rapprocher les changements postérieurs à l'export avant de rétablir les écritures. Restaurer un ancien SQL seul ferait perdre les changements postérieurs.
5. Le test du 17 décembre a utilisé PGlite avec Auth et Storage simulés. Les lignes et les définitions applicatives comparées ont été vérifiées. Une répétition sur un environnement Supabase isolé reste nécessaire pour valider la reconstruction des services et des fichiers.
