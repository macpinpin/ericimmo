# Recherche immobilière sur develop

## Mise en service DEV

1. Vérifier la connexion au projet DEV `zumzvmeewcdsihecwuck`. Comparer les libellés existants de `public.criteres` au catalogue de `20261222_residential_search.sql`. Les homonymes, y compris « Vue sur mer », conservent leurs définitions et leur visibilité. Examiner les synonymes et les unités avant activation. Le contrôle SQL de cible repose sur une déclaration de l’opérateur.
2. Déployer le code de develop. Dans la même session SQL DEV, exécuter `set ericimmo.criteria_target='zumzvmeewcdsihecwuck';` puis les scripts 20261222_residential_search.sql, 20261223_criterion_screens.sql et 20261223_priorities.sql dans cet ordre. Le premier ajoute les définitions manquantes et étend la vue de visibilité des filtres. Les fiches historiques restent inchangées.
3. Dans le tableau de bord SuperUser, vérifier les filtres publics et masquer les critères sans données si nécessaire. Pour retirer un filtre après saisie, masquer sa visibilité et conserver les valeurs. La visibilité du filtre ne rend pas les données privées.
4. Sur [DEV](https://ericimmo-git-develop-eric-perniaux.vercel.app), vérifier la liste des biens et les pages agents sur mobile et ordinateur. Tester un studio avec ascenseur et un appartement T2 sans ascenseur. Un champ inconnu ne doit satisfaire ni « Oui » ni « Non ». Passer à Maison pour vérifier que l’étage ne filtre plus. Réinitialiser puis tester un bien avec trois salles de bains.

## Correspondances

Les localités portugaises, le budget et la superficie utilisent les filtres actuels. T0 à T3 sont exacts, les valeurs suivies de + sont des minimums. Le filtre des salles de bains utilise les données existantes.

Les cinq types principaux restent inchangés. Bureaux, locaux et fonds de commerce dépendent de Commercial. Parking comme bien autonome, box et immeuble dépendent de Autre. Pour un logement, le parking est un équipement et le neuf relève de l’état. Les dénominations multiples sélectionnées sont toutes requises.

Le tableau de gestion distingue la recherche, la saisie des biens et le matching. Une suspension conserve les priorités et les valeurs. Le calcul DEV exclut les critères suspendus du dénominateur. Les champs obligatoires, la localisation structurée et la superficie calculée restent fixes sur le bien. Le format Pourcentage utilise un décimal de 0 à 100 avec unité %.

Les nouveaux champs du catalogue sont facultatifs, en français et accessibles sur les fiches biens et acheteurs. Les critères actifs renseignés par l’acheteur valent 3 points en priorité 1, 2 en priorité 2 et 1 en priorité 3. Un critère absent ou non atteint ne rapporte rien. Les valeurs historiques prennent la priorité 1 par défaut. Plusieurs types de biens forment une seule condition alternative. Le classement compare les proportions exactes, puis la somme des points du bien sur les critères atteints, puis la date. La liste exclut les recherches vides et les scores inférieurs ou égaux à 50 %. Le calcul manuel DEV utilise la fonction SQL priority_score. Les choix exacts de chambres concernent la recherche publique. Les salles de bains et les surfaces disposent de bornes sur la fiche acheteur.

## Travaux distincts

- Location et achat nécessitent une opération explicite sur le bien et la demande, ainsi qu’une périodicité pour le loyer. Ne pas déduire l’opération de la présence de locataires.
- Carte et zones dessinées nécessitent des coordonnées et une règle de précision publique pour les adresses.
- Pour les dernières 48 heures, la semaine et le mois, enregistrer la première publication effective et définir le traitement des republications. La date de création peut précéder la publication.
- Prévoir la traduction des catégories et options dynamiques avant diffusion multilingue. Les libellés des options sont aussi les valeurs enregistrées.
