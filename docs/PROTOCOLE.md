# Protocole « Bibimbap » des souris Pulsar (report ID 8)

> ⚠️ Ce protocole n'est **pas** celui du dongle Feinmann 8K `3710:5404`
> (la F01 vendue avec le dongle 8K), qui parle le protocole Fusion : voir
> [`PROTOCOLE-FUSION.md`](PROTOCOLE-FUSION.md). Il concerne les souris gérées
> par le pilote web Bibimbap, dont une F01 de MID 101 (autre révision).

Reconstitué en lisant le pilote web officiel **Bibimbap**
(`https://bbb.pulsar.gg/cMouse/`, version 1.3.12, septembre 2026), dans un but
d'interopérabilité. Aucun code de Pulsar n'est copié dans ce dépôt.

Statut : ✅ vérifié dans le code du pilote · 🧪 à confirmer sur la vraie souris.

## Identification

| | |
|---|---|
| Vendor ID | `0x3710` (et `0x3554` pour certains modèles ; `0x373B` pour les souris ATK à puce Compx, même protocole, 🧪 lecture seule : voir [`PROTOCOLE-ATK.md`](PROTOCOLE-ATK.md)) |
| Product ID dongle 8K | `0x5406` (liste complète dans `cfg.json` du pilote) |
| Canal de config | collection HID avec **1 rapport d'entrée et 1 de sortie, report ID 8** |
| MID Feinmann F01 | `101` (renvoyé par la poignée de main) |
| Micro souris | nRF52833, capteur **PAW3955** |
| Firmware publié | souris v5.09 (septembre 2026) |

## Trame

16 octets, envoyés par `sendReport(8, trame)`. La réponse arrive en rapport
d'entrée ID 8, même format, avec la commande en écho.

```
[0] commande   [1] statut (réponse : 0 = OK, 1 = non supporté)
[2] adresse haute  [3] adresse basse  [4] longueur (≤ 10)
[5..14] données    [15] somme de contrôle
```

**Somme de contrôle** : `trame[15] = (0x55 - somme(trame[0..14]) - 8) & 0xFF`,
autrement dit la somme des 16 octets + le report ID vaut `0x55` modulo 256. ✅

Le pilote considère une réponse valide si les 3 premiers octets (5 pour une
lecture mémoire) sont identiques à la requête, ou si le statut vaut 1. Il
réessaie 5 fois, avec un délai d'attente d'environ 200 ms. ✅

## Commandes

