/* Unflatten standalone viewer: no network, no dependencies. Draws the exported scene on a 2D canvas. */
(function () {
  'use strict'
  var D = JSON.parse(document.getElementById('unflatten-data').textContent)
  var cv = document.getElementById('cv')
  var ctx = cv.getContext('2d')
  var tip = document.getElementById('tip')
  var detail = document.getElementById('detail')
  var B = D.buildings
  var T = D.theme
  var FOOT = 0.74
  var span = Math.max(D.extent.width, D.extent.depth, 11)
  var HOME = { yaw: 0.78, pitch: 0.6, zoom: 1, panX: 0, panY: 0 }
  var st = { yaw: HOME.yaw, pitch: HOME.pitch, zoom: 1, panX: 0, panY: 0, sel: -1, hover: -1 }
  var hits = []
  var dpr = Math.min(window.devicePixelRatio || 1, 2)
  var W = 0
  var H = 0
  var hatch = null

  function hex(c) { var n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
  function rgb(a) { return 'rgb(' + a.map(function (v) { return Math.max(0, Math.min(255, Math.round(v))) }).join(',') + ')' }
  function shade(c, k) { var a = hex(c); return rgb(a.map(function (v) { return k >= 0 ? v + (255 - v) * k : v * (1 + k) })) }

  function resize() {
    var r = cv.getBoundingClientRect()
    W = Math.max(200, r.width)
    H = Math.max(200, r.height)
    cv.width = W * dpr
    cv.height = H * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    draw()
  }

  function scale() { return st.zoom * Math.min(W, H) / (span * 1.55 + D.extent.maxHeight * 0.7) }
  function proj(x, y, z) {
    var cy = Math.cos(st.yaw), sy = Math.sin(st.yaw), cp = Math.cos(st.pitch), sp = Math.sin(st.pitch)
    var rx = x * cy - z * sy
    var rz = x * sy + z * cy
    var s = scale()
    return [W / 2 + st.panX + rx * s, H * 0.62 + st.panY + (rz * sp - y * cp) * s, rz]
  }
  function poly(pts, fill, stroke) {
    ctx.beginPath()
    pts.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]) })
    ctx.closePath()
    if (fill) { ctx.fillStyle = fill; ctx.fill() }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke() }
  }
  function makeHatch() {
    var c = document.createElement('canvas'); c.width = c.height = 12
    var g = c.getContext('2d')
    g.fillStyle = T.dark ? '#9aa3b8' : '#e4ddd0'; g.fillRect(0, 0, 12, 12)
    g.strokeStyle = T.dark ? '#3c4358' : '#8c8272'; g.lineWidth = 2
    g.beginPath(); g.moveTo(0, 12); g.lineTo(12, 0); g.stroke()
    return ctx.createPattern(c, 'repeat')
  }

  // Box faces: corners as [dx, dz] pairs around the footprint.
  function box(b, w, d, y0, y1, color, opts) {
    var hw = w / 2, hd = d / 2, x = b.x, z = b.z
    var cy = Math.cos(st.yaw), sy = Math.sin(st.yaw)
    var P = function (dx, y, dz) { return proj(x + dx, y, z + dz) }
    var faces = []
    if (sy > 0) faces.push({ n: 'px', pts: [P(hw, y0, -hd), P(hw, y0, hd), P(hw, y1, hd), P(hw, y1, -hd)], k: -0.2 })
    else faces.push({ n: 'nx', pts: [P(-hw, y0, -hd), P(-hw, y0, hd), P(-hw, y1, hd), P(-hw, y1, -hd)], k: -0.2 })
    if (cy > 0) faces.push({ n: 'pz', pts: [P(-hw, y0, hd), P(hw, y0, hd), P(hw, y1, hd), P(-hw, y1, hd)], k: -0.1 })
    else faces.push({ n: 'nz', pts: [P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y1, -hd), P(-hw, y1, -hd)], k: -0.28 })
    var top = [P(-hw, y1, -hd), P(hw, y1, -hd), P(hw, y1, hd), P(-hw, y1, hd)]
    faces.forEach(function (f) { poly(f.pts, shade(color, f.k), null) })
    poly(top, opts && opts.hatch ? hatch : shade(color, 0.1), 'rgba(0,0,0,.18)')
    var all = faces.map(function (f) { return f.pts }).concat([top]).reduce(function (a, p) { return a.concat(p) }, [])
    return bounds(all)
  }
  function bounds(pts) {
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9
    pts.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]) })
    return [x0, y0, x1, y1]
  }
  function glyph(b, y, k) {
    if (!b.s || b.s === '·' || b.m) return
    var p = proj(b.x, y, b.z)
    ctx.font = Math.max(8, 15 * k * scale() / 28) + 'px sans-serif'
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'
    ctx.fillStyle = T.dark ? '#ffffff' : '#fbf5e8'
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 3
    ctx.strokeText(b.s, p[0], p[1] - 1); ctx.fillText(b.s, p[0], p[1] - 1)
    ctx.lineWidth = 1
  }
  function negCap(b, y, k) {
    var p = proj(b.x, y, b.z)
    var r = 0.28 * scale() * k
    poly([[p[0] - r, p[1] - r * 1.4], [p[0] + r, p[1] - r * 1.4], [p[0], p[1]]], T.cap, null)
  }

  function drawOne(b, i) {
    var h = Math.max(b.h, 0.05)
    var bb
    var k = 1
    var extra = T.topExtra
    if (b.m) {
      bb = box(b, FOOT, FOOT, 0, 0.07, '#cdc6b8', { hatch: true })
    } else if (D.world === 'warehouse') {
      var p = Math.min(0.06, h * 0.5)
      box(b, FOOT * 1.14, FOOT * 1.14, 0, p, '#8b6b43')
      bb = box(b, FOOT * 0.94, FOOT * 0.94, p, h, b.c)
      // crate bands
      ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 1
      for (var yy = p + 0.5; yy < h - 0.02; yy += 0.5) {
        var a = proj(b.x - FOOT * 0.47, yy, b.z + FOOT * 0.47), c2 = proj(b.x + FOOT * 0.47, yy, b.z + FOOT * 0.47)
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c2[0], c2[1]); ctx.stroke()
      }
    } else if (D.world === 'datacenter') {
      bb = box(b, FOOT * 0.84, FOOT, 0, h, '#2d3b49')
      var zf = Math.cos(st.yaw) > 0 ? FOOT / 2 : -FOOT / 2
      var bar = [proj(b.x - FOOT * 0.22, h * 0.05, b.z + zf), proj(b.x + FOOT * 0.22, h * 0.05, b.z + zf), proj(b.x + FOOT * 0.22, h * 0.95, b.z + zf), proj(b.x - FOOT * 0.22, h * 0.95, b.z + zf)]
      poly(bar, b.c, null)
    } else if (D.world === 'garden') {
      var base = proj(b.x, 0, b.z), top = proj(b.x, h, b.z)
      ctx.fillStyle = '#7a5a3e'; ctx.beginPath(); ctx.ellipse(base[0], base[1], 0.4 * scale(), 0.2 * scale(), 0, 0, 7); ctx.fill()
      ctx.strokeStyle = '#5f8a4a'; ctx.lineWidth = Math.max(1.5, 0.1 * scale()); ctx.beginPath(); ctx.moveTo(base[0], base[1]); ctx.lineTo(top[0], top[1]); ctx.stroke()
      var rr = 0.3 * scale()
      ctx.fillStyle = b.c; ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1
      ctx.beginPath(); ctx.arc(top[0], top[1], rr, 0, 7); ctx.fill(); ctx.stroke()
      bb = [top[0] - rr, top[1] - rr, top[0] + rr, base[1] + 4]
    } else if (D.world === 'galaxy') {
      var gb = proj(b.x, 0, b.z), gt = proj(b.x, h, b.z)
      ctx.strokeStyle = 'rgba(159,180,255,.38)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(gb[0], gb[1]); ctx.lineTo(gt[0], gt[1]); ctx.stroke()
      var R = 0.46 * scale()
      var rg = ctx.createRadialGradient(gt[0], gt[1], 0, gt[0], gt[1], R)
      rg.addColorStop(0, b.c); rg.addColorStop(0.45, b.c); rg.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = 0.55; ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(gt[0], gt[1], R, 0, 7); ctx.fill(); ctx.globalAlpha = 1
      ctx.fillStyle = b.c; ctx.beginPath(); ctx.arc(gt[0], gt[1], 0.2 * scale(), 0, 7); ctx.fill()
      bb = [gt[0] - R, gt[1] - R, gt[0] + R, gb[1] + 3]
    } else {
      bb = box(b, FOOT, FOOT, 0, h, b.c)
    }
    if (b.n) { negCap(b, h + extra, k); }
    glyph(b, h + extra + (b.n ? 0.55 : 0) + 0.04, 1)
    hits.push({ i: i, bb: bb })
    if (i === st.sel || i === st.hover) {
      ctx.strokeStyle = T.ink; ctx.lineWidth = i === st.sel ? 2 : 1.2
      ctx.strokeRect(bb[0] - 2, bb[1] - 2, bb[2] - bb[0] + 4, bb[3] - bb[1] + 4)
    }
  }

  function drawLinks() {
    if (!D.links.length) return
    var maxW = D.linkMax || 1
    D.links.forEach(function (l) {
      var a = B[l.a], b = B[l.b]
      if (!a || !b) return
      var ay = Math.max(a.h, 0.05) + 0.05, by = Math.max(b.h, 0.05) + 0.05
      var d = Math.hypot(a.x - b.x, a.z - b.z)
      var mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, my = (ay + by) / 2 + Math.max(1.2, d * 0.32) + Math.max(ay, by) * 0.15
      var pts = []
      for (var t = 0; t <= 1.0001; t += 1 / 20) {
        var u = 1 - t
        pts.push(proj(u * u * a.x + 2 * u * t * mx + t * t * b.x, u * u * ay + 2 * u * t * my + t * t * by, u * u * a.z + 2 * u * t * mz + t * t * b.z))
      }
      var hot = st.sel === l.a || st.sel === l.b
      ctx.strokeStyle = T.link; ctx.globalAlpha = st.sel < 0 || hot ? 0.8 : 0.22
      ctx.lineWidth = Math.max(1, (0.05 + 0.14 * Math.sqrt(l.w / maxW)) * scale())
      ctx.beginPath(); pts.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]) }); ctx.stroke()
      var q = pts[14], q2 = pts[15], ang = Math.atan2(q2[1] - q[1], q2[0] - q[0]), s = Math.max(5, 0.28 * scale())
      ctx.fillStyle = T.link
      ctx.beginPath(); ctx.moveTo(q[0] + Math.cos(ang) * s, q[1] + Math.sin(ang) * s); ctx.lineTo(q[0] + Math.cos(ang + 2.5) * s, q[1] + Math.sin(ang + 2.5) * s); ctx.lineTo(q[0] + Math.cos(ang - 2.5) * s, q[1] + Math.sin(ang - 2.5) * s); ctx.closePath(); ctx.fill()
      ctx.globalAlpha = 1
    })
  }

  function draw() {
    if (!W) return
    hatch = makeHatch()
    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = T.bg; ctx.fillRect(0, 0, W, H)
    // decorative pads
    D.districts.forEach(function (d) {
      var hw = d.w / 2 + 0.55, hd = d.d / 2 + 0.55
      poly([proj(d.cx - hw, 0, d.cz - hd), proj(d.cx + hw, 0, d.cz - hd), proj(d.cx + hw, 0, d.cz + hd), proj(d.cx - hw, 0, d.cz + hd)], T.pad, T.line)
    })
    hits = []
    var order = B.map(function (b, i) { return { i: i, z: proj(b.x, 0, b.z)[2] } }).sort(function (a, b) { return a.z - b.z })
    order.forEach(function (o) { drawOne(B[o.i], o.i) })
    drawLinks()
    D.districts.forEach(function (d) {
      if (D.districts.length < 2 || D.districts.length > 40) return
      var p = proj(d.cx, 0, d.cz + d.d / 2 + 0.9)
      ctx.font = '600 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'
      ctx.fillStyle = T.ink; ctx.globalAlpha = 0.75; ctx.fillText(String(d.n).toUpperCase(), p[0], p[1]); ctx.globalAlpha = 1
    })
  }

  function pick(mx, my) {
    for (var j = hits.length - 1; j >= 0; j--) {
      var b = hits[j].bb
      if (mx >= b[0] && mx <= b[2] && my >= b[1] && my <= b[3]) return hits[j].i
    }
    return -1
  }
  function text(b) {
    return b.l + '\n' + (b.m ? 'Height value: missing (not zero)' : D.heightTitle + ': ' + b.v + (b.n ? '  (negative; height shows magnitude)' : '')) + (b.ct ? '\n' + D.colorTitle + ': ' + (b.s && b.s !== '·' ? b.s + ' ' : '') + b.ct : '') + (b.dn ? '\nDistrict: ' + b.dn : '')
  }
  function showDetail() {
    if (st.sel < 0) { detail.textContent = 'Click a ' + D.noun + ' to read its values.'; return }
    var b = B[st.sel]
    var lines = text(b)
    var out = D.links.filter(function (l) { return l.a === st.sel }).slice(0, 6).map(function (l) { return '→ ' + B[l.b].l + ' (' + l.t + ')' })
    var inn = D.links.filter(function (l) { return l.b === st.sel }).slice(0, 6).map(function (l) { return '← ' + B[l.a].l + ' (' + l.t + ')' })
    detail.textContent = lines + (out.length || inn.length ? '\n\nLinks\n' + out.concat(inn).join('\n') : '')
  }

  var drag = null
  cv.addEventListener('pointerdown', function (e) { cv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, moved: 0, pan: e.shiftKey || e.button === 2 } })
  cv.addEventListener('contextmenu', function (e) { e.preventDefault() })
  cv.addEventListener('pointermove', function (e) {
    var r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top
    if (drag) {
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y
      drag.moved += Math.abs(dx) + Math.abs(dy)
      drag.x = e.clientX; drag.y = e.clientY
      if (drag.pan) { st.panX += dx; st.panY += dy } else { st.yaw -= dx * 0.008; st.pitch = Math.max(0.12, Math.min(1.5, st.pitch + dy * 0.006)) }
      draw(); return
    }
    var h = pick(mx, my)
    if (h !== st.hover) { st.hover = h; draw() }
    if (h < 0) { tip.hidden = true; cv.style.cursor = ''; return }
    cv.style.cursor = 'pointer'
    tip.hidden = false; tip.textContent = text(B[h]); tip.style.left = Math.min(r.width - 240, mx + 14) + 'px'; tip.style.top = (my + 14) + 'px'
  })
  cv.addEventListener('pointerup', function (e) {
    if (drag && drag.moved < 5) { var r = cv.getBoundingClientRect(); st.sel = pick(e.clientX - r.left, e.clientY - r.top); showDetail(); draw() }
    drag = null
  })
  cv.addEventListener('pointerleave', function () { st.hover = -1; tip.hidden = true; if (!drag) draw() })
  cv.addEventListener('wheel', function (e) { e.preventDefault(); st.zoom = Math.max(0.3, Math.min(8, st.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); draw() }, { passive: false })
  function step(d) {
    if (!B.length) return
    st.sel = st.sel < 0 ? 0 : (st.sel + d + B.length) % B.length
    showDetail(); draw()
  }
  document.getElementById('b-in').onclick = function () { st.zoom = Math.min(8, st.zoom * 1.25); draw() }
  document.getElementById('b-out').onclick = function () { st.zoom = Math.max(0.3, st.zoom / 1.25); draw() }
  document.getElementById('b-reset').onclick = function () { st.yaw = HOME.yaw; st.pitch = HOME.pitch; st.zoom = 1; st.panX = 0; st.panY = 0; draw() }
  document.getElementById('b-plan').onclick = function () { st.pitch = 1.5; draw() }
  document.getElementById('b-iso').onclick = function () { st.pitch = 0.6; st.yaw = HOME.yaw; draw() }
  cv.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); step(1) }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
    else if (e.key === 'Escape') { st.sel = -1; showDetail(); draw() }
  })
  window.addEventListener('resize', resize)
  showDetail()
  resize()
})()
