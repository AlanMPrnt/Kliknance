// A small, deterministic landscape. Everything is drawn locally at display resolution.
export function paint(canvas, dark) {
  const w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  const ratio = Math.min(devicePixelRatio, 2)
  canvas.width = w * ratio
  canvas.height = h * ratio
  const ctx = canvas.getContext('2d')
  const H = 300
  const W = w * H / h
  ctx.scale(canvas.width / W, canvas.height / H)
  let seed = 854
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const pick = (day, night) => dark ? night : day
  const grad = (top, bottom, colors) => {
    const g = ctx.createLinearGradient(0, top, 0, bottom)
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c))
    return g
  }
  function rect(x, y, dx, dy, color) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, dx, dy)
  }
  function disc(x, y, radius, color) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }
  const sky = pick(['#f1e6cf','#ffdfb5','#ffb986'], ['#101b33','#293958','#b07c74'])
  rect(0, 0, W, H, grad(0, 211, sky))
  const sun = W * .69
  if (dark) {
    for (let i = 0; i < 120; i++) {
      disc(random() * W, random() * 147, random() * .98, '#fff8dbab')
    }
  }
  disc(sun, 98, dark ? 38 : 53, pick('#fb562c','#ffe1a4'))
  if (dark) {
    for (let i = 0; i < 16; i++) {
      disc(sun + random()*40 - 20, 75 + random()*45, random()*5, '#ffcc752e')
    }
  }
  for (let i = 0; i < 34; i++) {
    const x = random() * W, y = random() * 129 + 14
    if (Math.abs(x - sun) < 52 && y < 100) continue
    const span = random() * 100 + 26
    for (let j = 0; j < 15; j++) {
      rect(x + random()*span*.6, y + random()*5, span*random()*.65, random()*1.8, pick('#fff5df34','#ffd6cf09'))
    }
  }

  // Each ridge has its own silhouette, with progressively finer rock edges.
  function ridge(points, color, roughness = 1, trees = 0, floor = H) {
    const heights = []
    let noise = 0
    for (let x = 0, j = 1; x <= Math.ceil(W); x++) {
      const t = x / W
      if (t > points[j][0] && j < points.length - 1) j++
      const [a, y] = points[j-1], [b, z] = points[j]
      noise = .87 * noise + (random() - .5) * 2.4
      heights.push(y + (z - y) * (t - a) / (b - a)
        + roughness * (noise + 2.7 * Math.sin(x * .053) + 1.3 * Math.cos(x * .16)))
    }
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, floor)
    heights.forEach((y, x) => ctx.lineTo(x,y))
    ctx.lineTo(W, floor)
    ctx.fill()
    if (trees) {
      for (let x = 0; x < W; x += 1 + random()*trees/7) {
        pine(x, heights[Math.floor(x)] + 3, (random() ** 2 + .3) * trees, color)
      }
    }
    return heights
  }
  function pine(x, y, size, color) {
    rect(x - size*.009, y - size, size*.018, size, color)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(x, y - size)
    for (let i = 1; i <= 12; i++) {
      const dy = size * i / 14, half = (.11 + random()*.13)*dy
      ctx.lineTo(x - half, y - size + dy)
      ctx.lineTo(x - half*.4, y - size + dy*.88)
    }
    for (let i = 12; i > 0; i--) {
      const dy = size * i / 14, half = (.11 + random()*.13)*dy
      ctx.lineTo(x + half, y - size + dy)
      ctx.lineTo(x + half*.4, y - size + dy*.88)
    }
    ctx.fill()
  }
  ridge([[0,130],[.26,99],[.43,126],[.55,92],[.62,136],[.69,155],[.78,99],[.81,111],[.9,62],[1,81]],
    pick('#e8a178','#815c69'),1.7)
  ridge([[0,160],[.35,115],[.42,82],[.52,142],[.57,128],[.66,172],[.72,149],[.78,157],[.89,90],[.92,101],[1,46]],
    pick('#c47759','#584d66'),1.4)
  ridge([[0,126],[.34,111],[.51,151],[.62,178],[.7,191],[.81,151],[.89,139],[1,108]],
    pick('#946658','#393e55'),1.1, 5)
  ridge([[0,190],[.35,133],[.44,150],[.55,189],[.61,194],[.68,210],[.75,194],[.82,189],[1,115]],
    pick('#505556','#263248'),.7, 9)

  const shore = 207
  rect(0, shore, W, H - shore, grad(shore,H,pick(['#ffd6a4','#de906b','#966651'],['#9a6b6c','#444b67','#1b2c3c'])))
  for (let i = 0; i < 1150; i++) {
    const y = random() * 93
    const glint = i < 240
    const x = glint ? sun + (random()-.5)*(80+y) : random()*W
    const len = random() * (glint ? 26 : 55)
    rect(x - len/2, shore + y, len, .25+random()*1.1,
      glint ? pick('#fff2bdb0','#ffe7b975') : i%2 ? '#422d491f' : '#fff2bf35')
  }
  const mid = pick('#314445','#182638')
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, W*.62, 224)
  ctx.clip()
  ridge([[0,194],[.4,175],[.49,193],[.54,210],[.607,217],[.62,225],[1,225]],mid,.26,0,224)
  ctx.restore()
  ctx.save()
  ctx.beginPath()
  ctx.rect(W*.725,0,W*.275,245)
  ctx.clip()
  ridge([[0,275],[.645,293],[.73,249],[.79,224],[.87,209],[.97,169],[1,163]],
    mid,.48,13,245)
  ctx.restore()
  const ink = pick('#172e30','#0b1624')
  ridge([[0,245],[.35,199],[.4,197],[.49,227],[.56,248],[.63,260],[.72,313],[.81,263],[.88,244],[1,202]],ink,.64,22)
  for (const [x,y,size] of [[.402,211,90],[.44,219,45],[.462,230,69],[.502,241,33],[.84,270,57],[.88,254,95],[.938,258,162],[.966,244,112],[.99,230,197]]) {
    pine(x*W,y,size,ink)
  }
  for (const [x,y,size] of [[.555,58,7],[.533,70,5],[.585,53,4],[.574,78,4],[.777,50,5]]) {
    ctx.strokeStyle = pick('#462d24','#f9d5b5')
    ctx.lineWidth = 1.35
    ctx.beginPath()
    ctx.moveTo(x*W-size, y-2)
    ctx.quadraticCurveTo(x*W-2,y-2,x*W,y+2)
    ctx.quadraticCurveTo(x*W+2,y-2,x*W+size,y-3)
    ctx.stroke()
  }
  const wash = ctx.createLinearGradient(0,0,W,0)
  const base = pick('#f8eedb','#1b2331')
  for (const [offset, alpha] of [[0,'ff'],[.26,'ff'],[.33,'ef'],[.41,'93'],[.54,'00']])
    wash.addColorStop(offset, base + alpha)
  rect(0,0,W,H,wash)
  const paper = ctx.getImageData(0,0,canvas.width,canvas.height)
  const pixels = paper.data
  for (let i=0; i<pixels.length; i+=4) {
    const grain = (random() - .5) * (i/4 % canvas.width > canvas.width*.4 ? 21 : 8)
    for (let channel=0; channel<3; channel++) pixels[i+channel] += grain
  }
  ctx.putImageData(paper,0,0)
}
