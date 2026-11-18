# Meow-Mouse

Logiciel de configuration alternatif pour la souris **Pulsar Feinmann F01**,
dans le navigateur (WebHID) : rien à installer, marche dans Chrome ou Edge sous Windows.

> Projet personnel, non affilié à Pulsar Gaming Gears.

## État

**v0.10 — scripts Lua compatibles Logitech, alertes batterie, application Windows, profils par jeu, macros, profils, réglages, sauvegardes, LED, boutons et testeur (protocole Fusion).** Lit le profil
actif, la batterie, le polling, le LOD, le debounce, Motion Sync, les paliers
DPI et leurs couleurs, la LED et les boutons. Le bouton **Modifier les
réglages** permet de changer le polling, les paliers DPI (valeurs, nombre,
palier actif), le LOD, le debounce, Motion Sync, l'angle snapping, le ripple,
la veille et le mode économie. Chaque écriture est validée avant envoi, puis
relue pour vérification. Tant que ce mode n'est pas activé, rien n'est écrit.

**Sauvegarde / restauration** : « Sauvegarder les réglages » télécharge un
fichier JSON (format `pulsar-vak/f01-profil`, version 1). « Restaurer » (mode
Modifier) le valide, affiche les différences avec la souris, puis n'écrit que
ce qui change : réglages, LED, couleurs et boutons. « Les 6 profils » lit
chaque profil à tour de rôle (format `pulsar-vak/f01-tous-profils`, noms
compris) ; à la restauration, on choisit tous les profils ou un seul, appliqué
au profil actif.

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

**Macros** : jusqu'à 8 macros stockées dans la souris. Enregistrement au
clavier (délais réels ou durée d'appui / intervalle fixes), édition des
événements et des attentes, écriture relue octet par octet. Affectation à un
bouton en 3 modes : N fois, tant que le bouton est appuyé, jusqu'au prochain
appui.

**Application Windows** (Electron) : installateur `Meow-Mouse-Setup-x.y.z.exe`
construit sur le PC par `construire-windows.bat` (workflow GitHub Actions
disponible en lancement manuel). La
souris est connectée automatiquement, sans sélecteur. Fermer la fenêtre laisse
l'appli dans la zone de notification (menu : profils, profils automatiques,
démarrage avec Windows, quitter).

**Profils par jeu** (application seulement, section « Jeux ») : quand un
programme de la liste passe au premier plan, son profil est activé ; ailleurs,
retour au profil « hors jeu » (ou rien). Le bureau Windows et l'appli
elle-même ne changent rien. Le programme au premier plan est lu par un petit
script PowerShell (aucun pilote, aucun module natif).

**Entrées Windows** (application) : l'assistant C# lit les boutons de la souris
en **Raw Input** (copie des événements, hors du trajet de la souris : aucun
retard ajouté, même à 8000 Hz). Le crochet souris global n'est installé que
pour bloquer (bouton d'un script, molette pendant la loupe). En jeu, la
batterie est relue toutes les 10 s.

**MEOW/SCRIPT — scripts Lua compatibles Logitech** (application seulement) :
plusieurs scripts par profil de la souris (un seul actif), lancé quand ce
profil devient actif, comme les profils G HUB. Changement à la volée par
raccourcis globaux (un par script, « script suivant », « activer /
désactiver »), avec une bulle à l'écran. Bibliothèque `scripts.json`
version 2 (`electron/lua/library.cjs`), l'ancien format est repris
automatiquement. Les scripts LGS / G HUB fonctionnent
tels quels : `OnEvent` (PROFILE_ACTIVATED / DEACTIVATED,
MOUSE_BUTTON_PRESSED / RELEASED, même numérotation des boutons), touches par
nom ou scancode, clics, déplacements, molette, `Sleep`,
`IsMouseButtonPressed`, `IsModifierPressed`, `OutputLogMessage`,
`SetMouseDPITableIndex` (palier de la souris), `SetMouseSpeed` /
`GetMouseSpeed` (vitesse du pointeur Windows, rétablie à l'arrêt du
script), `PlayMacro` / `PressMacro` / `ReleaseMacro` / `AbortMacro` (jouent
les macros de la souris par leur nom)… Option pour bloquer le clic
d'origine d'un bouton (équivalent de « désaffecter » dans G HUB). Moteur :
fengari (Lua 5.3 + compléments 5.1) dans un fil séparé ; entrées simulées et
lecture des boutons par un petit assistant C# compilé par PowerShell (aucune
installation).

