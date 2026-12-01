# Souris ATK (vendor ID `0x373B`)

Reconstitué en lisant le pilote web officiel **ATK Hub**
(`https://v3-hub.atk.store`, novembre 2026), dans un but d'interopérabilité.
Aucun code d'ATK n'est copié dans ce dépôt.

Statut : ✅ lu dans le code du pilote · 🧪 à confirmer sur une vraie souris.
**Seule la Ghost Ultimate + (CID 1, MID 49) a été lue en réel** (2026-12-01,
firmware v5.20, dongle 8K v5.01) : DPI, palier actif, polling, antirebond,
Motion Sync, ligne droite, ripple et veille identiques à ATK Hub. Les écritures
n'ont pas encore été essayées sur la souris.

## Plusieurs puces, plusieurs protocoles

ATK Hub pilote ses souris selon le fabricant de la puce. On le reconnaît à la
page d'usage HID du canal de réglages. ✅

| Puce | Page d'usage | Modèles dans le pilote | Géré ici |
|---|---|---|---|
| **Compx** | `0xFF04` | 214 (ATK, VXE, MAD, Dragonfly) | oui : c'est le protocole de [`PROTOCOLE.md`](PROTOCOLE.md) |
| BitMouse | `0xFF05` | 97 | non |
| Evision | `0xFF05` | 55 | non |
| Holtek | `0xFF10` | 6 | non |
| Hechi | `0xFFA0` | 3 | non |

Un même nom commercial existe parfois sur deux puces. Les « Ghost » :

| Modèle | Puce | USB | CID,MID | Capteur |
|---|---|---|---|---|
| ATK Ghost EXTREME | Compx | `373B:120D` | 1,23 | PAW3950 Ultra |
| ATK Ghost Ultimate | Compx | `373B:120E` | 1,24 | PAW3950 Ultra |
| ATK Ghost EXTREME + | Compx | `373B:128A` | 1,48 | PAW3955 Master |
| ATK Ghost Ultimate + | Compx | `373B:128B` | 1,49 | PAW3955 Master |
| ATK Ghost Ultimate | **BitMouse** | `373B:123A` | 1,3 | PAW3950 Ultra |

Les USB ci-dessus sont ceux de la souris branchée par câble ; en sans-fil on
voit le dongle, et c'est la poignée de main (`0x01`) qui donne CID et MID.
La table complète des modèles Compx est dans `src/protocol/atkModels.ts`
(139 modèles, clé « CID,MID »). Elle ne vaut que derrière le vendor ID
`0x373B` : l'ATK X1 Ultimate 2.0 a le MID 10, comme la Pulsar X2 V2.

## Compx : même carte mémoire que Bibimbap ✅

Les commandes, les adresses et les types de boutons du pilote ATK sont ceux de
`PROTOCOLE.md` : polling à 0 (`1/2/4/8/16/32/64`), nombre de paliers à 2,
palier courant à 4, LOD à 10, paliers DPI à 12, couleurs à 44, boutons à
96 + 4·i, debounce à 169, Motion Sync à 171, raccourcis à 256 + 32·i, macros à
768 + 384·i, table du PAW3955 à 6912 + 6·i. En plus chez ATK : sensibilité
dynamique à 6960, délai de molette à 227.

### DPI : selon le capteur

- **PAW3955 Master** : table à 6912, le format de la F01 (déjà décodé).
- **Les autres** : 8 paliers de 4 octets à 12 + 4·i, `[x, y, drapeaux, checksum]`,
  la somme des 4 octets vaut `0x55`. Drapeaux : bits 2-3 = poids forts de x,
  bits 6-7 = poids forts de y, bit 0 / bit 4 = valeur doublée (x / y),
  bit 1 / bit 5 = plage haute (x / y).

| Capteur | Valeur du palier (brut sur 10 bits) |
|---|---|
| PAW3950 Ultra | plage basse : `(brut + 1) × 10` (10 à 10 000) ; plage haute : `brut × 50 + 10 050` ; doublée au-delà de 30 000 |
| PAW3950, PAW3950 DM, PAW3395, PAW3395 Ultra | `(brut + 1) × 50`, doublée au-delà de 30 000 |
| CORE26K | `(brut + 1) × 50`, ou `× 100` en plage haute |
| PAW3311, PAW3315, PAW3395 SE, PAW3320 | table de correspondance du pilote, **non reprise** : DPI affichés faux |

Implémentation et tests : `src/protocol/atk.ts`, `src/protocol/atk.test.ts`.

## Écriture : ouverte pour la Ghost Ultimate + 🧪

Pour les ATK à capteur PAW3955 Master, `src/protocol/atk.ts` sait écrire :

| Réglage | Adresse | Encodage | Vérifié en réel |
|---|---|---|---|
| Paliers DPI (1 à 8) | 6912 + 6·i | `valeur − 1` sur 16 bits ; `valeur / 2 − 1` et drapeau `0x11` dès 40 000 | ✅ 2026-12-01 |
| Nombre de paliers, palier actif | 2, 4 | paire | ✅ |
| Polling | 0 | `1/2/4/8/16/32/64` | ✅ |
| Antirebond | 169 | ms, valeurs d'ATK Hub : 0, 1, 2, 4, 8, 15, 20 | ✅ |
| Motion Sync, ligne droite, ripple | 171, 175, 177 | 0/1 | ✅ |
| LOD | 10 | 1 à 11 = 0,7 à 1,7 mm (6 = 1,2 mm lu en réel) | 🧪 écriture |
| Veille | 173 et 183 (délai), 181 = 1 | secondes / 10 ; 30 s, 1, 2, 3, 5, 20, 25, 30 min | 🧪 écriture |
| Boutons (6) | 96 + 4·i | comme la X2 V2 : `01 masque` clic, `02 01` DPI, `00` désactivé | 🧪 |
| Raccourci clavier | 256 + 32·i | enregistrement comme la X2 V2 ; l'emplacement vaut `05 00 00` (sans adresse, contrairement à la X2 V2) | 🧪 |

Ordre des boutons dans le pilote ATK : gauche, droit, molette, latéral 1,
latéral 2, dessous. Tout le reste (macros, éclairage, couleurs des paliers) est
refusé par le transport. Seul le modèle « 1,49 » est dans `ATK_VERIFIED`. Pour
en ouvrir un autre, comparer d'abord une lecture réelle avec ATK Hub, puis y
ajouter son « CID,MID ». Chaque écriture est relue et vérifiée.

## Reste à faire, souris en main 🧪

1. Vérifier CID, MID et valeurs lues contre ATK Hub.
2. Ghost Ultimate + : confirmer en réel le LOD, la veille, les boutons et surtout
   qu'un raccourci clavier se déclenche bien. À ajouter : taux d'échantillonnage
   du capteur, longue distance, macros, éclairage.
3. PAW3950 Ultra : écriture à faire (pas de 10, plage haute).
4. Les 8 paliers et les boutons au-delà de 5 ne sont pas encore affichés à part.
