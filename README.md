# Pulsar-Vak

Logiciel de configuration alternatif pour la souris **Pulsar Feinmann F01**,
dans le navigateur (WebHID) : rien à installer, marche dans Chrome ou Edge sous Windows.

> Projet personnel, non affilié à Pulsar Gaming Gears.

## État

**v0.7 — profils, réglages, sauvegardes, LED, boutons et testeur (protocole Fusion).** Lit le profil
actif, la batterie, le polling, le LOD, le debounce, Motion Sync, les paliers
DPI et leurs couleurs, la LED et les boutons. Le bouton **Modifier les
réglages** permet de changer le polling, les paliers DPI (valeurs, nombre,
palier actif), le LOD, le debounce, Motion Sync, l'angle snapping, le ripple,
la veille et le mode économie. Chaque écriture est validée avant envoi, puis
relue pour vérification. Tant que ce mode n'est pas activé, rien n'est écrit.

**Sauvegarde / restauration** : « Sauvegarder les réglages » télécharge un
fichier JSON (format `pulsar-vak/f01-profil`, version 1). « Restaurer » (mode
Modifier) le valide, affiche les différences avec la souris, puis n'écrit que
ce qui change : réglages, LED, couleurs et boutons.

**Boutons** : réaffectation des 5 boutons + bouton DPI (souris, DPI ±/boucle,
molette, profil, multimédia, double-clic, désactivé, raccourci clavier capturé
au clavier). Garde-fous : clic gauche verrouillé, affectations inconnues
refusées, retour automatique à l'ancienne affectation si la relecture échoue,
bouton « Boutons d'usine ».

**Profils** : 6 profils embarqués, chacun avec tous ses réglages. Choisir le
profil actif (autorisé hors mode Modifier, rien n'est écrit dans les réglages),
les nommer (noms gardés dans le navigateur) et copier le profil actif vers un
autre (écriture des seules différences, chacune vérifiée).

**LED** : effet (éteint, fixe, respiration), luminosité, vitesse de
respiration et couleur de chaque palier DPI.

**Testeur de souris** (onglet dédié, sans connexion) : appuis et durée des 5
boutons, crans de molette, détection des doubles-clics parasites (seuil
réglable, 10 ms par défaut : un rebond de contacteur, pas un double-clic volontaire) et mesure de la fréquence réelle en mouvement.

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
| 2 | Lecture seule + export de diagnostic | ✅ validé sur la vraie souris |
| 3 | Écriture : DPI, polling, LOD, debounce, Motion Sync, veille | ✅ validé sur la vraie souris |
| 4 | Sauvegarde/restauration JSON ✅ · LED et couleurs ✅ · testeur ✅ · boutons ✅ (validés en réel) · macros | en cours |
| 5 | Profils nommés et copie ✅ (à valider en réel) · macros · profils par jeu automatiques | en cours |
| 6 | PWA, hébergement | |

## Structure

```
src/fusion/                protocole Fusion (dongle 3710:5404) : trames, pilote, simulateur
src/protocol/              protocole Bibimbap (report ID 8)
src/model.ts               vue commune aux deux protocoles
src/FusionEditor.tsx       édition des réglages (protocole Fusion)
src/MouseTester.tsx        testeur de boutons, molette et polling
src/ProfileBar.tsx         profils : choix, noms, copie
src/App.tsx                interface
```
