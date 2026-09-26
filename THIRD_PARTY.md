# Crédits

## pulsar-mouse-linux

La connaissance du protocole « Fusion » (`src/fusion/`, `docs/PROTOCOLE-FUSION.md`)
vient du pilote `feinmann8k.py` de
<https://github.com/packerlschupfer/pulsar-mouse-linux> (contributeurs :
packerlschupfer, harveywuk et autres).

```
MIT License

Copyright (c) 2026 Packerlschupfer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Polices

`src/fonts/` contient des sous-ensembles WOFF2 (latin, latin-ext) de :

- **Archivo** (police variable, graisses 100 à 900, largeurs 62 à 125 %) — Copyright 2019 The Archivo
  Project Authors (<https://github.com/Omnibus-Type/Archivo>) ;
- **JetBrains Mono** — Copyright 2020 The JetBrains Mono Project Authors
  (<https://github.com/JetBrains/JetBrainsMono>).

Les deux sont sous licence SIL Open Font License 1.1
(<https://openfontlicense.org>) : utilisation, modification et redistribution
libres, y compris embarquées dans un logiciel, sans vente séparée des polices.

## fengari

Moteur Lua des scripts (`electron/lua/`) : <https://github.com/fengari-lua/fengari>,
licence MIT — Copyright © 2017-2019 Benoit Giannangeli, © 2017-2025 Daurnimator,
© 1994–2017 Lua.org, PUC-Rio. Texte complet dans `node_modules/fengari/LICENSE`.

L'API des scripts reprend les noms de fonctions documentés par Logitech pour
LGS / G HUB, pour que les scripts existants fonctionnent tels quels.
Pulsar-Vak n'est pas affilié à Logitech.

## Formats de macros d'autres logiciels

Pulsar/Vak lit les fichiers de macros exportés par Razer Synapse, Corsair
iCUE, Bloody / A4Tech (éditeur Oscar) et Sharkoon, pour les convertir. Il
n'est affilié à aucune de ces marques ; les formats ont été reconstitués à
partir de fichiers publics.

