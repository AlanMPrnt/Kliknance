const paths = {
  edit:'M14 5l5 5M4 15 16 3q1-1 2 0l3 3q1 1 0 2L9 20l-6 1Z',
  copy:'M9 8h10q2 0 2 2v9q0 2-2 2H9q-2 0-2-2v-9q0-2 2-2ZM3 15V5q0-2 2-2h10',
  target:'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-4 1v3h3',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6 6 18',
  prev:'M15 6l-6 6 6 6', next:'M9 6l6 6-6 6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  moon:'M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.6 1.6M18.4 18.4 20 20M4 20l1.6-1.6M18.4 5.6 20 4',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM3 10h18M8 3v4m8-4v4M8 15h2m4 0h2',
  chart:'M10 3a9 9 0 1 0 11 11H10ZM14 2v8h8a9 9 0 0 0-8-8Z',
  search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM16 16l5 5',
  filter:'M3 7h9m5 0h4M3 17h4m5 0h9M17 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM12 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  more:'M5 12h.2m6.7 0h.2m6.7 0h.2',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  eye:'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  hidden:'M3 3l18 18M4 9l-2 3q6 9 14 6m4-3 2-3q-6-9-14-6',
  receipt:'M5 21V3l3.5 2L12 3l3.5 2L19 3v18l-3.5-2-3.5 2-3.5-2zM9 10h6m-6 4h4',
  0:'M4 3v6q0 3 3 3t3-3V3M7 3v18M19 21V3q-5 2-5 12h5',
  1:'M3 16V9l2-5h14l2 5v7H3ZM3 10h18M6 13h2m8 0h2M5 16v3h2v-3m10 0v3h2v-3',
  2:'M3 10l9-8 9 8v11h-7v-7h-4v7H3Z',
  3:'M5 7h14l2 14H3ZM9 10V6a3 3 0 0 1 6 0v4',
  4:'M9 17V6l11-3v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0Zm11-2a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0Z',
  5:'M14 2 4 14h7l-1 8 10-12h-7Z',
  6:'M8 3h8v5h5v8h-5v5H8v-5H3V8h5Z',
  7:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  8:'M3 4h9l10 10-8 8L3 11ZM8 8h.5'
}
export function icon(name, size = 19) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'more' ? 3 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}