| Code | Nom | Requête | Réponse |
|---|---|---|---|
| `0x01` | EncryptionData (poignée de main) | 4 octets aléatoires + 4 zéros, long. 8 | `[9]` CID, `[10]` MID, `[11]` type de connexion, `[12]` type de dongle |
| `0x02` | PCDriverStatus | `[5]` = 1 (pilote ouvert) / 0 | — |
| `0x03` | DeviceOnLine | `[5]` = 1 (garder éveillée) / 0 (fin) | `[5]` 1 = souris en ligne, `[6..8]` adresse radio, `[9]` 1 = occupée (réessayer) |
| `0x04` | BatteryLevel | — | `[5]` %, `[6]` 1 = en charge, `[7..8]` tension en mV (big-endian) |
| `0x05` / `0x06` | Appairage dongle / état | ⚠️ non utilisé | |
| `0x07` | WriteFlashData | adresse, longueur, ≤ 10 octets | écho |
| `0x08` | ReadFlashData | adresse, longueur | `[5..]` données |
| `0x09` | ClearSetting (réinitialisation d'usine) | — | |
| `0x0A` | StatusChanged (notification de la souris) | — | `[5]`, `[6]` : masques de ce qui a changé (DPI, polling, LOD…) |
| `0x0E` / `0x0F` | Lire / choisir le profil | `[5]` profil | `[5]` profil |
| `0x12` | ReadVersionID | — | `v[5].hex([6])`, ex. `05 09` → v5.09 |
| `0x16` / `0x17` | Longue portée : écrire / lire | `[5]` 0/1 | `[5]` |
| `0x1D` | Version du dongle | — | comme `0x12` |
| `0x2B` | RSSI | — | `[5]` |
| `0x0B` `0x0C` `0x0D` `0x11` | VID/PID, descripteur USB, **mode mise à jour**, mode MTK | ⛔ **interdites** dans notre code | |

Types de connexion (`[11]` de la poignée de main) : 0 = sans fil 1K,
1 = sans fil 4K, 4 = sans fil 2K, 5 = sans fil 8K, 2 = filaire 1K, 3 = filaire 8K.

### Séquence du pilote officiel

1. `open()`, puis poignée de main `0x01`
2. `0x03` avec `[5]=1` jusqu'à ce que `[9] != 1`
3. lecture mémoire `0..255`, puis `6912..6959` (DPI du 3955)
4. `0x04` batterie, `0x0E` profil, `0x12` version, `0x1D` dongle
5. `0x03` avec `[5]=0`
6. ensuite : batterie toutes les 5 s, et relecture ciblée sur `0x0A`

## Mémoire de configuration

Les réglages simples sont des **paires** `[valeur, 0x55 - valeur]`. Écrire un
réglage = écrire ces 2 octets avec `0x07`. Une paire incohérente veut dire
« non supporté » ou « jamais écrit ».

| Adresse | Réglage | Encodage |
|---|---|---|
| 0 | Polling | 1/2/4/8 → 1000/500/250/125 Hz ; 16/32/64 → 2000/4000/8000 Hz |
| 2 | Nombre de paliers DPI actifs | 1..8 |
| 4 | Palier DPI courant | index à partir de 0 |
| 10 | LOD | 1 = 1 mm, 2 = 2 mm 🧪 |
| 12 + 4·i | DPI (autres capteurs) | *inutilisé sur la F01* |
| 44 + 4·i | Couleur du palier i | R, V, B, checksum |
| 76 / 78 / 80 / 82 | Effet LED DPI : mode / luminosité / vitesse / actif | luminosité : 1..10 ↔ 16, 30, 60, 90, 128, 150, 180, 210, 230, 255 |
| 96 + 4·i | Fonction du bouton i | type, valeur haute, valeur basse, checksum |
| 160..167 | Éclairage | mode, R, V, B, vitesse, luminosité, checksum ; `167` = actif |
| 169 | Debounce | ms (max. 15 pour la F01) |
| 171 | Motion Sync | 0/1 |
| 173 | Veille | unité 🧪 (défaut 6) |
| 175 / 177 | Angle snapping / Ripple | 0/1 |
| 181 / 183 | Mode performance : actif / niveau | |
| 185 | Mode capteur | 🧪 |
| 189 / 191 | Réglage d'angle / actif | octet signé (degrés) |
| 215 / 217 | Économie batterie : seuil % / délai | |
| 231 | Ventilateur (la F01 est dans `FanMIDList`) | 🧪 |
| 256 + 32·i | Raccourci clavier du bouton i | |
| 768 + 384·i | Macro du bouton i | nom UTF-8 (≤ 30), puis événements de 5 octets |
| **6912 + 6·i** | **DPI du palier i (PAW3955)** | voir ci-dessous |

### DPI du PAW3955

Bloc de 6 octets : `[xBas, xMilieu, yBas, yMilieu, drapeaux, checksum]`.

- valeur brute sur 18 bits : `x = xBas | xMilieu<<8 | ((drapeaux>>2)&3)<<16` (y : `>>6`)
- `DPIex` de x = `drapeaux & 3`, de y = `(drapeaux>>4) & 3`
- 50..42000 DPI : brut = `dpi - 1`, DPIex = 0 (pas de 1)
- 42002..84000 DPI : brut = `dpi/2 - 1`, DPIex = 1 (pas de 2)
- checksum : la somme des 6 octets vaut `0x55`

Implémentation et tests : `src/protocol/decode.ts`.

### Boutons (type de fonction)

0 désactivé · 1 bouton souris (`0x0100` gauche, `0x0200` droit, `0x0400` molette,
`0x0800` précédent, `0x1000` suivant) · 2 changement de DPI · 3 molette
gauche/droite · 4 tir rapide · 5 raccourci clavier · 6 macro · 7 changement
de polling · 8 éclairage · 9 profil · 10 DPI verrouillé · 11 molette haut/bas.

## Règles de sécurité de notre code

- Jamais de mise à jour du firmware, ni de changement de VID/PID ou des descripteurs USB.
- Les écritures ne passeront que par des fonctions typées qui valident les
  plages de valeurs (pas d'écriture brute à une adresse quelconque).
- Chaque écriture est relue pour vérification.
