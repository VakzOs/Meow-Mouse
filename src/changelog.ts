// Nouveautés affichées après une mise à jour (fenêtre « Nouveautés »).
// Une entrée par version, la plus récente en premier.

export interface Release {
  version: string
  items: string[]
}

export const CHANGELOG: Release[] = [
  {
    version: '0.35.4',
    items: [
      'ATK Ghost Ultimate + : LOD réglable de 0,7 à 1,7 mm (page Performance), mise en veille (page Énergie) et boutons réaffectables (clics, changement de DPI, désactivé, raccourci clavier).',
      'ATK Ghost Ultimate + : le LOD s’affiche maintenant en millimètres, comme dans ATK Hub.',
    ],
  },
  {
    version: '0.35.3',
    items: [
      'ATK Ghost Ultimate + : la page Performance devient modifiable (paliers DPI jusqu’à 50 000, palier actif, polling, antirebond, Motion Sync, angle snapping, ripple). Chaque écriture est relue sur la souris. Le reste est encore en lecture seule.',
      'Souris ATK : le LOD n’est plus affiché avec une valeur fausse, et la ligne « Économie batterie » inexistante est retirée.',
    ],
  },
  {
    version: '0.35.2',
    items: [
      'Souris ATK à capteur PAW3955 Master (Ghost Ultimate +…) : l’écriture des DPI, du polling, du debounce et des réglages du capteur est prête, mais reste verrouillée tant qu’elle n’a pas été vérifiée sur la vraie souris. Rien ne change à l’usage pour l’instant.',
    ],
  },
  {
    version: '0.35.1',
    items: [
      'Souris ATK : le modèle et le capteur sont reconnus (139 modèles, dont les Ghost), et les DPI sont décodés selon le capteur. Toujours en lecture seule.',
      'Souris ATK d’une autre puce (BitMouse, Evision, Holtek, Hechi) : un message clair explique qu’elles ne sont pas encore gérées.',
      'Sécurité : une ATK portant le même numéro de modèle que la X2 V2 n’est plus prise pour elle (aucune écriture possible).',
    ],
  },
  {
    version: '0.35.0',
    items: [
      'L’appli s’appelle MEOW/MOUSE. Les outils deviennent MEOW/SCRIPT, MEOW/SCOPE, MEOW/CROSS et MEOW/TEST. Tes réglages, profils, scripts et sauvegardes sont conservés.',
      'Nouveau menu Réglages : chaque outil peut être coupé. Il disparaît alors du menu et ne fait plus rien (loupe, réticule, scripts et leurs raccourcis), sans perdre ses réglages.',
    ],
  },
  {
    version: '0.34.0',
    items: [
      'Souris ATK (Blazing Sky…) : reconnues et lues (modèle, batterie, firmware, réglages), en lecture seule. L’écriture des réglages viendra modèle par modèle, une fois le format vérifié sur la vraie souris.',
    ],
  },
  {
    version: '0.33.5',
    items: [
      'X2 V2 : batterie comme pour la F01, avec le pourcentage donné par la souris. Le calcul d’après la tension et son lissage inventaient une courbe (57 % après une heure, 57 → 59 % au débranchement) : abandonnés. Seuls les petits tremblements à contre-sens sont ignorés.',
      'X2 V2 : estimations et historique repartent de zéro sur ces vraies mesures.',
    ],
  },
  {
    version: '0.33.4',
    items: [
      'X2 V2 : estimations comme pour la F01. Autonomie restante sur batterie (« ~ restantes ») et temps jusqu’à 100 % en charge, avec des mesures propres à cette souris (plus de mélange avec la F01).',
    ],
  },
  {
    version: '0.33.3',
    items: [
      'X2 V2 : plus de saut de batterie au branchement du câble. Le niveau est suivi par souris (dongle et câble confondus), et en charge la surtension (environ +10 points) est compensée comme dans le pilote Pulsar.',
      'X2 V2 : historique de la batterie (graphique 24 h / 7 jours) dans Énergie, comme pour la F01.',
    ],
  },
  {
    version: '0.33.2',
    items: [
      'X2 V2 : batterie calculée comme le pilote Pulsar, d’après la tension, puis lissée. Plus de sauts (50 → 25 %) : hors charge, elle ne remonte pas et baisse progressivement. Relue comme la F01 : chaque seconde, toutes les 10 s en jeu, en pause page cachée (page web).',
      'X2 V2 : le debounce passe dans Performance, carte Capteur, comme pour la F01.',
    ],
  },
  {
    version: '0.33.1',
    items: [
      'X2 V2 : macros en « N fois » seulement (1 à 250). Le firmware de la souris ignore les modes « tant que maintenu » et « jusqu’au prochain appui » du pilote web Pulsar : ils sont retirés.',
    ],
  },
  {
    version: '0.33.0',
    items: [
      'Pulsar X2 V2 : macros. Une macro clavier par bouton (droit, molette, latéraux, bouton DPI), enregistrée au clavier avec Ctrl, Maj, Alt et Win. Elle est rangée dans la souris et marche sans l’appli.',
      'X2 V2 : répétition N fois (1 à 250), tant que le bouton est maintenu, ou jusqu’au prochain appui ; « Retirer » rend au bouton son action d’usine.',
    ],
  },
  {
    version: '0.32.1',
    items: [
      'X2 V2 : la carte d’éclairage devient « Témoin DPI ». La souris n’a pas d’autre LED : la couleur à part, sans effet, est retirée ; effet, luminosité et vitesse s’appliquent au témoin.',
    ],
  },
  {
    version: '0.32.0',
    items: [
      'Pulsar X2 V2 : éclairage réglable. LED éteinte, fixe ou en respiration, couleur, luminosité (10 crans), vitesse de respiration et couleur de chaque palier DPI.',
    ],
  },
  {
    version: '0.31.0',
    items: [
      'Pulsar X2 V2 : boutons réglables. Clics, changement de DPI, raccourci clavier ou désactivé, pour les deux boutons latéraux, le droit, la molette et le bouton DPI. Le bouton gauche est verrouillé par sécurité ; bouton « Rétablir les boutons d’usine ».',
    ],
  },
  {
    version: '0.30.2',
    items: [
      'Page web : après un changement de polling ou un rebranchement, le navigateur retire l’autorisation du dongle. Un bouton « Reconnecter la souris » s’affiche, avec l’explication, au lieu d’une erreur. L’appli de bureau reste automatique.',
    ],
  },
  {
    version: '0.30.1',
    items: [
      'X2 V2 : le changement de polling ne fait plus d’erreur. Le dongle redémarre sa liaison, l’appli attend son retour, se reconnecte et vérifie.',
      'Souris ou dongle débranché puis rebranché (ou passage du dongle au câble) : relu automatiquement, aussi dans la page web, sans cliquer sur « Relire ».',
    ],
  },
  {
    version: '0.30.0',
    items: [
      'Pulsar X2 V2 : réglages modifiables. Paliers DPI (jusqu’à 4, de 50 à 26000), palier actif, polling, LOD, Motion Sync, Angle snapping, Ripple control, debounce et veille. Chaque écriture est relue et vérifiée.',
      'Pulsar X2 V2 : l’appli relit toute seule quand tu changes de palier avec le bouton DPI de la souris.',
    ],
  },
  {
    version: '0.29.4',
    items: [
      'Pulsar X2 V2 reconnue : paliers DPI lus au bon format (ils affichaient 1048576), veille en minutes. Toujours en lecture seule.',
    ],
  },
  {
    version: '0.29.3',
    items: [
      'CROSS/VAK : le viseur reste au centre du cadre et c’est l’image qu’on déplace dessous (glisser, clic, flèches), comme à l’écran.',
      'CROSS/VAK : chaque image garde son propre point de visée et sa taille ; on les retrouve en la choisissant de nouveau.',
    ],
  },
  {
    version: '0.29.2',
    items: [
      'CROSS/VAK : baguette moins agressive. Elle ne traverse plus les zones déjà effacées (les contours noirs restent) ; tolérance à 6 % par défaut.',
      'CROSS/VAK : nouveaux pinceaux « Gomme » (effacer à la main) et « Restaurer » (remettre l’image d’origine), taille réglable. Clic droit glissé pour se déplacer.',
    ],
  },
  {
    version: '0.29.1',
    items: [
      'CROSS/VAK : point de visée dans un grand cadre, avec zoom jusqu’à ×16 (molette ou boutons), déplacement en glissant, « Zoom sur le point » et réglage au pixel avec les flèches (Maj : 10 px).',
      'CROSS/VAK : gomme magique pour effacer le fond d’une image. Clic sur le fond, tolérance réglable, Ctrl + Z pour annuler, puis Enregistrer.',
    ],
  },
  {
    version: '0.29.0',
    items: [
      'CROSS/VAK : réticules image. Colle le lien d’un réticule du Workshop Steam de Crosshair X, ou importe une image (PNG, GIF, WebP, JPEG).',
      'CROSS/VAK : bibliothèque d’images, point de visée choisi d’un clic sur l’image, taille réglable ; la forme peut rester par-dessus ou être retirée (« Aucune »).',
    ],
  },
  {
    version: '0.28.3',
    items: [
      'TEST/VAK : mesure précise comptée par tranches de 50 ms ; Windows livrant les rapports par paquets, l’ancien calcul montait à 9-11 kHz.',
      'Bulle batterie : l’alerte s’affiche à 20 % et 10 % pile (et plus seulement en dessous).',
    ],
  },
  {
    version: '0.28.2',
    items: [
      'TEST/VAK : mesure précise calculée sur l’intervalle médian (les passages lents ne la font plus baisser) et horodatages à 5 µs dans l’appli.',
      'TEST/VAK : vitesse minimale à tenir selon ton polling et ton DPI (à 8K et 800 DPI : plus de 26 cm/s).',
    ],
  },
  {
    version: '0.28.1',
    items: [
      'TEST/VAK : « Mesure précise » (souris capturée 5 s en mouvement brut) pour lire les vrais 4K/8K. La mesure en arrière-plan est retirée : Windows 11 la limite à ~125 Hz.',
      'TEST/VAK : les allers-retours de molette ne comptent plus comme crans à contresens ; seul un cran isolé, suivi d’un retour immédiat au sens initial, est signalé.',
    ],
  },
  {
    version: '0.28.0',
    items: [
      'TEST/VAK : fréquence réelle mesurée par Windows (jusqu’à 8000 Hz), avec maximum, gigue et régularité.',
      'TEST/VAK : graphique de la fréquence en direct sur 30 s.',
      'TEST/VAK : zone de tracé pour voir lissage, angle snapping et tremblements du capteur.',
      'TEST/VAK : détection des crans de molette à contresens (molette usée).',
      'TEST/VAK : rapport exportable (fichier texte) avec tous les résultats.',
    ],
  },
  {
    version: '0.27.1',
    items: ['Le testeur de souris s’appelle TEST/VAK (bleu, comme le logo).'],
  },
  {
    version: '0.27.0',
    items: [
      'Scripts Lua renommés SCRIPT/VAK (vert), placés au-dessus de SCOPE/VAK.',
      'Plusieurs scripts par profil (nouveau, dupliquer, importer, supprimer), un seul actif à la fois ; tes scripts actuels sont repris en « Script 1 ».',
      'Changement de script à la volée : un raccourci par script, « script suivant » et « activer / désactiver », avec une bulle à l’écran.',
      'Une macro importée (Razer, Corsair, Bloody…) devient un nouveau script au lieu de remplacer l’actuel.',
    ],
  },
  {
    version: '0.26.1',
    items: ['Seule la page défile : la barre latérale reste en place, et chaque section repart du haut.'],
  },
  {
    version: '0.26.0',
    items: [
      'Moins de latence en jeu : les boutons de la souris sont lus en Raw Input, sans passer sur le trajet de la souris. Le crochet souris n’est plus installé que pour bloquer (molette pendant la loupe, bouton bloqué par un script).',
      'En jeu, la batterie est relue toutes les 10 s au lieu de chaque seconde.',
    ],
  },
  {
    version: '0.25.0',
    items: [
      'CROSS/VAK : réticule à l’écran (point, croix, cercle…), réglable et activable jeu par jeu depuis Jeux.',
      'SCOPE/VAK : la molette change le grossissement pendant que la loupe est ouverte (option).',
      'Historique de la batterie : graphique sur 24 h ou 7 jours dans Énergie.',
      'Nouveautés : cette fenêtre, affichée après chaque mise à jour.',
    ],
  },
  {
    version: '0.24.1',
    items: ['SCOPE/VAK activable jeu par jeu (interrupteur rouge dans Jeux), nom en police du logo.'],
  },
  {
    version: '0.23.1',
    items: [
      'SCOPE/VAK : moteur Windows à faible latence (loupe intégrée à Windows), contour propre, page en rouge.',
    ],
  },
  {
    version: '0.22.2',
    items: ['SCOPE/VAK : loupe à l’écran type Scope X (clic droit maintenu), ronde, contour rouge, jusqu’à 165 images/s.'],
  },
  {
    version: '0.21.2',
    items: [
      'Alerte batterie en bulle (réglable dans Énergie, bouton « Essayer »).',
      'Qualité du signal sans fil : barre bleue sous la batterie, moyenne sur 4 s.',
    ],
  },
  {
    version: '0.20.2',
    items: [
      'Raccourcis des profils choisis au clavier (Jeux → Raccourcis des profils).',
      'Bulle de profil immédiate, sans retour en arrière ; batterie à 255 % filtrée.',
      'Mises à jour plus rapides (dépendances réinstallées seulement si elles changent).',
    ],
  },
  {
    version: '0.18.1',
    items: [
      'Bulle à l’écran au changement de DPI ou de profil.',
      'Autonomie restante sur batterie, rappel « Mise à jour disponible », sauvegarde des 6 profils.',
      'Testeur : DPI réel, régularité du polling, debounce conseillé.',
    ],
  },
]

/** Compare deux versions « a.b.c » (négatif si a < b). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

/** Versions arrivées depuis `seen` (exclue), jusqu'à `current` (incluse). */
export function releasesSince(seen: string, current: string, log: Release[] = CHANGELOG): Release[] {
  return log.filter((r) => compareVersions(r.version, seen) > 0 && compareVersions(r.version, current) <= 0)
}
