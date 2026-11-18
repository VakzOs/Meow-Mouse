// Constantes du protocole HID des souris Pulsar (famille « cMouse » de Bibimbap).
// Voir docs/PROTOCOLE.md pour le détail.

// 0x373b : ATK (même protocole ; lecture seule tant que le modèle n'est pas vérifié en réel).
export const VENDOR_IDS = [0x3710, 0x3554, 0x373b] as const

/** Report ID du canal de configuration (entrée et sortie). */
export const REPORT_ID = 8

/** Taille d'une trame (hors report ID). */
export const FRAME_SIZE = 16

/** Nombre maximal d'octets de données par trame. */
export const MAX_PAYLOAD = 10

export const Cmd = {
  EncryptionData: 0x01,
  PCDriverStatus: 0x02,
  DeviceOnLine: 0x03,
  BatteryLevel: 0x04,
  DongleEnterPair: 0x05,
  GetPairState: 0x06,
  WriteFlashData: 0x07,
  ReadFlashData: 0x08,
  ClearSetting: 0x09,
  StatusChanged: 0x0a,
  SetDeviceVidPid: 0x0b,
  SetDeviceDescriptorString: 0x0c,
  EnterUsbUpdateMode: 0x0d,
  GetCurrentConfig: 0x0e,
  SetCurrentConfig: 0x0f,
  ReadCIDMID: 0x10,
  EnterMTKMode: 0x11,
  ReadVersionID: 0x12,
  Set4KDongleRGB: 0x14,
  Get4KDongleRGBValue: 0x15,
  SetLongRangeMode: 0x16,
  GetLongRangeMode: 0x17,
  SetPulsarDongleLightParam: 0x18,
  GetPulsarDongleLightParam: 0x19,
  GetDongleVersion: 0x1d,
  GetRSSIValue: 0x2b,
} as const

/**
 * Commandes qui peuvent bloquer ou dénaturer la souris (mise à jour du firmware,
 * changement d'identifiants USB…). Le transport refuse de les envoyer.
 */
export const FORBIDDEN_CMDS: ReadonlySet<number> = new Set([
  Cmd.SetDeviceVidPid,
  Cmd.SetDeviceDescriptorString,
  Cmd.EnterUsbUpdateMode,
  Cmd.EnterMTKMode,
])

/** Adresses dans la mémoire de configuration (« flash ») de la souris. */
export const Addr = {
  ReportRate: 0,
  MaxDpiStage: 2,
  CurrentDpi: 4,
  LOD: 10,
  DpiValue: 12,
  DpiColor: 44,
  DpiEffectMode: 76,
  DpiEffectBrightness: 78,
  DpiEffectSpeed: 80,
  DpiEffectState: 82,
  KeyFunction: 96,
  Light: 160,
  DebounceTime: 169,
  MotionSync: 171,
  SleepTime: 173,
  Angle: 175,
  Ripple: 177,
  MovingOffLight: 179,
  PerformanceState: 181,
  Performance: 183,
  SensorMode: 185,
  AngleTune: 189,
  AngleTuneState: 191,
  PowerSaveBattery: 215,
  PowerSaveTime: 217,
  FanMode: 231,
  ShortcutKey: 256,
  Macro: 768,
  Sensor3955Dpi: 6912,
} as const

/** Taille de l'image mémoire lue par le pilote officiel. */
export const FLASH_SIZE = 8192

/** Type de connexion renvoyé par la poignée de main. */
export const CONNECTION_TYPES: Record<number, { wired: boolean; maxRate: number; label: string }> = {
  0: { wired: false, maxRate: 1000, label: 'Sans fil 1 kHz' },
  1: { wired: false, maxRate: 4000, label: 'Sans fil 4 kHz' },
  2: { wired: true, maxRate: 1000, label: 'Filaire 1 kHz' },
  3: { wired: true, maxRate: 8000, label: 'Filaire 8 kHz' },
  4: { wired: false, maxRate: 2000, label: 'Sans fil 2 kHz' },
  5: { wired: false, maxRate: 8000, label: 'Sans fil 8 kHz' },
}

/** Type de fonction d'un bouton (premier octet d'une entrée de KeyFunction). */
export const KeyType: Record<number, string> = {
  0: 'Désactivé',
  1: 'Bouton souris',
  2: 'Changement de DPI',
  3: 'Molette gauche/droite',
  4: 'Tir rapide',
  5: 'Raccourci clavier',
  6: 'Macro',
  7: 'Changement de polling',
  8: 'Éclairage',
  9: 'Changement de profil',
  10: 'DPI verrouillé (sniper)',
  11: 'Molette haut/bas',
}

/** Valeurs « bouton souris » (type 1). */
export const MouseButton: Record<number, string> = {
  0x0100: 'Clic gauche',
  0x0200: 'Clic droit',
  0x0400: 'Clic molette',
  0x0800: 'Précédent',
  0x1000: 'Suivant',
}

/** Identifiant modèle (MID) de la Feinmann F01. */
export const FEINMANN_F01_MID = 101
