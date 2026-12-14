import { categories, methods, dateKey } from './model.js'

// This collection only lives in the preview tab.
export function example() {
  const today = new Date()
  const entries = [
    ['Café y medialunas', 4800, 0, 0], ['Viaje en Uber', 6350, 1, 4],
    ['Supermercado', 53240.50, 0, 1], ['Spotify', 3990, 4, 0],
    ['Librería', 16800, 3, 2], ['Internet', 23970, 5, 3],
    ['Cena con amigos', 28700, 0, 3], ['Expensas', 72000, 2, 3],
    ['Entradas de cine', 12700, 4, 0], ['Carga SUBE', 14500, 1, 4],
    ['Verdulería', 11800, 0, 2], ['Zapatillas', 45000, 3, 1],
    ['Luz', 27450, 5, 3], ['Nafta', 35000, 1, 0]
  ]
  return entries.map(([title, amount, cat, method], i) => {
    const day = new Date(today)
    day.setDate(Math.max(1, today.getDate() - Math.floor(i * .75)))
    return {id: entries.length - i, title, cents: Math.round(amount * 100),
      category: categories[cat], method: methods[method], date: dateKey(day)}
  })
}