**Mises à jour** (application) : l'installateur retient le dossier du dépôt
et le commit de sa construction (`electron/build-info.json`). Menu de la zone
de notification « Rechercher une mise à jour » (et vérification automatique
20 s après le lancement puis toutes les 6 h : notification, et bouton
« Mise à jour disponible » sous la version dans l'appli) ; « Mettre à
jour » lance `construire-windows.bat --installer`, qui récupère le code,
reconstruit, installe sans question et relance l'appli.

**Macros d'autres logiciels** (onglets de la section Scripts) : import des
macros Razer Synapse (`.xml`), Corsair iCUE (`.cueprofile`), Bloody 7,
A4Tech X7 (Oscar) et Sharkoon Fireglider (`.amc`), converties en script Lua
Logitech (bouton déclencheur, lecture une fois / tant qu'appuyé / bascule).
Razer : vérifié sur des fichiers réels (positions à l'écran converties en
déplacements). iCUE : touches et attentes vérifiées, mouvements au mieux.
`.amc` : vérifié sur un vrai fichier (tir automatique, `RepeatType`). Tout ce
qui n'est pas compris est signalé. Code : `src/importers/`.

**Alertes batterie** (application, section Énergie) : quand la batterie passe
sous 20 %, puis sous 10 % (réarmée par la charge) : bulle à l'écran (5 s,
orange puis rouge), notification Windows ou rien ; bouton « Essayer ».

**Signal sans fil** : qualité de la liaison souris-dongle (0-100 %, envoyée
par le dongle environ une fois par seconde), barre bleue sous la batterie,
moyenne sur 4 s pour qu'elle ne saute pas.

**Batterie** : estimation de la fin de charge (« 100 % dans ~X min ») et de
l'autonomie sur batterie (« ~31 h restantes »), mesurées sur la montée ou la
baisse des pourcentages ; la dernière vitesse connue sert dès le branchement
ou le lancement.

**Affichage à l'écran** (application) : bulle en bas de l'écran quand le
palier DPI change (événement envoyé par le dongle, `src/fusion/events.ts`) ou
que le profil change (jeu, zone de notification). Désactivable dans « Jeux »
ou le menu de la zone de notification. Invisible en plein écran exclusif.

**MEOW/SCOPE** (application) : loupe type Scope X. Tant qu'on maintient un
bouton (clic droit par défaut, ou molette, latéraux, raccourci clavier ; mode
maintenir ou basculer), le centre de l'écran principal est grossi (×1,5 à ×8,
rond ou carré, 120 à 800 px, contour rouge) par-dessus le jeu. Deux moteurs :
**Windows** (défaut) = loupe intégrée à Windows (Magnification API) dans
l'assistant C# (`input-helper.cs`, `PvMag`), mise à jour à chaque
rafraîchissement de l'écran et ouverte directement par son crochet souris
(latence minimale) ; **Capture** (secours) = capture de l'écran recadrée dans
une fenêtre exclue de la capture, 30 à 165 images/s (`electron/zoom.cjs`,
`zoom.html`). Par défaut seulement dans les jeux où « Utiliser MEOW/SCOPE dans
ce jeu » est coché (section Jeux, interrupteur rouge par jeu). Plein écran fenêtré uniquement ; certains anti-triches ou tournois
interdisent les loupes.

**MEOW/CROSS** (application) : réticule au centre de l'écran principal, type
Crosshair X : croix, croix + point, T, point, cercle, cercle + point ;
couleur, longueur, épaisseur, écart, point, opacité, liseré noir ; aperçu en
direct. Activable jeu par jeu (interrupteur jaune dans Jeux). Fenêtre
transparente (`electron/crosshair.cjs`, page `crosshair.html`, dessin commun
`src/crosshair.ts`), exclue de la loupe MEOW/SCOPE et affichée au-dessus d'elle.
MEOW/SCOPE : la molette change le grossissement pendant la loupe (option).

**Historique de la batterie** (section Énergie) : niveau sur 24 h ou 7 jours,
périodes de charge en bandes grises, survol avec infobulle (`src/batteryHistory.ts`).

