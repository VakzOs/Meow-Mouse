// Types de library.cjs (bibliothèque MEOW/SCRIPT), pour les tests TypeScript.
export interface LibItem { id: string; name: string; block: string[]; key: string }
export interface LibProfile { enabled: boolean; active: string | null; scripts: LibItem[] }
export interface Library { version: 2; profiles: Record<number, LibProfile>; keys: { cycle: string; toggle: string } }
export const BLOCKABLE: string[]
export const PROFILES: number[]
export const MAX_SCRIPTS: number
export function cleanLibrary(v: unknown): Library
export function cleanProfile(v: unknown): LibProfile
export function migrate(raw: unknown, oldCode: (p: number) => string): { lib: Library; codes: { p: number; id: string; code: string }[] }
export function nextScript(profile: { active: string | null; scripts: { id: string }[] }): string | null
export function newId(): string
