/* Field Atlas workbench. Plain browser JavaScript; no external libraries. */
(() => {
  'use strict'

  const $ = (selector) => document.querySelector(selector)
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const num = (value) => Number(value ?? 0).toLocaleString('zh-CN')
  const signed = (value) => `${Number(value) >= 0 ? '+' : ''}${Number(value ?? 0).toFixed(2)}`
  const short = (value, length = 23) => {
    const text = String(value ?? '')
    return text.length > length ? `${text.slice(0, length - 1)}…` : text
  }
  const palette = ['#3157d5', '#138a64', '#9a58b4', '#c26918', '#157a8a', '#b5445c', '#64748b', '#7560c8']
  const state = {
    data: null,
    byId: new Map(),
    papers: new Map(),
    directions: new Map(),
    selected: null,
    collapsed: new Set(),
    query: '',
    tab: 'overview',
    positions: new Map(),
    graphWidth: 0,
    graphHeight: 0,
    transform: { x: 30, y: 30, k: 1 },
    pan: null,
    toastTimer: null,
    buildJob: null,
    buildPoll: null,
    buildClock: null,
  }

  function nodeName(node) {
    return node?.label?.name || node?.name || node?.id || ''
  }

  function topAncestor(node) {
    let current = node
    while (current && current.depth > 1) current = state.byId.get(current.parent)
    return current || node
  }

  function branchColor(node) {
    if (!node || node.depth === 0) return '#3157d5'
    const top = topAncestor(node)
    const tops = state.data.tree.filter((n) => n.depth === 1).sort((a, b) => a.id.localeCompare(b.id))
    return palette[Math.max(0, tops.findIndex((n) => n.id === top?.id)) % palette.length]
  }

  function ancestorsOf(id) {
    const result = []
    let node = state.byId.get(id)
    while (node) {
      result.unshift(node)
      node = state.byId.get(node.parent)
    }
    return result
  }

  function leavesUnder(node) {
    if (!node) return []
    if (node.children.length === 0) return node.depth > 0 ? [node] : []
    return node.children.flatMap((id) => leavesUnder(state.byId.get(id)))
  }

  function toast(text) {
    let element = $('.toast')
    if (!element) {
      element = document.createElement('div')
      element.className = 'toast'
      document.body.appendChild(element)
    }
    element.textContent = text
    clearTimeout(state.toastTimer)
    state.toastTimer = setTimeout(() => element.remove(), 1800)
  }

  function shell() {
    const { manifest, root } = state.data
    const corpus = manifest.corpus
    const embedded = window.__FIELD_ATLAS_DATA__ !== null
    document.title = `${manifest.field} · Field Atlas`
    $('#app').innerHTML = `
      <div class="workbench">
        <header class="topbar">
          <div class="brand"><div class="brand-mark">FA</div><div><div class="brand-title">Field Atlas</div><div class="brand-sub">科研工作台 · 交互式知识树</div></div></div>
          <div class="corpus-title"><strong>${esc(manifest.field)}</strong><span>${esc(corpus.from)} → ${esc(corpus.to)} · ${esc(root)}</span></div>
          <div class="top-stats">
            <div class="stat-chip"><b>${num(corpus.retrieved)}</b>论文</div>
            <div class="stat-chip"><b>${num(manifest.tree.leaves)}</b>方向</div>
            <div class="stat-chip"><b>${num(manifest.analysis.citationEdges)}</b>引用边</div>
          </div>
          ${embedded ? '' : '<button class="tool-btn primary" id="new-atlas" title="在同一工作台生成并打开新图谱">＋ 生成图谱</button><button class="tool-btn" id="reload" title="重新读取图谱">↻ 刷新</button>'}
        </header>
        <main class="layout">
          <aside class="sidebar">
            <div class="pane-head"><div class="eyebrow">Sub-directions</div><div class="pane-title">细分方向</div><div class="search-wrap"><input id="direction-search" class="search" placeholder="搜索方向、关键词或编号…" aria-label="搜索方向"></div></div>
            <div id="direction-list" class="direction-list"></div>
          </aside>
          <section class="canvas-pane">
            <div class="canvas-toolbar">
              <span class="toolbar-label">领域知识树</span>
              <button class="tool-btn" id="zoom-out" title="缩小">−</button>
              <button class="tool-btn" id="zoom-in" title="放大">＋</button>
              <button class="tool-btn" id="fit" title="适应画布">适应</button>
              <span class="tool-sep"></span>
              <button class="tool-btn" id="expand-all" title="展开全部节点">展开</button>
              <button class="tool-btn" id="collapse-all" title="只保留一级方向">折叠</button>
              <span class="tool-sep"></span>
              <button class="tool-btn" id="export-svg" title="导出矢量图">SVG</button>
              <button class="tool-btn" id="export-png" title="导出位图">PNG</button>
            </div>
            <div class="tree-viewport" id="tree-viewport"><svg id="tree" class="tree-svg" tabindex="0" role="img" aria-label="可交互领域知识树"></svg></div>
            <div class="canvas-status"><span>滚轮缩放 · 空白拖拽 · 单击查看 · 双击折叠</span><span id="visible-count"></span><span id="zoom-label">100%</span></div>
          </section>
          <aside class="inspector">
            <div id="inspector-head" class="inspector-head"></div>
            <div class="tabs" role="tablist">
              <button class="tab" data-tab="overview" role="tab">概览</button>
              <button class="tab" data-tab="problems" role="tab">Open problems</button>
              <button class="tab" data-tab="cross" role="tab">交叉</button>
              <button class="tab" data-tab="papers" role="tab">论文</button>
            </div>
            <div id="inspector-body" class="inspector-body"></div>
          </aside>
        </main>
      </div>`

    $('#direction-search').addEventListener('input', (event) => {
      state.query = event.target.value.trim().toLowerCase()
      renderDirections()
    })
    $('#direction-search').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return
      const first = matchingLeaves()[0]
      if (first) selectNode(first.id, true)
    })
    $('#direction-list').addEventListener('click', (event) => {
      const button = event.target.closest('[data-node]')
      if (button) selectNode(button.dataset.node, true)
    })
    document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => {
      state.tab = button.dataset.tab
      renderInspector()
    }))
    $('#zoom-in').addEventListener('click', () => zoomBy(1.25))
    $('#zoom-out').addEventListener('click', () => zoomBy(0.8))
    $('#fit').addEventListener('click', fitTree)
    $('#expand-all').addEventListener('click', () => { state.collapsed.clear(); renderTree(); fitTree() })
    $('#collapse-all').addEventListener('click', () => {
      state.collapsed = new Set(state.data.tree.filter((n) => n.depth === 1).map((n) => n.id))
      if (!isVisible(state.selected)) state.selected = state.data.manifest.tree.rootId
      renderTree(); renderDirections(); fitTree()
    })
    $('#export-svg').addEventListener('click', exportSvg)
    $('#export-png').addEventListener('click', exportPng)
    $('#reload')?.addEventListener('click', () => loadRemote(state.data.root))
    $('#new-atlas')?.addEventListener('click', openBuildDialog)
    bindCanvas()
  }

  function matchingLeaves() {
    const leaves = state.data.tree.filter((n) => n.depth > 0 && n.children.length === 0)
    if (!state.query) return leaves
    return leaves.filter((node) => [node.id, nodeName(node), ...node.keywords].join(' ').toLowerCase().includes(state.query))
  }

  function renderDirections() {
    const matches = new Set(matchingLeaves().map((n) => n.id))
    const tops = state.data.tree.filter((n) => n.depth === 1).sort((a, b) => b.stats.size - a.stats.size)
    let html = ''
    for (const top of tops) {
      const leaves = leavesUnder(top).filter((n) => matches.has(n.id)).sort((a, b) => b.stats.size - a.stats.size)
      if (leaves.length === 0) continue
      html += `<div class="direction-group">${esc(short(nodeName(top), 28))} · ${leaves.length}</div>`
      for (const node of leaves) {
        const analysis = state.directions.get(node.id)
        html += `<button class="direction-item ${state.selected === node.id ? 'active' : ''}" data-node="${esc(node.id)}" title="${esc(nodeName(node))}">
          <span class="direction-name">${analysis ? '◆ ' : '◇ '}${esc(nodeName(node))}</span><span class="direction-count">${node.stats.size}p</span>
          <span class="direction-keywords">${esc(node.keywords.slice(0, 4).join(' · '))}</span>
        </button>`
      }
    }
    $('#direction-list').innerHTML = html || '<div class="empty">没有匹配的方向。</div>'
  }

  function visibleChildren(node) {
    return state.collapsed.has(node.id) ? [] : node.children.map((id) => state.byId.get(id)).filter(Boolean)
  }

  function isVisible(id) {
    return state.positions.has(id)
  }

  function layoutTree() {
    const root = state.byId.get(state.data.manifest.tree.rootId)
    const positions = new Map()
    const ROW = 86
    const COL = 246
    const LEFT = 38
    const TOP = 36
    let cursor = 0
    let maxDepth = 0
    function place(node) {
      maxDepth = Math.max(maxDepth, node.depth)
      const children = visibleChildren(node)
      let y
      if (children.length === 0) {
        y = TOP + cursor * ROW
        cursor += 1
      } else {
        const childYs = children.map(place)
        y = (Math.min(...childYs) + Math.max(...childYs)) / 2
      }
      positions.set(node.id, { x: LEFT + node.depth * COL, y, node })
      return y
    }
    if (root) place(root)
    state.positions = positions
    state.graphWidth = LEFT + maxDepth * COL + 232
    state.graphHeight = Math.max(220, TOP + Math.max(0, cursor - 1) * ROW + 110)
  }

  function wrappedLabel(text) {
    const value = String(text)
    if (value.length <= 17) return [short(value, 18), '']
    return [short(value.slice(0, 17), 18), short(value.slice(17), 18)]
  }

  function renderTree() {
    layoutTree()
    const selectedPath = new Set(ancestorsOf(state.selected).map((n) => n.id))
    let edges = ''
    let nodes = ''
    for (const [id, position] of state.positions) {
      const node = position.node
      for (const child of visibleChildren(node)) {
        const target = state.positions.get(child.id)
        if (!target) continue
        const x1 = position.x + 190
        const y1 = position.y + 31
        const x2 = target.x
        const y2 = target.y + 31
        const bend = Math.max(45, (x2 - x1) * 0.48)
        edges += `<path class="tree-edge ${selectedPath.has(id) && selectedPath.has(child.id) ? 'active' : ''}" d="M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}"/>`
      }
    }
    for (const [id, position] of state.positions) {
      const node = position.node
      const hasChildren = node.children.length > 0
      const collapsed = state.collapsed.has(id)
      const [line1, line2] = wrappedLabel(nodeName(node))
      const growthClass = node.stats.growth >= 0 ? 'up' : 'down'
      nodes += `<g class="tree-node ${state.selected === id ? 'selected' : ''}" data-tree-node="${esc(id)}" transform="translate(${position.x},${position.y})" tabindex="0" role="button" aria-label="${esc(nodeName(node))}，${node.stats.size} 篇">
        <title>${esc(nodeName(node))} · ${node.stats.size} 篇 · 增长 ${signed(node.stats.growth)}</title>
        <rect class="node-card" width="190" height="62" rx="10" style="--node-color:${branchColor(node)}"/>
        <path class="node-band" d="M10 0h4v62H10a10 10 0 0 1-10-10V10A10 10 0 0 1 10 0z"/>
        <text class="node-id" x="174" y="14" text-anchor="end">${esc(id)}</text>
        <text class="node-title" x="15" y="${line2 ? 23 : 29}">${esc(line1)}${line2 ? `<tspan x="15" dy="15">${esc(line2)}</tspan>` : ''}</text>
        <text class="node-meta" x="15" y="52">${node.stats.size} papers · <tspan class="${growthClass}">${signed(node.stats.growth)}</tspan></text>
        ${hasChildren ? `<g data-toggle="${esc(id)}" transform="translate(176,48)"><circle class="node-toggle" r="8"/><text class="node-toggle-text" text-anchor="middle" y="4">${collapsed ? '+' : '−'}</text></g>` : ''}
      </g>`
    }
    const svg = $('#tree')
    // Keep SVG user units equal to CSS pixels. A viewBox sized to the graph
    // would make the browser fit it once and our pan/zoom fit it a second time.
    svg.removeAttribute('viewBox')
    svg.innerHTML = `<g id="tree-world" transform="translate(${state.transform.x},${state.transform.y}) scale(${state.transform.k})">${edges}${nodes}</g>`
    $('#visible-count').textContent = `${state.positions.size}/${state.data.tree.length} 节点`
    $('#zoom-label').textContent = `${Math.round(state.transform.k * 100)}%`
  }

  function applyTransform() {
    const world = $('#tree-world')
    if (world) world.setAttribute('transform', `translate(${state.transform.x},${state.transform.y}) scale(${state.transform.k})`)
    $('#zoom-label').textContent = `${Math.round(state.transform.k * 100)}%`
  }

  function fitTree() {
    const viewport = $('#tree-viewport')
    if (!viewport || state.graphWidth === 0) return
    const width = viewport.clientWidth
    const height = viewport.clientHeight
    const k = Math.max(0.25, Math.min(1.25, (width - 36) / state.graphWidth, (height - 36) / state.graphHeight))
    state.transform = { k, x: (width - state.graphWidth * k) / 2, y: (height - state.graphHeight * k) / 2 }
    applyTransform()
  }

  function zoomBy(factor, clientX, clientY) {
    const viewport = $('#tree-viewport')
    const rect = viewport.getBoundingClientRect()
    const px = clientX === undefined ? rect.width / 2 : clientX - rect.left
    const py = clientY === undefined ? rect.height / 2 : clientY - rect.top
    const old = state.transform
    const k = Math.max(0.25, Math.min(2.8, old.k * factor))
    const ratio = k / old.k
    state.transform = { k, x: px - (px - old.x) * ratio, y: py - (py - old.y) * ratio }
    applyTransform()
  }

  function focusNode(id) {
    const position = state.positions.get(id)
    const viewport = $('#tree-viewport')
    if (!position || !viewport) return
    const k = Math.max(state.transform.k, 0.85)
    state.transform = {
      k,
      x: viewport.clientWidth / 2 - (position.x + 95) * k,
      y: viewport.clientHeight / 2 - (position.y + 31) * k,
    }
    applyTransform()
  }

  function selectNode(id, reveal) {
    if (!state.byId.has(id)) return
    state.selected = id
    for (const ancestor of ancestorsOf(id)) state.collapsed.delete(ancestor.id)
    if (state.tab === 'problems' && state.byId.get(id).children.length > 0) state.tab = 'overview'
    renderTree()
    renderDirections()
    renderInspector()
    if (reveal) requestAnimationFrame(() => focusNode(id))
  }

  function toggleNode(id) {
    if (state.collapsed.has(id)) state.collapsed.delete(id)
    else state.collapsed.add(id)
    if (!state.byId.has(state.selected) || !ancestorsOf(state.selected).some((n) => n.id === id)) {
      // Selection outside this subtree is unaffected.
    } else if (state.collapsed.has(id) && state.selected !== id) state.selected = id
    renderTree(); renderDirections(); renderInspector()
  }

  function bindCanvas() {
    const svg = $('#tree')
    svg.addEventListener('click', (event) => {
      const toggle = event.target.closest('[data-toggle]')
      if (toggle) { event.stopPropagation(); toggleNode(toggle.dataset.toggle); return }
      const node = event.target.closest('[data-tree-node]')
      if (node) selectNode(node.dataset.treeNode, false)
    })
    svg.addEventListener('dblclick', (event) => {
      const node = event.target.closest('[data-tree-node]')
      if (node && state.byId.get(node.dataset.treeNode).children.length > 0) toggleNode(node.dataset.treeNode)
    })
    svg.addEventListener('keydown', (event) => {
      const node = event.target.closest('[data-tree-node]')
      if (node && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); selectNode(node.dataset.treeNode, false) }
      if (event.key === '+' || event.key === '=') zoomBy(1.25)
      if (event.key === '-') zoomBy(0.8)
      if (event.key === '0') fitTree()
    })
    svg.addEventListener('wheel', (event) => {
      event.preventDefault()
      zoomBy(Math.exp(-event.deltaY * 0.0012), event.clientX, event.clientY)
    }, { passive: false })
    svg.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('[data-tree-node]')) return
      state.pan = { x: event.clientX, y: event.clientY, tx: state.transform.x, ty: state.transform.y }
      svg.setPointerCapture(event.pointerId)
      svg.classList.add('panning')
    })
    svg.addEventListener('pointermove', (event) => {
      if (!state.pan) return
      state.transform.x = state.pan.tx + event.clientX - state.pan.x
      state.transform.y = state.pan.ty + event.clientY - state.pan.y
      applyTransform()
    })
    const endPan = () => { state.pan = null; svg.classList.remove('panning') }
    svg.addEventListener('pointerup', endPan)
    svg.addEventListener('pointercancel', endPan)
    new ResizeObserver(() => {
      // Preserve the user's view on ordinary resizing; only fit before the first interaction.
      if (!svg.dataset.interacted) fitTree()
    }).observe($('#tree-viewport'))
    svg.addEventListener('pointerdown', () => { svg.dataset.interacted = '1' })
    svg.addEventListener('wheel', () => { svg.dataset.interacted = '1' }, { passive: true })
  }

  function signalHtml(gap) {
    const other = gap.b ? ` ↔ ${esc(nodeName(state.byId.get(gap.b)))}` : ''
    return `<div class="signal"><b>${esc(gap.kind)}</b>${other}<br>${esc(gap.detail)}</div>`
  }

  function paperHtml(paper) {
    return `<a class="paper-card" href="https://arxiv.org/abs/${encodeURIComponent(paper.id)}" target="_blank" rel="noreferrer">
      <div class="paper-title">${esc(paper.title)}</div><div class="paper-meta">arXiv:${esc(paper.id)} · ${esc(paper.published.slice(0, 4))} · ${paper.citationCount === undefined ? 'cites n/a' : `${num(paper.citationCount)} cites`}</div></a>`
  }

  function renderInspector() {
    const node = state.byId.get(state.selected)
    if (!node) return
    const analysis = state.directions.get(node.id)
    const growthClass = node.stats.growth >= 0 ? 'up' : 'down'
    const path = ancestorsOf(node.id).map((n) => nodeName(n)).join(' / ')
    $('#inspector-head').innerHTML = `<div class="inspector-id">${esc(node.id)} · DEPTH ${node.depth}</div><div class="inspector-title">${esc(nodeName(node))}</div>
      <div class="metric-row"><span class="metric"><b>${num(node.stats.size)}</b> 篇</span><span class="metric ${growthClass}">增长 <b>${signed(node.stats.growth)}</b></span><span class="metric">被引中位数 <b>${num(node.stats.citationMedian)}</b></span></div>`
    document.querySelectorAll('[data-tab]').forEach((button) => button.classList.toggle('active', button.dataset.tab === state.tab))
    const body = $('#inspector-body')
    if (state.tab === 'overview') {
      const gaps = state.data.manifest.analysis.gaps.filter((g) => g.a === node.id || g.b === node.id)
      body.innerHTML = `
        <div class="section"><div class="section-title">位置</div><div class="path-line">${esc(path)}</div></div>
        <div class="section"><div class="section-title">方向概述</div><p class="summary">${esc(node.label?.summary || node.summary || '尚未写入概述。')}</p></div>
        <div class="section"><div class="section-title">关键词</div><div class="keyword-list">${node.keywords.slice(0, 8).map((k) => `<span class="keyword">${esc(k)}</span>`).join('')}</div></div>
        ${node.risingTerms.length ? `<div class="section"><div class="section-title">上升词</div><div class="keyword-list">${node.risingTerms.slice(0, 6).map((t) => `<span class="keyword">${esc(t.term)} +${esc(t.score)}</span>`).join('')}</div></div>` : ''}
        ${gaps.length ? `<div class="section"><div class="section-title">结构信号 · 候选而非结论</div>${gaps.slice(0, 5).map(signalHtml).join('')}</div>` : ''}
        ${analysis?.confidence ? `<span class="confidence">方向判断：${analysis.confidence === 'grounded' ? '有语料支撑' : '初步，需要读原文确认'}</span>` : ''}`
    } else if (state.tab === 'problems') {
      body.innerHTML = analysis ? `
        <div class="section"><div class="section-title">Open problems · 模型判断</div>${(analysis.openProblems || []).map((problem, i) => `<div class="problem"><span class="problem-no">${i + 1}</span><p>${esc(problem)}</p></div>`).join('') || '<div class="empty">尚未写入 open problems。</div>'}</div>
        <div class="section"><div class="section-title">思考</div><p class="summary">${esc(analysis.angles || '尚未写入。')}</p><span class="confidence">${analysis.confidence === 'grounded' ? '有语料支撑' : '初步，需要读原文确认'}</span></div>` : '<div class="empty">这个节点还没有方向分析。对叶子方向调用 field_atlas_directions 后，open problems 与思考会显示在这里。</div>'
    } else if (state.tab === 'cross') {
      body.innerHTML = analysis?.crossDomain?.length ? `<div class="section"><div class="section-title">与其它领域的交叉</div>${analysis.crossDomain.map((item) => `<div class="cross-card"><div class="cross-domain">${esc(item.domain)}</div><p>${esc(item.bridge)}</p>${(item.nodeIds?.length || item.papers?.length) ? `<div class="evidence">证据：${esc([...(item.nodeIds || []), ...(item.papers || []).map((id) => `arXiv:${id}`)].join(' · '))}</div>` : ''}</div>`).join('')}</div>` : '<div class="empty">尚未写入跨领域交叉。交叉项应说明另一领域、可迁移的机制，以及本语料中承载证据的节点或论文。</div>'
    } else {
      const representativeIds = node.representatives || []
      const allIds = node.papers || representativeIds
      const ordered = [...new Set([...representativeIds, ...allIds])]
        .map((id) => state.papers.get(id)).filter(Boolean)
        .sort((a, b) => (b.citationCount ?? -1) - (a.citationCount ?? -1))
      body.innerHTML = `<div class="section"><div class="section-title">${num(ordered.length)} 篇 · 按被引排序，代表论文优先</div>${ordered.slice(0, 80).map(paperHtml).join('') || '<div class="empty">该节点没有论文。</div>'}</div>`
    }
    body.scrollTop = 0
  }

  function portableSvg() {
    const original = $('#tree')
    const clone = original.cloneNode(true)
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.setAttribute('viewBox', `0 0 ${state.graphWidth} ${state.graphHeight}`)
    clone.setAttribute('width', String(state.graphWidth))
    clone.setAttribute('height', String(state.graphHeight))
    const styles = getComputedStyle(document.documentElement)
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
    style.textContent = `:root{--panel:${styles.getPropertyValue('--panel')};--line:${styles.getPropertyValue('--line')};--ink:${styles.getPropertyValue('--ink')};--muted:${styles.getPropertyValue('--muted')};--faint:${styles.getPropertyValue('--faint')};--accent:${styles.getPropertyValue('--accent')}}.tree-edge{fill:none;stroke:var(--line);stroke-width:1.4}.tree-edge.active{stroke:var(--accent);stroke-width:2}.node-card{fill:var(--panel);stroke:var(--line)}.tree-node.selected .node-card{stroke:var(--accent);stroke-width:2}.node-title{fill:var(--ink);font:620 12px sans-serif}.node-meta{fill:var(--muted);font:10px monospace}.node-id{fill:var(--faint);font:9px monospace}.node-toggle{fill:var(--panel);stroke:var(--line)}.node-toggle-text{fill:var(--muted);font:12px monospace}`
    clone.insertBefore(style, clone.firstChild)
    return new XMLSerializer().serializeToString(clone)
  }

  function download(blob, extension) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${state.data.manifest.slug || 'field-atlas'}-tree.${extension}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }

  function exportSvg() {
    download(new Blob([portableSvg()], { type: 'image/svg+xml;charset=utf-8' }), 'svg')
    toast('已导出当前交互树的 SVG')
  }

  function exportPng() {
    const source = portableSvg()
    const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }))
    const image = new Image()
    image.onload = () => {
      const scale = 2
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(state.graphWidth * scale)
      canvas.height = Math.ceil(state.graphHeight * scale)
      const context = canvas.getContext('2d')
      context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg')
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      canvas.toBlob((blob) => { if (blob) { download(blob, 'png'); toast('已导出 2× PNG') } URL.revokeObjectURL(url) }, 'image/png')
    }
    image.onerror = () => { URL.revokeObjectURL(url); toast('PNG 导出失败，请改用 SVG') }
    image.src = url
  }

  function buildApi(path) {
    return new URL(path, document.baseURI)
  }

  const LAST_BUILD_KEY = 'field-atlas:last-build'

  function readLastBuild() {
    try {
      const value = JSON.parse(localStorage.getItem(LAST_BUILD_KEY) || 'null')
      return value && typeof value === 'object' ? value : null
    } catch {
      return null
    }
  }

  function saveLastBuild(body) {
    try {
      localStorage.setItem(LAST_BUILD_KEY, JSON.stringify(body))
    } catch {
      // A blocked storage backend must not prevent the build.
    }
  }

  function openBuildDialog() {
    const existing = $('#build-dialog')
    if (existing) {
      if (!existing.open) existing.showModal()
      renderBuildJob(state.buildJob)
      return
    }
    const current = state.data?.manifest
    const last = current ? null : readLastBuild()
    const remembered = (key, fallback) => last?.[key] ?? fallback
    const today = new Date().toISOString().slice(0, 10)
    const defaultFrom = `${Math.max(1991, Number(today.slice(0, 4)) - 5)}-01-01`
    const concepts = current?.corpus?.concepts?.join('\n') || (Array.isArray(last?.concepts) ? last.concepts.join('\n') : '')
    const categories = current?.corpus?.categories?.join(' ') || (Array.isArray(last?.categories) ? last.categories.join(' ') : '')
    document.body.insertAdjacentHTML('beforeend', `<dialog class="build-dialog" id="build-dialog">
      <form id="build-form" class="build-card">
        <div class="build-head"><div><div class="eyebrow">New field atlas</div><h2>生成并查看新图谱</h2></div><button type="button" class="dialog-close" id="build-close" aria-label="关闭">×</button></div>
        <p class="build-intro">检索、引用增强、聚类、SQLite、综述和交互树在此连续完成；生成后可自动命名节点、撰写方向分析，并把 arXiv HTML 正文清洗后写入本地数据库。</p>
        <label class="field-label">研究方向<input data-build-input id="build-field" class="field-input" value="${esc(current?.field || remembered('field', ''))}" placeholder="例如：Machine learning for gravitational waves" required></label>
        <label class="field-label">英文概念组 <span>每组一行，组间 AND；同义写法用 | 分隔</span><textarea data-build-input id="build-concepts" class="field-textarea" placeholder="gravitational wave|gravitational-wave&#10;machine learning|deep learning|neural network" required>${esc(concepts)}</textarea></label>
        <div class="field-grid">
          <label class="field-label">开始日期<input data-build-input id="build-from" class="field-input" type="date" value="${esc(current?.corpus?.from || remembered('from', defaultFrom))}" required></label>
          <label class="field-label">结束日期<input data-build-input id="build-to" class="field-input" type="date" value="${esc(current?.corpus?.to || remembered('to', today))}" required></label>
          <label class="field-label">论文上限<input data-build-input id="build-max" class="field-input" type="number" min="20" max="1200" value="${esc(current?.corpus?.requestedMax || remembered('maxPapers', 500))}" required></label>
          <label class="field-label">随机种子<input data-build-input id="build-seed" class="field-input" type="number" value="${esc(current?.tree?.seed || remembered('seed', 20261203))}" required></label>
        </div>
        <label class="field-label">arXiv 分类 <span>可选，空格或逗号分隔</span><input data-build-input id="build-categories" class="field-input mono" value="${esc(categories)}" placeholder="gr-qc astro-ph.IM"></label>
        <label class="field-label">输出目录 <span>绝对路径；留空使用“文档/FieldAtlas”</span><input data-build-input id="build-out" class="field-input mono" value="${esc(remembered('outDir', ''))}" placeholder="C:\\Users\\me\\Documents\\FieldAtlas"></label>
        <div class="build-options">
          <label class="check-label"><input data-build-input id="build-offline" type="checkbox" ${remembered('offline', false) ? 'checked' : ''}> 仅使用目标图谱目录中的缓存（离线重建）</label>
          <label class="check-label"><input data-build-input id="build-label" type="checkbox" ${remembered('autoLabel', true) ? 'checked' : ''}> 生成后自动撰写节点名称与概述（调用当前默认模型）</label>
          <label class="check-label"><input data-build-input id="build-directions" type="checkbox" ${remembered('autoDirections', true) ? 'checked' : ''}> 同时撰写每个叶子方向的分析（open problems 与跨领域连接）</label>
          <label class="check-label"><input data-build-input id="build-fulltext" type="checkbox" ${remembered('autoFullText', false) ? 'checked' : ''}> 生成后抓取代表论文的 arXiv HTML 正文，清洗并写入 SQLite</label>
          <p class="build-hint">方向分析依赖节点名称，勾选后自动包含上一步；它按叶子逐个调用模型，通常需要 1–4 分钟。正文抓取按 arXiv 要求每 3.2 秒一篇，代表论文约 2–4 分钟；全部论文请在命令行用 <code>fulltext --scope all</code>。两项都可在状态栏取消。</p>
        </div>
        <div class="build-status" id="build-status" hidden>
          <div class="build-status-line"><span class="build-stage" id="build-stage"></span><span id="build-elapsed" class="build-elapsed"></span></div>
          <div class="build-progress"><div id="build-progress-bar"></div></div>
          <div class="build-detail" id="build-detail"></div>
          <div class="build-error" id="build-error"></div>
        </div>
        <div class="build-actions"><button type="button" class="tool-btn" id="build-cancel" hidden>取消任务</button><span class="build-note">构建期间可关闭此窗口，任务继续运行</span><button type="submit" class="load-button" id="build-submit">开始生成</button></div>
      </form>
    </dialog>`)
    const dialog = $('#build-dialog')
    $('#build-close').addEventListener('click', () => dialog.close())
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
    $('#build-form').addEventListener('submit', startBuild)
    $('#build-cancel').addEventListener('click', cancelBuild)
    $('#build-directions').addEventListener('change', (event) => {
      if (event.target.checked) $('#build-label').checked = true
    })
    $('#build-label').addEventListener('change', (event) => {
      if (!event.target.checked && $('#build-directions').checked) {
        event.target.checked = true
        toast('方向分析需要节点名称，已保留“名称与概述”')
      }
    })
    if ($('#build-directions').checked) $('#build-label').checked = true
    dialog.showModal()
    if (state.buildJob) renderBuildJob(state.buildJob)
  }

  function renderBuildJob(job) {
    const active = job && (job.status === 'queued' || job.status === 'running')
    for (const selector of ['#new-atlas', '#start-build']) {
      const button = $(selector)
      if (button) button.textContent = active ? '正在生成…' : (selector === '#new-atlas' ? '＋ 生成图谱' : '＋ 生成新图谱')
    }
    const dialog = $('#build-dialog')
    if (!dialog) return
    dialog.querySelectorAll('[data-build-input]').forEach((input) => { input.disabled = Boolean(active) })
    $('#build-submit').hidden = Boolean(active)
    $('#build-cancel').hidden = !active
    const panel = $('#build-status')
    panel.hidden = !job
    clearInterval(state.buildClock)
    if (!job) return
    panel.dataset.state = job.status
    const stages = { queued: '等待执行', prepare: '准备', crawl: 'arXiv 检索', enrich: 'INSPIRE 增强', cluster: '向量化与聚类', render: '渲染 Wiki', database: '数据库与综述', label: 'LLM 名称与概述', directions: '方向分析', fulltext: '正文抓取与入库', cancelling: '正在取消', done: '生成完成', error: '生成失败', cancelled: '已取消' }
    const order = ['prepare', 'crawl', 'enrich', 'cluster', 'render', 'database', 'label', 'directions', 'fulltext']
    const position = order.indexOf(job.stage)
    const percent = job.status === 'done' ? 100 : position < 0 ? 4 : Math.max(4, Math.round(((position + 0.35) / order.length) * 100))
    $('#build-stage').textContent = stages[job.stage] || stages[job.status] || job.stage || job.status
    const progress = $('#build-progress-bar')
    if (progress) progress.style.width = `${job.status === 'cancelled' ? Math.min(percent, 96) : percent}%`
    $('#build-detail').textContent = job.detail || ''
    $('#build-error').textContent = job.error || job.warning || ''
    const elapsed = () => { $('#build-elapsed').textContent = `${Math.round(Number(job.elapsedMs || 0) / 1000)} s` }
    elapsed()
    if (active) {
      const started = Date.now() - Number(job.elapsedMs || 0)
      state.buildClock = setInterval(() => {
        const element = $('#build-elapsed')
        if (element) element.textContent = `${Math.round((Date.now() - started) / 1000)} s`
      }, 1000)
    }
  }

  async function startBuild(event) {
    event.preventDefault()
    const submit = $('#build-submit')
    submit.disabled = true
    try {
      const body = {
        field: $('#build-field').value.trim(),
        concepts: $('#build-concepts').value.split(/\r?\n/).map((v) => v.trim()).filter(Boolean),
        from: $('#build-from').value,
        to: $('#build-to').value,
        outDir: $('#build-out').value.trim(),
        categories: $('#build-categories').value.split(/[\s,]+/).map((v) => v.trim()).filter(Boolean),
        maxPapers: Number($('#build-max').value),
        seed: Number($('#build-seed').value),
        offline: $('#build-offline').checked,
        autoLabel: $('#build-label').checked,
        autoDirections: $('#build-directions').checked,
        autoFullText: $('#build-fulltext').checked,
      }
      saveLastBuild(body)
      const url = buildApi('api/build')
      url.searchParams.set('op', 'start')
      url.searchParams.set('key', window.__FIELD_ATLAS_ACTION__ || '')
      url.searchParams.set('payload', JSON.stringify(body))
      const response = await fetch(url, { cache: 'no-store' })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`)
      state.buildJob = { id: payload.jobId, status: 'queued', stage: 'queued', detail: '任务已进入队列', elapsedMs: 0 }
      renderBuildJob(state.buildJob)
      void pollBuild(payload.jobId)
    } catch (error) {
      state.buildJob = { status: 'error', stage: 'error', detail: '无法启动构建', error: error instanceof Error ? error.message : String(error), elapsedMs: 0 }
      renderBuildJob(state.buildJob)
    } finally {
      submit.disabled = false
    }
  }

  async function pollBuild(id) {
    let failures = 0
    while (state.buildJob?.id === id) {
      try {
        const url = buildApi('api/build')
        url.searchParams.set('id', id)
        const response = await fetch(url, { cache: 'no-store' })
        const job = await response.json()
        if (!response.ok) throw new Error(job.error || `HTTP ${response.status}`)
        failures = 0
        state.buildJob = job
        renderBuildJob(job)
        if (job.status === 'done') {
          const loaded = await loadRemote(job.root)
          if (loaded && job.warning) {
            job.detail = '图谱已生成并打开；自动标注未完成'
            renderBuildJob(job)
            return
          }
          if (loaded) {
            state.buildJob = null
            $('#build-dialog')?.close()
            toast(job.warning ? `图谱已打开；${job.warning}` : `已生成并打开：${job.papers} 篇论文 · ${job.nodes} 个节点${job.labelled ? ` · ${job.labelled} 个概述` : ''}${job.directed ? ` · ${job.directed}/${job.leafTotal} 个方向` : ''}`)
          } else {
            job.error = `图谱已写入 ${job.root}，但自动载入失败；请关闭此窗口后打开该目录。`
            renderBuildJob(job)
          }
          return
        }
        if (job.status === 'error' || job.status === 'cancelled') return
      } catch (error) {
        failures += 1
        if (failures >= 5) {
          state.buildJob = { ...state.buildJob, detail: '无法读取任务状态；请保持应用运行并稍后重试', error: error instanceof Error ? error.message : String(error) }
          renderBuildJob(state.buildJob)
          failures = 0
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 800))
    }
  }

  async function cancelBuild() {
    const job = state.buildJob
    if (!job?.id) return
    $('#build-cancel').disabled = true
    try {
      const url = buildApi('api/build')
      url.searchParams.set('id', job.id)
      url.searchParams.set('op', 'cancel')
      url.searchParams.set('key', window.__FIELD_ATLAS_ACTION__ || '')
      const response = await fetch(url, { cache: 'no-store' })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`)
      state.buildJob = payload
      renderBuildJob(payload)
    } catch (error) {
      state.buildJob = { ...job, error: error instanceof Error ? error.message : String(error) }
      renderBuildJob(state.buildJob)
    } finally {
      $('#build-cancel').disabled = false
    }
  }

  function init(data) {
    state.data = data
    state.byId = new Map(data.tree.map((node) => [node.id, node]))
    state.papers = new Map(data.papers.map((paper) => [paper.id, paper]))
    state.directions = new Map(data.directions.map((entry) => [entry.nodeId, entry]))
    state.selected = data.manifest.tree.rootId
    state.collapsed = new Set()
    state.query = ''
    state.tab = 'overview'
    shell()
    renderDirections()
    renderTree()
    renderInspector()
    requestAnimationFrame(fitTree)
  }

  function loadScreen(root, error) {
    $('#app').innerHTML = `<div class="load-screen"><form class="load-card" id="load-form">
      <div class="brand"><div class="brand-mark">FA</div><div><div class="brand-title">Field Atlas</div><div class="brand-sub">交互式领域工作台</div></div></div>
      <h1>生成或打开领域图谱</h1><p>从研究方向和时间窗开始，在同一工作台完成检索、聚类、综述与知识树；也可以打开已有图谱继续分析。</p>
      <div class="load-actions"><button class="load-button" id="start-build" type="button">＋ 生成新图谱</button></div>
      <div class="load-divider">打开已有图谱</div>
      <div class="load-row"><input class="load-input" id="atlas-root" value="${esc(root || '')}" placeholder="包含 atlas.json 的绝对目录" aria-label="图谱目录"><button class="load-button secondary" type="submit">打开图谱</button></div>
      ${error ? `<div class="load-error">${esc(error)}</div>` : ''}
      <div class="load-note">也可以直接打开图谱目录中的 workbench.html；那个文件内嵌数据，完全离线可用。</div>
    </form></div>`
    $('#load-form').addEventListener('submit', (event) => {
      event.preventDefault()
      loadRemote($('#atlas-root').value.trim())
    })
    $('#start-build').addEventListener('click', openBuildDialog)
    renderBuildJob(state.buildJob)
  }

  async function loadRemote(root) {
    if (!root) { loadScreen('', ''); return false }
    loadScreen(root, '正在读取…')
    try {
      const url = new URL('api/atlas', document.baseURI)
      url.searchParams.set('root', root)
      const response = await fetch(url)
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`)
      const page = new URL(document.baseURI)
      page.searchParams.set('root', root)
      history.replaceState(null, '', page.href)
      init(payload)
      return true
    } catch (error) {
      loadScreen(root, error instanceof Error ? error.message : String(error))
      return false
    }
  }

  const embedded = window.__FIELD_ATLAS_DATA__
  if (embedded) init(embedded)
  else loadRemote(new URLSearchParams(location.search).get('root') || '')
})()
