# Protocole « Fusion » — dongle Feinmann 8K (`3710:5404`)

C'est le protocole de **la Feinmann F01 avec dongle 8K**, celui que parle le logiciel
Windows Pulsar Fusion2. Les connaissances viennent du pilote `feinmann8k.py` de
[pulsar-mouse-linux](https://github.com/packerlschupfer/pulsar-mouse-linux)
(licence MIT). Ce pilote a été reconstitué à partir de captures USB de Fusion
et vérifié sur du vrai matériel.

> Le pilote web Bibimbap (`docs/PROTOCOLE.md`) ne gère **pas** ce dongle.

## Canal

| | |
|---|---|
| VID:PID | `0x3710:0x5404` (« Feinmann 8K Dongle ») |
| Interface | n° 3, collection page `0xFFFF`, usage 1 |
| Transport | **rapport feature**, report ID 0, 64 octets |
| Interface 2 (`mi_02`) | rapports d'entrée/sortie ID 0, utilisés par l'outil d'appairage (préfixe `0xFA`) : on n'y touche pas |
| Interface 1 | événements poussés (changement de DPI, qualité du signal) |

## Trame (64 octets)

```
[0]      sens : 0x00 requête · réponse 0x01 = prête, 0x02 = pas encore prête
[1]      catégorie
[2]      registre (bit 7 = lecture)
[3]      sous-registre
[4..5]   0
[6]      profil 1..6, ou 0 = « profil actif »
[7..61]  données
[62..63] somme des octets 0..61, uint16 little-endian
```

Chaque `sendFeatureReport` est suivi de `receiveFeatureReport` :

- **lecture** : la vraie réponse arrive après l'aller-retour radio vers la
  souris (15 à 250 ms). On attend 50 ms, puis on réinterroge toutes les 20 ms
  **sans renvoyer la requête**, jusqu'à 1 s, et jusqu'à avoir `[0]=0x01`
  avec la catégorie et le registre en écho.
- **~10 % des réponses sont périmées** (autre registre) : vérifier l'écho de
  la catégorie et du registre, du profil (`[6]`, sauf profil 0) et, pour les
  boucles, du palier ou du bouton (`[7]`).
- **écriture** : un seul emplacement radio dans le dongle. Il faut attendre
  environ 0,3 s entre deux écritures, sinon la première est perdue. Relire
  une valeur ~0,5 s après l'avoir écrite.

## Commandes (catégorie / registre / sous-registre)

Écriture = registre tel quel ; lecture = registre `| 0x80`.

| Réglage | cat/reg/sub | Profil | Écriture | Lecture |
|---|---|---|---|---|
| Profil actif | 02/06/01 | cible | profil dans `[6]`, sans données ; attendre ~0,5 s avant de relire (vérifié en réel : profils indépendants) | `[7]` ou `[6]` |
| Batterie % | 08/01/01 | 0 | — | `[6]` |
| En charge | 08/03/01 | 0 | — | `[6]` ≠ 0 (vérifié en réel sur le dock, 2026-09-26) |
| Autres registres batterie | 08/02, 08/04 | 0 | — | constants (0 et 1). Sonde du 2026-09-26 sur les registres 08/80-8F : seuls 81, 82, 83, 84, 85 et 88 répondent, **aucune tension ni capacité** |
| Polling | 01/09/02 | 0 | `[v]` : 1,2,4,8,0x10,0x20,0x40 = 125…8000 Hz | `[7]` |
| Debounce | 04/03/03 | 0 | `[ms]` 0..15 | `[7]` |
| Angle snapping | 07/04/02 | 0 | `[0/1]` | `[7]` |
| Ripple | 07/03/02 | 0 | `[0/1]` | `[7]` |
| Motion Sync | 07/05/02 | 0 | `[0/1]` | `[7]` |
| Veille (s) | 08/05/03 | 0 | uint16 LE 30..900 | données `[1]`, réponse `[7..8]` |
| Mode économie % | 08/08/02 | 0 | `[%]` | `[7]` |
| LOD | 07/02/03 | p | `[0x02, mm×10]` (7..20) | `[8]` |
| Paliers DPI | 05/04/**21** (écr.) · 05/04/**15** (lect.) | p | `[actif, n, (i, xLE16, yLE16)×n]` | idem à partir de `[7]` |
| Palier actif | 05/01/02 | p | `[palier]` | `[7]` |
| Couleur du palier | 05/05/05 | p | `[palier, R, V, B]` | données `[palier]`, écho `[7]`, RVB `[8..10]` |
| Luminosité LED | 03/03/03 | p | `[0x01, v]` | données `[1]`, `[8]` |
| Effet et vitesse LED | 03/04/0F | p | `[0x01, effet, 0, 0, 100-vitesse]` | données `[1]`, effet `[8]`, `[11]` |
| Bouton | 04/01/06 | p | `[id, type, a1, a2]` | données `[id, 0xFF]`, écho `[7]`, `[8..10]` |

- Paliers : 1 à 6, DPI de 50 à 32000 par pas de 10, X = Y dans Fusion.
- Effet LED : 0 éteint, 1 fixe, 2 respiration.
- Boutons : 1 gauche, 2 droit, 3 molette, 4 latéral avant, 5 latéral arrière, 0x0B bouton DPI.
- Types de fonction : 0 désactivé, 1 souris (a1 : 1..5), 2 clavier (a1 modificateurs, a2 code HID),
  3 molette (1 haut, 0xFF bas), 8 profil (3 +, 4 −), 9 DPI (1 +, 2 −, 3 boucle),
  0x0D multimédia (code consumer 16 bits), 0x0E double-clic.
- Aucune commande de réinitialisation d'usine connue.
- Affectations d'usine relevées sur une F01 : 1→`1:1:0`, 2→`1:2:0`, 3→`1:3:0`,
  4→`1:4:0`, 5→`1:5:0`, 0x0B→`9:3:0`.
- Écriture d'un bouton **vérifiée sur une vraie F01** (2026-09-26) avec des
  valeurs modifiées : bouton DPI → `3:1:0` (molette haut), `1:4:0` (suivant),
  `2:0:7` (touche D), puis retour à `9:3:0`, chaque fois relu à l'identique.

## Macros (catégorie 0x06) — reconstitué depuis deux captures USB de Fusion2 (2026-09-26)

L'octet 6 porte le **numéro de macro** (1…), pas le profil.

| Commande | Rôle | Détails |
|---|---|---|
| `06/04/02` | réinitialise la macro n (avant réécriture) ; Meow-Mouse s'en sert aussi pour **supprimer** (hypothèse, vérifiée par relecture de la liste ; repli : longueur 0) | sans données |
| `06/03/06` | longueur totale du flux | `[7..8]` = longueur **big-endian** |
| `06/06/<6+n>` | bloc de données | `[7..8]` = position big-endian, `[9..11]` = 0, données à partir de `[12]`, n ≤ 50 |
| `06/05/3a` | nom | `[9..10]` = longueur en octets (big-endian), texte UTF-16LE à partir de `[12]` |
| `06/85/3a` | relecture du nom | données `[00 00 00 08]` (longueur) |
| `06/82/38` (profil 0) | nombre de macros | `[6]` = nombre de macros ; les octets suivants sont des **restes de la réponse précédente** (pas une liste de numéros). Meow-Mouse interroge donc la longueur (`06/83/06`) de chaque emplacement 1 à 8 ; **un emplacement vide ne répond pas** (délai court de 250 ms, puis considéré vide). |

Les réponses de la catégorie 06 arrivent **immédiatement** (le dongle stocke, pas d'aller-retour radio).

**Flux** : suite d'opérations de 2 octets
- `03 kk` touche kk (usage HID) appuyée · `04 kk` relâchée
- `0c tt` attente de tt ms (1 à 255) — plusieurs attentes peuvent se suivre
  (Fusion2 écrit lui-même `0c 32 0c 65`) ; deux touches peuvent se suivre sans attente
- Fusion2 insère la « durée d'appui » (key delay) après chaque ↓ et
  l'« intervalle » (key interval) après chaque ↑.

**Affectation à un bouton** (04/01/06) : 5 octets `[bouton, type, a1, a2, a3]`
avec type 4, 5 ou 6 (modes de lecture, à identifier) et a1 = numéro de macro.
Exemple capturé : `0b 04 01 00 01`, `0b 05 01 00 00`, `0b 06 01 00 00`.

Inconnu à ce stade : clics souris dans une macro, signification exacte des types 4/5/6.

## Événements (interface 1, 24 octets max.)

- `05 05 <palier> <dpiLE16> <dpiLE16>` : changement de palier (palier compté à partir de 1)
- `05 0D <v>` : qualité du signal radio 0..100, environ 1 fois par seconde

## Implémentation

`src/fusion/` : `protocol.ts` (trames, décodage), `device.ts` (pilote :
lectures, écritures validées puis relues), `mock.ts` (dongle simulé),
`fusion.test.ts` (dont des réponses réelles enregistrées sur une F01).

Vérifié sur une vraie F01 (2026-09-26) : toutes les lectures ci-dessus
répondent. Chrome renvoie les rapports feature **sans** report ID en tête.
