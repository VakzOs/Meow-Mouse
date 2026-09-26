// Petit lecteur XML (sans dépendance, marche aussi dans les tests Node) :
// balises, texte, attributs, balises auto-fermantes, commentaires, CDATA.
// Suffisant pour les fichiers de macros (Razer, iCUE, Bloody).

export interface XmlNode {
  name: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&')

export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' }
  const stack = [root]
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src.replace(/^﻿/, '')))) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) top.text += m[1]
    else if (m[2]) {
      if (stack.length > 1 && top.name === m[2]) stack.pop()
      else throw new Error(`XML invalide : </${m[2]}> inattendu`)
    } else if (m[3]) {
      const attrs: Record<string, string> = {}
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3] ?? '')
      const node: XmlNode = { name: m[3], attrs, children: [], text: '' }
      top.children.push(node)
      if (!m[5]) stack.push(node)
    } else if (m[6] !== undefined) top.text += decode(m[6])
  }
  if (stack.length > 1) throw new Error(`XML invalide : <${stack[stack.length - 1].name}> jamais fermé`)
  return root
}

/** Premier enfant direct portant ce nom (insensible à la casse). */
export const child = (n: XmlNode | undefined, name: string) => n?.children.find((c) => c.name.toLowerCase() === name.toLowerCase())
export const children = (n: XmlNode | undefined, name: string) => n?.children.filter((c) => c.name.toLowerCase() === name.toLowerCase()) ?? []
export const textOf = (n: XmlNode | undefined, name?: string) => (name ? child(n, name) : n)?.text.trim() ?? ''
export const numOf = (n: XmlNode | undefined, name: string) => {
  const v = Number(textOf(n, name))
  return Number.isFinite(v) ? v : null
}

/** Tous les descendants portant ce nom (parcours en profondeur). */
export function descendants(n: XmlNode, name: string): XmlNode[] {
  const out: XmlNode[] = []
  const walk = (x: XmlNode) => {
    for (const c of x.children) {
      if (c.name.toLowerCase() === name.toLowerCase()) out.push(c)
      walk(c)
    }
  }
  walk(n)
  return out
}
