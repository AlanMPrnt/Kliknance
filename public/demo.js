import { categories, methods, dateKey, shiftMonth, daysIn } from './model.js'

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
  const current = entries.map(([title, amount, cat, method], i) => {
    const day = new Date(today)
    day.setDate(Math.max(1, today.getDate() - Math.floor(i * .75)))
    return {id: entries.length - i, title, cents: Math.round(amount * 100),
      category: categories[cat], method: methods[method], date: dateKey(day)}
  })

  // Deterministic past months for the comparison view. Never written to SQLite.
  const history = []
  const prices = [
    [3900,7100,41960,3990,10800,23970,34500,68000,18500,9000,11000,18000,25300,40900],
    [3200,5200,47400,3790,25900,21000,19600,69500,13300,9700,8700,59900,21000,45000],
    [2900,6800,38200,3790,9750,21900,24300,65700,8000,12000,10200,39700,34800,42500]
  ]
  let id = current.length
  prices.forEach((amounts, offset)=>{
    const key = shiftMonth(dateKey(today).slice(0,7),-1-offset)
    const length = daysIn(key)
    amounts.forEach((value,i)=>{
      const base = current[i]
      const day = Math.max(1, Math.min(today.getDate(),length) - Math.floor((i+1)*.8))
      history.push({...base, id:++id, cents:value*100, date:key+'-'+String(day).padStart(2,'0')})
    })
    for (const day of [16,21,27]) {
      history.push({...current[day % 3], id:++id, cents:(day+offset)*90000,
        date:key+'-'+day})
    }
  })
  return [...current,...history.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id)]
}
