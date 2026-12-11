# WingRock

[English](README.md)

This is an unofficial Star Citizen fan site, not affiliated with the Cloud Imperium group of companies. All content on
this site not authored by its host or users are property of their respective owners.

Ceci est un site de fan non officiel de Star Citizen, sans lien avec le groupe de sociétés Cloud Imperium. Tout
contenu de ce site qui n'est pas écrit par son hébergeur ou ses utilisateurs appartient à ses propriétaires respectifs.
Site officiel de Star Citizen : [robertsspaceindustries.com](https://robertsspaceindustries.com).

WingRock est un compagnon de minage pour Star Citizen. Il fonctionne comme plugin de l'appli SC Telemetry Deck. Entre
la masse et la résistance d'une roche scannée : WingRock te dit si tu la casses seul, avec un gadget, ou à plusieurs.

> **Note :** WingRock utilise une formule de la communauté, pas une formule officielle. CIG n'a jamais publié la
> formule de cassage. Le résultat peut être faux, et la formule peut changer avec les mises à jour du jeu.

## Fonctions

- Verdict pour une roche : seul, avec un gadget, ou à plusieurs, avec une jauge et le rapport de puissance.
- Ton équipement : vaisseau, tête laser, modules, gadget et nombre de lasers sur la roche.
- **Mes vaisseaux** : chaque vaisseau garde son équipement, avec un nom facultatif. Tu peux avoir plusieurs vaisseaux
  du même modèle. La page rouvre sur le dernier vaisseau utilisé.
- Carte **Toutes les têtes**, toujours en premier : essaie n'importe quelle tête S1 ou S2 sans choisir de vaisseau.
- Vaisseau **Auto** : WingRock prend le dernier vaisseau utilisé du modèle où tu montes en jeu. Passe sur **À la main**
  pour le choisir toi-même.
- Page en anglais et en français, thèmes clair et sombre. Elle marche aussi sur tablette ou téléphone par l'appli.
- Marche hors ligne après le premier lancement, avec les dernières données téléchargées.

## Prérequis

- SC Telemetry Deck 0.4.0 ou plus récent (contrat des plugins 1.16.0).
- Node.js 24 ou plus récent.
- Un accès à internet au premier lancement, pour télécharger les données de minage.

## Installer

1. Télécharge `WingRock-X.Y.Z.zip` depuis la page **Releases** du dépôt GitHub.
1. Dézippe-le dans le dossier `plugins`, à côté de l'appli SC Telemetry Deck : tu obtiens `plugins/WingRock`.
1. Dans l'appli, va dans **⚙ Options → Plugins** et sélectionne **Activer…** à côté de WingRock.
1. Vérifie les droits demandés : `read.ship` (pour suivre ton vaisseau) et `read.events` (pour recevoir les commandes
   de la page). WingRock demande seulement un accès en lecture. Coche la case de confiance, puis sélectionne
   **Activer et lancer**.
1. Ouvre la page de WingRock dans l'onglet 🧩.

L'appli choisit un port libre pour la page à chaque lancement. Si **Vérifier chaque jour** est coché dans **⚙ Options →
Mises à jour**, l'appli te prévient quand une nouvelle version de WingRock sort : dézippe-la de la même façon,
puis revois-la dans **⚙ Options → Plugins**.

Depuis le code source : copie le dossier `plugin` dans `plugins` et renomme-le `WingRock`.

## Utiliser

1. Sélectionne **+ Ajouter** pour ajouter ton vaisseau, ou garde **Auto** et monte dans un vaisseau de minage en jeu.
   Utilise **✎ Renommer**, **⧉ Dupliquer** et **🗑 Supprimer** sous le nom du vaisseau pour gérer tes vaisseaux.
1. Choisis ta tête laser, tes modules et ton gadget.
1. Scanne une roche en jeu, puis entre sa masse et sa résistance. Le jeu ne transmet pas ces valeurs à l'appli.
1. Lis le verdict.

Pour savoir comment le résultat est calculé, sélectionne **À propos du calcul** en bas de la page.

## Comment marche le calcul

WingRock compare la puissance laser envoyée au seuil de la roche :

```text
Seuil de la roche  = masse ÷ (5 × (1 − R'))
R'                 = résistance de la roche × (1 + modificateur de la tête) × (1 + chaque module) × (1 + gadget)
Puissance envoyée  = puissance max de la tête × (1 + bonus de chaque module) × nombre de lasers
Rapport            = puissance envoyée ÷ seuil de la roche
```

- Rapport de 115 % ou plus : seul.
- Rapport de 70 % à 114 % : avec un gadget.
- Rapport sous 70 % : à plusieurs.

Ces bandes sont une convention, pas une règle du jeu. Voir [la formule utilisée](docs/formule.md).

## Source des données

WingRock télécharge les têtes laser, modules, gadgets et vaisseaux depuis
[api.star-citizen.wiki](https://api.star-citizen.wiki). Les données viennent des fichiers du jeu.

- WingRock télécharge les données au lancement et en garde une copie locale dans le dossier de données du plugin.
- Le dépôt et le plugin ne contiennent aucune copie des données.
- Les conditions du wiki interdisent l'usage commercial. Le texte du wiki est sous licence CC BY-NC-SA 4.0.

## Signaler un problème

Ouvre une issue si le résultat ne colle pas au jeu, ou si tu connais une meilleure formule. Indique :

- ton équipement (vaisseau, tête, modules, gadget, nombre de lasers) ;
- la masse et la résistance de la roche ;
- ce qui s'est passé en jeu.

## Développement

Installe les outils de développement (TypeScript seulement, le plugin n'a aucune dépendance à l'exécution) :

```bash
npm install
```

Lance les tests et la vérification des types :

```bash
npm test
npm run typecheck
```

Lance la page sans l'appli, avec les vraies données du wiki :

```bash
npm run demo
```

Puis ouvre `http://127.0.0.1:8811`. Autres modes :

- `npm run demo:offline` : utilise seulement la copie locale des données.
- `npm run demo:mole` : fait comme si tu étais assis dans un ARGO MOLE.

Les données de démo vont dans `.demo-data/`, que Git ignore.

## Licence

Le code source est sous [Mozilla Public License 2.0](LICENSE) (MPL 2.0).

**Logo :** © Sokren, tous droits réservés. Il n'est pas couvert par la licence du projet : on ne peut pas le
réutiliser, y compris dans un fork (mettez votre propre icône). Cela concerne `plugin/ui/logo.svg`.
