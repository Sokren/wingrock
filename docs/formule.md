# Formule du seuil de cassage : ce qui est établi ou non

**Résumé : CIG n'a pas publié la formule.** WingRock utilise le modèle communautaire le plus repris, et le dit sur
la page (« modèle communautaire · non officiel », panneau « À propos du calcul »).

## Le modèle utilisé (`plugin/ui/calc.js`)

```
R'    = R × (1 + r_tête) × Π (1 + r_module) × (1 + r_gadget)     r en % / 100 (ex. −30 % → × 0,70), R' ≤ 0,99
P     = P_max × Π (1 + p_module)                                p = power_modifier (Rieger 0,15 → × 1,15)
P_tot = P × nombre de lasers sur la roche
Seuil = masse ÷ (5 × (1 − R'))
Rapport = P_tot ÷ Seuil        Masse max cassable = 5 × P_tot × (1 − R')
```

Verdict : rapport ≥ 115 % seul ; 70–114 % avec gadget ; < 70 % à plusieurs (bandes choisies par WingRock : une **convention**).
La page propose aussi le gadget qui aide le plus et le nombre de lasers identiques nécessaires.
