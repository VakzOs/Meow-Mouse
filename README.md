# Pulsar-Vak

Logiciel de configuration alternatif pour la souris **Pulsar Feinmann F01**,
dans le navigateur (WebHID) : rien à installer, marche dans Chrome ou Edge sous Windows.

> Projet personnel, non affilié à Pulsar Gaming Gears.

## État

**v0.1 — lecture seule.** Lit et affiche l'identité, la batterie, les versions
de firmware, le polling, le LOD, les paliers DPI, les boutons… Aucune écriture
n'est envoyée à la souris : le code refuse les commandes d'écriture.

Le protocole est documenté dans [`docs/PROTOCOLE.md`](docs/PROTOCOLE.md).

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
| 1 | Protocole reconstitué depuis le pilote web officiel | ✅ |
| 2 | Preuve de concept en lecture seule + export de diagnostic | ✅ à valider sur la vraie souris |
| 3 | Écriture : DPI, polling, LOD, debounce, Motion Sync, veille | |
| 4 | Boutons, macros, profils exportables en JSON | |
| 5 | Ce qui fait la différence (profils par jeu, tests de polling et de clic…) | |
| 6 | PWA, hébergement | |

## Structure

```
src/protocol/constants.ts  commandes, adresses mémoire, commandes interdites
src/protocol/frame.ts      trames de 16 octets et somme de contrôle
src/protocol/decode.ts     décodage de la configuration (DPI PAW3955…)
src/protocol/device.ts     dialogue avec la souris (WebHID)
src/protocol/mock.ts       souris simulée (tests + mode démo)
src/App.tsx                interface
```
