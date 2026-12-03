# API star-citizen.wiki : ce qui est vérifié

Essais faits le 29/11/2026 sur `https://api.star-citizen.wiki/api`, données du jeu **4.10.3-LIVE.13165946**.
API publique, sans clé, réponses JSON (`data`, `links`, `meta`). Conditions : citer « api.star-citizen.wiki »,
pas d'usage commercial, textes du wiki en CC BY-NC-SA 4.0. WingRock ne livre aucune donnée : il télécharge au
lancement et garde une copie dans `SC_TELEMETRY_DATA_DIR` (`catalog.json`).

## Requêtes utilisées

| Quoi | Requête | Résultat le 29/11 |
|---|---|---|
| Têtes laser | `GET /items?filter[type]=WeaponMining&include=vehicles&page[size]=200` | 21 objets, 1 page |
| Modules et gadgets | `GET /items?filter[category]=mining-modifiers&page[size]=200` | 37 objets (31 modules + 6 gadgets) |
| Vaisseau | `GET /vehicles/{class_name}` (ex. `ARGO_MOLE`) | fiche complète avec `ports` |

- `filter[category]=mining-modifiers` **marche** (vérifié). `filter[type]=MiningModifier` ne rend que les 31 modules ;
  `filter[type]=Gadget` mélange les 6 gadgets de minage et 12 pièces d'échecs (`ORI_game_chess_…`).
- Pagination : `page[size]` (≤ 200) et `page[number]` ; `meta.last_page`. Le plugin suit toutes les pages (10 au plus).
- `include=vehicles` ajoute à chaque tête la liste des vaisseaux qui la montent **d'origine** (`vehicles[].class_name`).
- Limite annoncée : 60 requêtes/min/IP pour la recherche. Le plugin fait une requête à la fois avec 300 ms de pause :
  2 listes + ~11 fiches de vaisseau par lancement.
- `?version=` existe mais n'est pas utilisé : on prend la version courante et on note `version` (affichée en bas de page).

## Champs lus

### Tête laser (`type = WeaponMining`)

| Champ | Exemple (Arbor MH1) | Usage |
|---|---|---|
| `class_name` | `Mining_Laser_GRIN_Arbor_S1` | identifiant |
| `name` | `Arbor MH1 Mining Laser` | nom affiché, sans « Mining Laser » |
| `size` | `1` | S1 / S2 |
| `mining_laser.laser_power.max` | `2340` | puissance max |
| `mining_laser.module_slots` | `1` (parfois `null` → 0) | nombre de modules |
| `mining_laser.modifier_map` | `{"resistance":25,"laser_instability":-35,…}` (ou `[]`) | modificateurs en % |
| `version` | `4.10.3-LIVE.13165946` | version du jeu |

`laser_power.max` est la valeur du jeu ; le texte de description (`description.fr_FR`) peut donner une autre plage
(ex. « 189 - 1890 » pour l'Arbor) : on ne lit **que** le champ structuré.

### Module / gadget (`mining_modifier`)

| Champ | Exemple (Surge) | Usage |
|---|---|---|
| `mining_modifier.item_type` | `Module` ou `Gadget` | tri |
| `mining_modifier.type` | `Active` / `Passive` | « actif » affiché |
| `mining_modifier.power_modifier` | `0.5` (= +50 % ; `null` si aucun) | facteur de puissance |
| `mining_modifier.modifier_map` | `{"resistance":-15.5,"laser_instability":10}` | modificateurs en % |
| `mining_modifier.charges`, `duration` | `7`, `15` | gardés, pas encore affichés |

`weapon_modifier.damage_multiplier` (1,5 pour le Surge) confirme `power_modifier`. Les modules à puissance
négative existent (Focus −15 %, FLTR −15 %…).

### Vaisseau (`/vehicles/{class_name}`)

Les lasers sont des ports `type = WeaponMining`, souvent sous une tourelle (`ports[].equipped_item.ports[]`) :
`installed_size` donne la taille, `class_name` la tête d'origine. Vérifié : Prospector 1 × S1, Golem 1 × S1 (Pitman),
MOLE 3 × S2, Hyun 1 × S1, ROC 1 × S0.

## Choix des variantes (règles dans `plugin/src/catalog.ts`)

- Têtes de taille **1 et 2** seulement. Taille 0 = ROC, ROC-DS, ATLS GEO (puissances « 0,8 » / « 1 », autre échelle) :
  écartées en v1.
- `class_name` contenant « test » écarté (`Mining_Laser_GRIN_Arbor_S1_Test_Active_1`, `Mining_Laser_TEST_Best`).
- Nom non traduit (contient `_`, ex. `mining_laser_gama_hyun_s1`) : objet pas sorti, écarté.
- Même nom deux fois (Arbor MH1 de `Mining_Laser_MPUV_Arm`, sans modificateurs, 1850) : on garde celui qui a des
  modificateurs, puis le plus d'emplacements.
- Modules : `Mining_Modules` (générique, sans effet) et `…VehicleMod_ROCds` écartés.
- Vaisseaux : éditions spéciales (`_BTALA`, `_Teach`, `_Collector_Indust`) rattachées au modèle de base quand elles
  ont les mêmes lasers. Le vaisseau lu dans le jeu (`ARGO_MOLE_Teach`) retrouve sa base (`ARGO_MOLE`).

Résultat le 29/11 : 13 têtes (7 S1, 6 S2), 29 modules, 6 gadgets, 4 vaisseaux (Golem, Hyun, Prospector, MOLE).

## Points à surveiller

- Le Pitman (tête fixe du Golem) apparaît comme une tête S1 parmi les autres : le wiki ne dit pas qu'elle est fixe.
- La Klein-S1 a `module_slots: null` → 0 emplacement (à vérifier en jeu).
- Le Hyun (Gatac) porte un Arbor MH1 d'origine : vaisseau récent, à confirmer.
- Si l'API change de forme, le plugin garde la dernière copie valable (rien n'est remplacé par un catalogue vide).
