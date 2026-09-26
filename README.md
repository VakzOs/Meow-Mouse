# Pulsar-Vak

Logiciel de configuration alternatif pour la souris **Pulsar Feinmann F01**,
dans le navigateur (WebHID) : rien à installer, marche dans Chrome ou Edge sous Windows.

> Projet personnel, non affilié à Pulsar Gaming Gears.

## État

**v0.2 — lecture seule.** Lit et affiche le profil actif, la batterie, le
polling, le LOD, le debounce, Motion Sync, les paliers DPI et leurs couleurs,
la LED et les boutons. Aucune écriture n'est envoyée à la souris : le code
n'expose que des requêtes de lecture.

Deux protocoles, choisis automatiquement :

- **Fusion** : dongle Feinmann 8K `3710:5404`, la F01 vendue avec le dongle 8K →
  [`docs/PROTOCOLE-FUSION.md`](docs/PROTOCOLE-FUSION.md), repris de
  [pulsar-mouse-linux](https://github.com/packerlschupfer/pulsar-mouse-linux)
  (MIT, voir [`THIRD_PARTY.md`](THIRD_PARTY.md)) ;
- **Bibimbap** : souris gérées par le pilote web officiel →
  [`docs/PROTOCOLE.md`](docs/PROTOCOLE.md).

## Utiliser

- **Fichier autonome** : `npm run build:single`, puis ouvrir
  `dist-single/pulsar-vak.html` dans Chrome ou Edge (double-clic).
- **Développement** : `npm install`, puis `npm run dev`.
- **Tests** : `npm test` (protocole et souris simulée).

Ferme Pulsar Fusion et l'onglet Bibimbap avant de connecter la souris : un seul
logiciel à la fois doit lui parler.

## Feuille de route

| Phase | Contenu | État |
|---|---|---|
| 1 | Protocole (Fusion pour la F01, Bibimbap pour les autres) | ✅ |
| 2 | Preuve de concept en lecture seule + export de diagnostic | ✅ à valider sur la vraie souris |
| 3 | Écriture : DPI, polling, LOD, debounce, Motion Sync, veille | |
| 4 | Boutons, macros, profils exportables en JSON | |
| 5 | Ce qui fait la différence (profils par jeu, tests de polling et de clic…) | |
| 6 | PWA, hébergement | |

## Structure

```
src/fusion/                protocole Fusion (dongle 3710:5404) : trames, pilote, simulateur
src/protocol/              protocole Bibimbap (report ID 8)
src/model.ts               vue commune aux deux protocoles
src/App.tsx                interface
```