**Nouveautés** : après une mise à jour, fenêtre des changements depuis la
version précédente (`src/changelog.ts`), rouvrable sous la version.

**Raccourcis des profils** (application, section « Jeux ») : une combinaison
par profil, saisie au clavier (Ctrl + Alt + 1 à 6 par défaut), active même
fenêtre fermée ou en jeu (raccourcis globaux Windows). Une touche seule n'est
acceptée que pour les touches F ; une combinaison déjà prise par une autre
appli est signalée. Désactivables aussi depuis la zone de notification.

**Interface** : barre latérale (souris, batterie, sections), onglets des 6
profils en haut, thème clair ou sombre (mémorisé), polices Archivo et
JetBrains Mono embarquées (le fichier autonome marche hors ligne).

**MEOW/TEST — testeur de souris** (onglet dédié, sans connexion) : appuis et
durée des 5 boutons, doubles-clics parasites (seuil réglable, 10 ms par
défaut), debounce conseillé ; molette avec détection des crans à contresens ;
**mesure précise** de la fréquence (souris capturée 5 s en mouvement brut,
jusqu'à 8000 Hz, avec maximum, gigue et régularité ; la mesure en arrière-plan
est inutilisable car Windows 11 la limite à ~125 Hz) et mesure du navigateur ; graphique de la fréquence sur 30 s ; zone de tracé (chaque
rapport de la souris) ; DPI réel sur une distance connue ; rapport texte
exportable.

Deux protocoles, choisis automatiquement :

- **Fusion** : dongle Feinmann 8K `3710:5404`, la F01 vendue avec le dongle 8K →
  [`docs/PROTOCOLE-FUSION.md`](docs/PROTOCOLE-FUSION.md), repris de
  [pulsar-mouse-linux](https://github.com/packerlschupfer/pulsar-mouse-linux)
  (MIT, voir [`THIRD_PARTY.md`](THIRD_PARTY.md)) ;
- **Bibimbap** : souris gérées par le pilote web officiel →
  [`docs/PROTOCOLE.md`](docs/PROTOCOLE.md).

## Utiliser

- **Fichier autonome** : `npm run build:single`, puis ouvrir
  `dist-single/meow-mouse.html` dans Chrome ou Edge (double-clic).
- **Application Windows** : sur le PC, double-clic sur `construire-windows.bat`
  (Node.js LTS et Git requis) : met à jour le code, puis crée
  `release\Meow-Mouse-Setup-x.y.z.exe`. `npm ci` n'est relancé que si les
  dépendances de `package-lock.json` ont changé (sinon Electron serait retéléchargé à chaque
  fois). Les avertissements « deprecated » (glob, inflight, rimraf, boolean)
  viennent d'electron-builder : outils de construction, absents de l'appli.
  Lancer sans installer : `npm run app`.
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
| 4 | Sauvegarde/restauration JSON ✅ · LED et couleurs ✅ · testeur ✅ · boutons ✅ (validés en réel) · macros ✅ (validées en réel) | en cours |
| 5 | Profils nommés et copie ✅ · profils par jeu ✅ (validés en réel) · scripts Lua compatibles Logitech ✅ | en cours |
| 6 | Application Windows ✅ | |

## Structure

```
src/fusion/                protocole Fusion (dongle 3710:5404) : trames, pilote, simulateur
src/protocol/              protocole Bibimbap (report ID 8)
src/model.ts               vue commune aux deux protocoles
src/fusion/macro.ts        encodage des macros (catégorie 0x06)
src/ui/sections.tsx        Performance, Boutons, Éclairage, Énergie
src/ui/Macros.tsx          éditeur et affectation des macros
src/ui/common.tsx          composants (sélecteurs, curseurs, fenêtres)
src/MouseTester.tsx        testeur de boutons, molette et polling
src/App.tsx                interface : barre latérale, profils, fenêtres
src/ui/Games.tsx           profils par jeu (application)
src/ui/Scripts.tsx         scripts Lua (application)
electron/lua/              moteur Lua compatible Logitech, assistant d'entrées Windows
src/desktop.ts             pont vers l'application de bureau
electron/                  application Windows : fenêtre, zone de notification, WebHID, premier plan
src/fonts/                 polices embarquées (OFL)
```
