const archiveVersion = '72f78a4f5524fb8e777d';
/* Scheme graphs are rendered locally. The host owns data loading and course navigation. */
const schemeGraphInstances = new WeakMap();
let schemeGraphSequence = 0;

function renderSchemeGraph(container, graph, language = 'zh', accent) {
  schemeGraphInstances.get(container)?.destroy();
  const zh = language === 'zh';
  const words = zh ? {
    search: '在图中查找课程', placeholder: '课程号或课程名', clear: '清除查找',
    courses: '门课', relations: '条关联', matches: '个匹配', noMatches: '没有匹配的课程',
    required: '必修', elective: '选修及方向必修', external: '方案外课程',
    prerequisite: '先修', corequisite: '共修', optional: '选项之一', uncertain: '原文关联，逻辑待确认',
    zoomIn: '放大', zoomOut: '缩小', fit: '显示全图', resetFocus: '取消聚焦',
    expand: '全屏查看', collapse: '退出全屏', map: '课程依赖关系图',
    titleUnavailable: '课程名称暂未收录', isolate: '没有已记录连线的课程',
    before: '此课的先修', concurrent: '此课的共修', after: '后续课程', coAfter: '将此课列为共修的课程',
    linked: '已关联课程', noLinks: '暂无已记录的课程关联', close: '关闭课程面板',
    details: '打开课程详情', rules: '完整课程条件', issues: '需核对的条件',
    hint: '滚轮缩放 · 拖动平移 · 点选课程查看路径 · 在侧栏打开详情',
    note: '依赖取自现有 SIS 大纲。点击先修或共修图例可隐藏对应连线，选中课程查看具体条件。',
    selected: '已聚焦', empty: '这个修读计划还没有课程数据', overview: '课程与关系',
    zoom: '缩放比例', minimap: '全图导航', prerequisiteOriginal: '先修原文', corequisiteOriginal: '共修原文',
    prerequisiteConditions: '先修条件', corequisiteConditions: '共修条件', none: '无', unknown: '条件待核对',
    unavailable: '暂无可用大纲', and: '且', or: '或', atLeast: n => '至少满足 ' + n + ' 项',
  } : {
    search: 'Find a course in this graph', placeholder: 'Course code or title', clear: 'Clear search',
    courses: 'courses', relations: 'links', matches: 'matches', noMatches: 'No matching courses',
    required: 'Required', elective: 'Electives & stream requirements', external: 'Outside this scheme',
    prerequisite: 'Prerequisite', corequisite: 'Co-requisite', optional: 'One of the options', uncertain: 'Source mention; logic unconfirmed',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', fit: 'Fit all courses', resetFocus: 'Clear focus',
    expand: 'Expand graph', collapse: 'Exit expanded view', map: 'Course dependency graph',
    titleUnavailable: 'Course title unavailable', isolate: 'Courses without recorded links',
    before: 'Prerequisites for this course', concurrent: 'Co-requisites for this course', after: 'Subsequent courses', coAfter: 'Courses listing this as a co-requisite',
    linked: 'Related courses', noLinks: 'No course links recorded', close: 'Close course panel',
    details: 'Open course details', rules: 'Full course conditions', issues: 'Conditions to check',
    hint: 'Scroll to zoom · Drag to pan · Select a course to trace its paths',
    note: 'Based on archived SIS outlines. Toggle prerequisites or co-requisites in the legend. Select a course for its conditions.',
    selected: 'Focused', empty: 'No course data is available for this scheme yet', overview: 'Courses and links',
    zoom: 'Zoom level', minimap: 'Graph navigator', prerequisiteOriginal: 'Prerequisite source text', corequisiteOriginal: 'Co-requisite source text',
    prerequisiteConditions: 'Prerequisite conditions', corequisiteConditions: 'Co-requisite conditions', none: 'None', unknown: 'Condition needs review',
    unavailable: 'No available outline', and: 'AND', or: 'OR', atLeast: n => 'Meet at least ' + n + ' items',
  };
  const doc = container.ownerDocument;
  const svgNS = 'http://www.w3.org/2000/svg';
  const controller = new AbortController();
  const signal = controller.signal;
  const prefix = 'scheme-graph-' + (++schemeGraphSequence);
  const collator = new Intl.Collator(zh ? 'zh-CN' : 'en', {numeric: true});
  const local = (record, key) => String(record?.[key + '_' + (zh ? 'zh' : 'en')] || record?.[key + '_en'] || record?.[key + '_zh'] || '');
  const nodeTitle = node => local(node, 'title') || words.titleUnavailable;
  const make = (name, className, text) => {
    const element = doc.createElement(name);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  };
  const makeSVG = (name, attributes = {}, text) => {
    const element = doc.createElementNS(svgNS, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (text != null) element.textContent = text;
    return element;
  };
  const listen = (element, event, callback, options = {}) => element.addEventListener(event, callback, {...options, signal});
  const nodes = new Map();
  for (const source of graph?.nodes || []) {
    const id = String(source.id ?? source.code ?? '').trim();
    if (!id || nodes.has(id)) continue;
    nodes.set(id, {...source, id, kind: ['required', 'elective'].includes(source.kind) ? source.kind : 'external'});
  }
  const edges = [];
  const seenEdges = new Set();
  for (const source of graph?.edges || []) {
    const from = String(source.from ?? '').trim();
    const to = String(source.to ?? '').trim();
    if (!from || !to) continue;
    const kind = source.kind === 'corequisite' ? 'corequisite' : 'prerequisite';
    const edge = {...source, from, to, kind, optional: Boolean(source.optional), uncertain: Boolean(source.uncertain)};
    const key = [from, to, kind, edge.optional, edge.uncertain].join('\0');
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    edges.push(edge);
    for (const id of [from, to]) if (!nodes.has(id)) nodes.set(id, {id, kind: 'external'});
  }
  const incoming = new Map([...nodes.keys()].map(id => [id, []]));
  const outgoing = new Map([...nodes.keys()].map(id => [id, []]));
  for (const edge of edges) {
    incoming.get(edge.to).push(edge);
    outgoing.get(edge.from).push(edge);
  }
  const issuesFor = node => {
    const issues = !zh && node.issues_en?.length ? node.issues_en : node.issues || [];
    return issues.map(issue => typeof issue === 'string' ? issue : local(issue, 'text') || local(issue, 'message')).filter(Boolean);
  };

  const root = make('section', 'sg-root');
  root.lang = zh ? 'zh-CN' : 'en';
  const toolbar = make('div', 'sg-toolbar');
  const searchWrap = make('div', 'sg-search-wrap');
  const searchIcon = make('span', 'sg-search-icon');
  searchIcon.setAttribute('aria-hidden', 'true');
  const search = make('input', 'sg-search');
  search.type = 'search';
  search.autocomplete = 'off';
  search.placeholder = words.placeholder;
  search.setAttribute('aria-label', words.search);
  searchWrap.append(searchIcon, search);
  const status = make('span', 'sg-count', nodes.size + ' ' + words.courses + ' · ' + edges.length + ' ' + words.relations);
  status.setAttribute('role', 'status');
  const tools = make('div', 'sg-tools');
  function tool(label, text, action) {
    const button = make('button', 'sg-tool', text);
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    listen(button, 'click', action);
    tools.append(button);
    return button;
  }
  tool(words.zoomOut, '−', () => zoomAt(1 / 1.85));
  const zoomLabel = tool(words.fit, '100%', () => fitView());
  tool(words.zoomIn, '+', () => zoomAt(1.85));
  tool(words.fit, '⊡', () => fitView());
  const fullButton = tool(words.expand, '⤢', () => setExpanded(!root.classList.contains('sg-expanded')));
  fullButton.setAttribute('aria-pressed', 'false');
  toolbar.append(searchWrap, status, tools);

  const visibleKinds = new Set(['prerequisite', 'corequisite']);
  const legend = make('div', 'sg-legend');
  for (const kind of ['required', 'elective', 'external']) {
    const item = make('span', 'sg-legend-item sg-category-key');
    item.append(make('i', 'sg-swatch sg-swatch-' + kind), make('span', '', words[kind]));
    legend.append(item);
  }
  for (const [kind,label] of [
    ['before', zh ? '前继课程' : 'Upstream'], ['current', zh ? '当前课程' : 'Selected'],
    ['after', zh ? '后继课程' : 'Downstream'], ['both', zh ? '双向关联' : 'Both directions']
  ]) {
    const item = make('span', 'sg-legend-item sg-path-key');
    item.append(make('i', 'sg-swatch sg-path-' + kind), make('span', '', label));
    legend.append(item);
  }
  for (const kind of ['prerequisite', 'corequisite', 'optional', 'uncertain']) {
    const interactive = kind === 'prerequisite' || kind === 'corequisite';
    const item = make(interactive ? 'button' : 'span', 'sg-legend-item' + (interactive ? ' sg-edge-toggle' : ''));
    item.append(make('i', 'sg-line-key sg-line-key-' + kind), make('span', '', words[kind]));
    if (interactive) {
      item.type = 'button';
      item.dataset.edgeKind = kind;
      item.setAttribute('aria-pressed', 'true');
      item.title = zh ? '点击显示或隐藏' + words[kind] + '关联' : 'Show or hide ' + words[kind].toLowerCase() + ' links';
      listen(item, 'click', () => {
        if (visibleKinds.has(kind)) visibleKinds.delete(kind);
        else visibleKinds.add(kind);
        item.setAttribute('aria-pressed', String(visibleKinds.has(kind)));
        for (const {edge, element} of edgeElements) element.classList.toggle('sg-edge-hidden', !visibleKinds.has(edge.kind));
        if (selectedId) selectNode(selectedId);
        else updateSearch();
      });
    }
    legend.append(item);
  }
  const dense = edges.length > 45 || edges.length > nodes.size * 1.5;
  const allLinks = make('button','sg-mode',zh ? '全部连线' : 'All links');
  const miniToggle = make('button','sg-mode',zh ? '小地图' : 'Minimap');
  const modes = make('div','sg-modes');
  for (const button of [allLinks, miniToggle]) button.type = 'button';
  modes.append(allLinks, miniToggle);
  legend.append(modes);
  function setModes(all, mini) {
    root.classList.toggle('sg-on-demand', !all);
    allLinks.setAttribute('aria-pressed', String(all));
    miniToggle.setAttribute('aria-pressed', String(mini));
    minimap.style.display = mini ? 'block' : 'none';
  }
  listen(allLinks, 'click', () => setModes(allLinks.getAttribute('aria-pressed') !== 'true', miniToggle.getAttribute('aria-pressed') === 'true'));
  listen(miniToggle, 'click', () => setModes(allLinks.getAttribute('aria-pressed') === 'true', miniToggle.getAttribute('aria-pressed') !== 'true'));
  const body = make('div', 'sg-body');
  const viewport = make('div', 'sg-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('aria-label', words.map);
  const svg = makeSVG('svg', {class: 'sg-canvas', role: 'group', 'aria-label': words.map});
  const definitions = makeSVG('defs');
  const marker = makeSVG('marker', {id: prefix + '-arrow', viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '5', markerHeight: '5', orient: 'auto'});
  marker.append(makeSVG('path', {d: 'M1 1 L9 5 L1 9 Z', fill: 'context-stroke'}));
  definitions.append(marker);
  const world = makeSVG('g', {class: 'sg-world'});
  const edgeLayer = makeSVG('g', {class: 'sg-edges', 'aria-hidden': 'true'});
  const nodeLayer = makeSVG('g', {class: 'sg-nodes'});
  world.append(edgeLayer, nodeLayer);
  svg.append(definitions, world);
  const results = make('div', 'sg-results');
  results.hidden = true;
  results.setAttribute('role', 'list');
  const minimap = makeSVG('svg', {class: 'sg-minimap', 'aria-label': words.minimap, role: 'button', tabindex: '0'});
  const miniViewport = makeSVG('rect', {class: 'sg-mini-viewport', rx: '7'});
  const focusPill = make('button', 'sg-clear-focus', words.resetFocus + ' ×');
  focusPill.type = 'button';
  focusPill.hidden = true;
  listen(focusPill, 'click', () => selectNode(null));
  setModes(!dense, false);
  viewport.append(svg, results, focusPill, minimap);
  const panel = make('aside', 'sg-details');
  panel.hidden = true;
  panel.setAttribute('aria-label', words.details);
  body.append(viewport, panel);
  const footer = make('div', 'sg-footer');
  footer.append(make('span', 'sg-gesture-hint', (zh ? '悬停查看直接关联 · 点击查看完整路径 · 滚轮缩放 · 拖动平移' : 'Hover for direct links · Select a course for its paths · Scroll to zoom · Drag to pan')), make('span', 'sg-note', words.note));
  root.append(toolbar, legend, body, footer);
  container.replaceChildren(root);

  const nodeWidth = 218;
  const nodeHeight = 84;
  const layerGap = 124;
  const rowGap = 38;
  const positions = new Map();
  const nodeBands = new Map();
  let worldWidth = 500;
  let worldHeight = 300;
  let selectedId = null;
  let zoom = 1;
  let translateX = 0;
  let translateY = 0;
  let viewportWidth = 0;
  let viewportHeight = 0;
  let fitted = false;
  let suppressClick = false;

  let pointerStartNode = null;
  let expandedReturnFocus;
  let resizeFrame;
  const pointerPositions = new Map();
  const nodeElements = new Map();
  const edgeElements = [];
  const miniElements = new Map();
  const searchIndex = new Map([...nodes].map(([id, node]) => [id, [id, node.title_en, node.title_zh].filter(Boolean).join(' ').normalize('NFKC').toLocaleLowerCase()]));

  function layout() {
    const remaining = new Set(nodes.keys());
    const groups = [];
    while (remaining.size) {
      const first = remaining.values().next().value;
      const found = [first];
      remaining.delete(first);
      for (let index = 0; index < found.length; index++) {
        const id = found[index];
        for (const edge of [...incoming.get(id), ...outgoing.get(id)]) {
          const other = edge.from === id ? edge.to : edge.from;
          if (remaining.delete(other)) found.push(other);
        }
      }
      groups.push(found);
    }
    const connected = groups.filter(group => group.length > 1 || incoming.get(group[0]).length);
    connected.sort((a, b) => b.length - a.length || collator.compare(a[0], b[0]));
    const standalone = groups.filter(group => group.length === 1 && !incoming.get(group[0]).length && !outgoing.get(group[0]).length).flat();
    standalone.sort((a, b) => collator.compare(a, b));
    const charts = connected.map(ids => layoutComponent(ids));
    const showLayers = dense && charts.length && new Set([...charts[0].bands.values()].map(b=>b.rank)).size > 1;
    const targetWidth = Math.max(4 * (nodeWidth + layerGap) - layerGap, ...charts.map(chart => chart.width));
    let x = 32;
    let y = showLayers ? 116 : 72;
    let shelfHeight = 0;
    for (const chart of charts) {
      if (x > 32 && x + chart.width > targetWidth + 32) {
        x = 32;
        y += shelfHeight + 80;
        shelfHeight = 0;
      }
      if (showLayers && chart === charts[0]) {
        const levels = new Map([...chart.bands.values()].map(b => [b.rank,b]));
        for (const [rank,band] of levels) {
          const center = x + (band.left + band.right)/2;
          const title = (zh ? '第 ' + (rank+1) + ' 层' : 'Layer ' + (rank+1));
          world.insertBefore(makeSVG('text',{class:'sg-layer-label',x:center,y:y-66,'text-anchor':'middle'},title), edgeLayer);
          world.insertBefore(makeSVG('rect',{class:'sg-layer-band',x:x+band.left-16,y:y-18,width:band.right-band.left+32,height:chart.height+36,rx:28}),edgeLayer);
        }
      }
      for (const [id, point] of chart.points) {
        positions.set(id, {x: x + point.x, y: y + point.y});
        const band = chart.bands.get(id);
        nodeBands.set(id, {left: x + band.left, right: x + band.right, top: y, bottom: y + chart.height, rank: band.rank});
      }
      shelfHeight = Math.max(shelfHeight, chart.height);
      x += chart.width + 90;
    }
    let lastBottom = charts.length ? y + shelfHeight : 0;
    if (standalone.length) {
      const headingY = lastBottom + 46;
      const label = makeSVG('text', {class: 'sg-section-label', x: '32', y: headingY + 'px'}, words.isolate);
      world.insertBefore(label, edgeLayer);
      const columns = Math.max(1, Math.floor((targetWidth + rowGap) / (nodeWidth + rowGap)));
      standalone.forEach((id, index) => positions.set(id, {
        x: 32 + (index % columns) * (nodeWidth + rowGap),
        y: headingY + 28 + Math.floor(index / columns) * (nodeHeight + rowGap),
      }));
      lastBottom = headingY + 28 + Math.ceil(standalone.length / columns) * (nodeHeight + rowGap);
    }
    worldWidth = Math.max(500, ...[...positions.values()].map(point => point.x + nodeWidth + 50));
    worldHeight = Math.max(260, lastBottom + 32);
  }

  function layoutComponent(ids, focus = null) {
    const links = focus ? focus.links : edges;
    const allowed = focus && new Set(links);
    const included = new Set(ids);
    const parent = new Map(ids.map(id => [id, id]));
    function find(id) {
      if (parent.get(id) !== id) parent.set(id, find(parent.get(id)));
      return parent.get(id);
    }
    for (const edge of links) {
      if (edge.kind === 'corequisite' && !edge.uncertain && included.has(edge.from) && included.has(edge.to)) parent.set(find(edge.to), find(edge.from));
    }
    const arcs = new Map();
    for (const id of ids) if (!arcs.has(find(id))) arcs.set(find(id), new Set());
    for (const edge of links) {
      if (edge.kind !== 'prerequisite' || edge.uncertain || !included.has(edge.from) || !included.has(edge.to)) continue;
      const from = find(edge.from);
      const to = find(edge.to);
      if (from !== to) arcs.get(from).add(to);
    }
    // Place ancestors before the pivot, descendants after it, including links
    // with uncertain conditions. These ordering constraints are never drawn.
    if (focus) {
      const pivot = find(focus.id);
      for (const id of ids) {
        const key = find(id);
        if (key === pivot) continue;
        if (focus.before.has(id)) arcs.get(key).add(pivot);
        if (focus.after.has(id)) arcs.get(pivot).add(key);
      }
    }
    const visitIndex = new Map();
    const low = new Map();
    const stack = [];
    const onStack = new Set();
    const componentByRoot = new Map();
    const components = [];
    function visit(id) {
      visitIndex.set(id, visitIndex.size);
      low.set(id, visitIndex.get(id));
      stack.push(id);
      onStack.add(id);
      for (const other of arcs.get(id)) {
        if (!visitIndex.has(other)) {
          visit(other);
          low.set(id, Math.min(low.get(id), low.get(other)));
        } else if (onStack.has(other)) low.set(id, Math.min(low.get(id), visitIndex.get(other)));
      }
      if (low.get(id) !== visitIndex.get(id)) return;
      const group = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        componentByRoot.set(member, components.length);
        group.push(member);
      } while (member !== id);
      components.push(group);
    }
    for (const id of arcs.keys()) if (!visitIndex.has(id)) visit(id);
    const next = components.map(() => new Set());
    const degrees = components.map(() => 0);
    const ranks = components.map(() => 0);
    for (const [from, targets] of arcs) {
      for (const to of targets) {
        const a = componentByRoot.get(from);
        const b = componentByRoot.get(to);
        if (a === b || next[a].has(b)) continue;
        next[a].add(b);
        degrees[b]++;
      }
    }
    const queue = degrees.flatMap((degree, index) => degree === 0 ? [index] : []);
    for (const component of queue) {
      for (const other of next[component]) {
        ranks[other] = Math.max(ranks[other], ranks[component] + 1);
        if (--degrees[other] === 0) queue.push(other);
      }
    }
    const rankById = new Map(ids.map(id => [id, ranks[componentByRoot.get(find(id))]]));
    const columns = new Map();
    for (const id of ids) {
      const rank = rankById.get(id);
      if (!columns.has(rank)) columns.set(rank, []);
      columns.get(rank).push(id);
    }
    const orderedColumns = [...columns].sort(([a], [b]) => a - b).map(([, members]) => members.sort(collator.compare));
    // Sweep in both directions and keep the ordering with fewest crossings between ranks.
    const order = new Map();
    const indexColumn = col => col.forEach((id,i) => order.set(id,(i+.5)/col.length));
    orderedColumns.forEach(indexColumn);
    const pairs = new Map();
    for (const id of ids) for (const edge of outgoing.get(id)) {
      if ((allowed && !allowed.has(edge)) || edge.uncertain || edge.kind !== 'prerequisite' || rankById.get(id) === rankById.get(edge.to)) continue;
      const key = rankById.get(id) + ':' + rankById.get(edge.to);
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key).push(edge);
    }
    function cost() {
      let total = 0;
      for (const links of pairs.values()) for (let i=0; i<links.length; i++) {
        const a = links[i];
        const x = order.get(a.from), y = order.get(a.to);
        total += Math.abs(x-y) * .1;
        for (let j=0; j<i; j++) {
          const b = links[j];
          if ((x-order.get(b.from))*(y-order.get(b.to)) < 0) total++;
        }
      }
      return total;
    }
    let best = cost(), saved = orderedColumns.map(col=>col.slice());
    for (let pass=0; pass<8; pass++) {
      const forward = pass%2 === 0;
      for (const col of forward ? orderedColumns : [...orderedColumns].reverse()) {
        const scores = new Map();
        for (const id of col) {
          let sum = .15*order.get(id), weight = .15;
          for (const edge of (forward ? incoming : outgoing).get(id)) {
            const other = forward ? edge.from : edge.to;
            if ((allowed && !allowed.has(edge)) || edge.uncertain || rankById.get(id) === rankById.get(other)) continue;
            const w = 1 / Math.abs(rankById.get(id)-rankById.get(other));
            sum += w*order.get(other);
            weight += w;
          }
          scores.set(id,sum/weight);
        }
        col.sort((a,b)=>scores.get(a)-scores.get(b));
        indexColumn(col);
      }
      const current = cost();
      if (current < best) { best=current; saved=orderedColumns.map(col=>col.slice()); }
    }
    orderedColumns.splice(0,orderedColumns.length,...saved);
    const points = new Map();
    const bands = new Map();
    // Keep each rank compact and place neighbouring courses at similar heights.
    let maximumRows = Math.max(5, Math.ceil(Math.sqrt(ids.length * .95)));
    if (focus) {
      let bestScale = -1;
      const tallest = Math.max(...orderedColumns.map(col => col.length));
      for (let rows = 1; rows <= tallest; rows++) {
        let w = -layerGap, h = 0;
        for (const col of orderedColumns) {
          const across = Math.ceil(col.length / rows);
          w += across*(nodeWidth+38)-38+layerGap;
          h = Math.max(h, Math.ceil(col.length/across)*(nodeHeight+rowGap)-rowGap);
        }
        const scale = Math.min(focus.width/(w+60), focus.height/(h+60));
        if (scale >= bestScale) { bestScale = scale; maximumRows = rows; }
      }
    }
    const span = column => Math.ceil(column.length / maximumRows);
    const rowsInLayer = column => Math.ceil(column.length / span(column));
    const height = Math.max(...orderedColumns.map(rowsInLayer)) * (nodeHeight + rowGap) - rowGap;
    let left = 0;
    for (const [rank, column] of orderedColumns.entries()) {
      const rowCount = rowsInLayer(column);
      const offsetY = Math.floor((height + rowGap - rowCount * (nodeHeight + rowGap)) / (2 * (nodeHeight + rowGap))) * (nodeHeight + rowGap);
      const across = span(column);
      column.forEach((id, index) => points.set(id, {
        x: left + index % across * (nodeWidth + 38),
        y: offsetY + Math.floor(index / across) * (nodeHeight + rowGap),
      }));
      const right = left + across * (nodeWidth + 38) - 38;
      for (const id of column) bands.set(id, {left, right, rank});
      left = right + layerGap;
    }
    return {points, bands, width: left - layerGap + 40, height};
  }

  const measure = doc.createElement('canvas').getContext('2d');
  function codeSize(id) {
    if (!measure) return id.length > 7 ? 35 : 40;
    measure.font = '750 42px Inter, Arial, sans-serif';
    return Math.min(42, Math.floor(42 * (nodeWidth-26) / measure.measureText(id).width));
  }

  function roundPath(points) {
    points = points.filter(([x,y],i) => !i || x !== points[i-1][0] || y !== points[i-1][1]);
    let path = 'M' + points[0].join(' ');
    for (let index = 1; index < points.length - 1; index++) {
      const a = points[index - 1];
      const b = points[index];
      const c = points[index + 1];
      const before = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const after = Math.hypot(c[0] - b[0], c[1] - b[1]);
      if (!before || !after) continue;
      const radius = Math.min(10, before / 2, after / 2);
      const enter = b.map((value, axis) => value + (a[axis] - value) * radius / before);
      const exit = b.map((value, axis) => value + (c[axis] - value) * radius / after);
      path += ' L' + enter.join(' ') + ' Q' + b.join(' ') + ' ' + exit.join(' ');
    }
    return path + ' L' + points.at(-1).join(' ');
  }

  function edgePath(edge, index) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    const fromBand = nodeBands.get(edge.from);
    const toBand = nodeBands.get(edge.to);
    const y1 = from.y + nodeHeight / 2;
    const y2 = to.y + nodeHeight / 2;
    if (edge.from === edge.to) {
      return `M${from.x + nodeWidth - 30} ${from.y} C${from.x + nodeWidth - 30} ${from.y - 38},${from.x + nodeWidth + 36} ${from.y - 38},${from.x + nodeWidth + 36} ${from.y + 16} C${from.x + nodeWidth + 36} ${y1},${from.x + nodeWidth + 18} ${y1},${from.x + nodeWidth + 4} ${y1}`;
    }
    if (!fromBand || !toBand) return roundPath([[from.x + nodeWidth, y1], [to.x - 4, y2]]);
    const start = from.x + nodeWidth;
    const end = to.x - 5;
    if (end > start && end-start <= layerGap && toBand.rank === fromBand.rank + 1) {
      const bend = (end-start)*.52;
      return `M${start} ${y1} C${start+bend} ${y1},${end-bend} ${y2},${end} ${y2}`;
    }
    if (fromBand.rank === toBand.rank && from.x === to.x) {
      const lane = start + 13;
      return roundPath([[start,y1],[lane,y1],[lane,y2],[start+3,y2]]);
    }
    const sourceGapY = from.y + nodeHeight + rowGap / 2;
    const targetGapY = to.y - rowGap / 2;
    const exitX = fromBand.right + 22;
    const enterX = toBand.left - 22;
    const initial = [
      [from.x + nodeWidth, y1], [from.x + nodeWidth + 12, y1],
      [from.x + nodeWidth + 12, sourceGapY], [exitX, sourceGapY],
    ];
    const final = [[enterX, targetGapY], [to.x - 12, targetGapY], [to.x - 12, y2], [to.x - 4, y2]];
    if (toBand.rank === fromBand.rank + 1) {
      const middle = (exitX + enterX) / 2;
      return roundPath([...initial, [middle, sourceGapY], [middle, targetGapY], ...final]);
    }
    // All ranks share the same row grid. Cross skipped ranks in the nearest free gutter.
    const corridorY = Math.round(((sourceGapY + targetGapY)/2 - fromBand.top + rowGap/2)/(nodeHeight+rowGap))*(nodeHeight+rowGap) + fromBand.top - rowGap/2 + (index % 3 - 1)*5;
    return roundPath([...initial, [exitX, corridorY], [enterX, corridorY], ...final]);
  }

  function previewLinks(id) {
    if (selectedId || search.value.trim()) id = null;
    root.classList.toggle('sg-preview', Boolean(id));
    const neighbours = new Set([id]);
    for (const {edge,element} of edgeElements) {
      const direct = Boolean(id) && visibleKinds.has(edge.kind) && (edge.from === id || edge.to === id);
      element.classList.toggle('sg-direct', direct);
      if (direct) { neighbours.add(edge.from); neighbours.add(edge.to); }
    }
    for (const [key,element] of nodeElements) element.classList.toggle('sg-neighbour', Boolean(id) && neighbours.has(key));
  }

  function draw() {
    if (!nodes.size) {
      viewport.append(make('p', 'sg-empty', words.empty));
      return;
    }
    layout();
    edges.forEach((edge, index) => {
      const path = makeSVG('path', {
        class: ['sg-edge', 'sg-edge-' + edge.kind, edge.optional ? 'sg-edge-optional' : '', edge.uncertain ? 'sg-edge-uncertain' : ''].filter(Boolean).join(' '),
        d: edgePath(edge, index),
        ...(edge.uncertain ? {} : {'marker-end': `url(#${prefix}-arrow)`}),
      });
      edgeLayer.append(path);
      edgeElements.push({edge, element: path});
    });
    for (const [id, node] of nodes) {
      const position = positions.get(id);
      const group = makeSVG('g', {
        class: 'sg-node sg-node-' + node.kind,
        transform: `translate(${position.x} ${position.y})`,
        'data-graph-node': id, role: 'button', tabindex: '0',
        'aria-label': [id, nodeTitle(node), words[node.kind]].join(' · '),
        'aria-pressed': 'false',
      });
      group.append(makeSVG('title', {}, [id, nodeTitle(node), words[node.kind], ...issuesFor(node)].join('\n')));
      group.append(makeSVG('rect', {class: 'sg-node-halo', x: '-5', y: '-5', width: nodeWidth + 10, height: nodeHeight + 10, rx: '23'}));
      group.append(makeSVG('rect', {class: 'sg-node-box', width: nodeWidth, height: nodeHeight, rx: '19'}));
      group.append(makeSVG('text', {
        class: 'sg-node-code', x: nodeWidth/2, y: nodeHeight/2,
        'text-anchor':'middle', 'dominant-baseline':'central',
        'font-size':codeSize(id)
      }, id));
      listen(group,'pointerenter',event => {
        if (event.pointerType === 'mouse' && !pointerPositions.size && !selectedId) previewLinks(id);
      });
      listen(group,'pointerleave',() => { if (root.classList.contains('sg-preview')) previewLinks(null); });
      listen(group,'focus',() => { if (!selectedId) previewLinks(id); });
      listen(group,'blur',() => previewLinks(null));
      nodeLayer.append(group);
      nodeElements.set(id, group);
      const mini = makeSVG('rect', {class: 'sg-mini-node sg-mini-' + node.kind, x: position.x, y: position.y, width: nodeWidth, height: nodeHeight, rx: '15'});
      minimap.append(mini);
      miniElements.set(id, mini);
    }
    minimap.setAttribute('viewBox', `0 0 ${worldWidth} ${worldHeight}`);
    minimap.append(miniViewport);
  }

  let overview;
  function arrangeFocus() {
    if (!overview) overview = {points:new Map(positions), bands:new Map(nodeBands), width:worldWidth, height:worldHeight};
    let chart = overview;
    if (selectedId) {
      const before = trace(selectedId,'before'), after = trace(selectedId,'after');
      const ids = [...new Set([...before, ...after])];
      const links = edges.filter(e => visibleKinds.has(e.kind) &&
        ((before.has(e.from) && before.has(e.to)) || (after.has(e.from) && after.has(e.to))));
      chart = layoutComponent(ids, {id:selectedId, before, after, links,
        width:viewport.clientWidth || 900, height:viewport.clientHeight || 500});
    }
    positions.clear();
    nodeBands.clear();
    const pad = selectedId ? 30 : 0;
    worldWidth = chart.width + (selectedId ? 20 : 0);
    worldHeight = chart.height + 2*pad;
    for (const [id,element] of nodeElements) {
      const point = chart.points.get(id), mini = miniElements.get(id);
      element.style.display = mini.style.display = point ? '' : 'none';
      if (!point) continue;
      const x = point.x+pad, y = point.y+pad;
      positions.set(id,{x,y});
      const band = chart.bands.get(id);
      if (band) nodeBands.set(id,selectedId ? {left:band.left+pad,right:band.right+pad,top:pad,bottom:pad+chart.height,rank:band.rank} : band);
      element.setAttribute('transform',`translate(${x} ${y})`);
      mini.setAttribute('x',x);
      mini.setAttribute('y',y);
    }
    edgeElements.forEach(({edge,element},index) => {
      const show = positions.has(edge.from) && positions.has(edge.to) && (!selectedId || element.dataset.path);
      element.style.display = show ? '' : 'none';
      if (show) element.setAttribute('d',edgePath(edge,index));
    });
    minimap.setAttribute('viewBox',`0 0 ${worldWidth} ${worldHeight}`);
  }

  function applyTransform() {
    if (!viewportWidth || !viewportHeight) return;
    const contentWidth = worldWidth * zoom;
    const contentHeight = worldHeight * zoom;
    translateX = contentWidth + 48 < viewportWidth ? (viewportWidth - contentWidth) / 2
      : Math.min(24, Math.max(viewportWidth - contentWidth - 24, translateX));
    translateY = contentHeight + 48 < viewportHeight ? (viewportHeight - contentHeight) / 2
      : Math.min(24, Math.max(viewportHeight - contentHeight - 24, translateY));
    world.setAttribute('transform', `translate(${translateX} ${translateY}) scale(${zoom})`);
    zoomLabel.textContent = Math.round(zoom * 100) + '%';
    const x = Math.max(0, -translateX / zoom);
    const y = Math.max(0, -translateY / zoom);
    const right = Math.min(worldWidth, (viewportWidth - translateX) / zoom);
    const bottom = Math.min(worldHeight, (viewportHeight - translateY) / zoom);
    miniViewport.setAttribute('x', x);
    miniViewport.setAttribute('y', y);
    miniViewport.setAttribute('width', Math.max(0, right - x));
    miniViewport.setAttribute('height', Math.max(0, bottom - y));

  }

  let zoomFrame = 0;
  let targetZoom = 1;
  function stopZoom() {
    cancelAnimationFrame(zoomFrame);
    zoomFrame = 0;
  }

  function fitView(ids) {
    stopZoom();
    if (!positions.size || !viewportWidth || !viewportHeight) return;
    const found = ids ? [...ids].filter(id => positions.has(id)).map(id => positions.get(id)) : [...positions.values()];
    if (!found.length) return;
    const minX = Math.min(...found.map(point => point.x));
    const minY = Math.min(...found.map(point => point.y)) - (!selectedId && !ids && dense ? 94 : 0);
    const maxX = Math.max(...found.map(point => point.x + nodeWidth));
    const maxY = Math.max(...found.map(point => point.y + nodeHeight));
    zoom = selectedId
      ? Math.max(.035, Math.min(1.6, (viewportWidth-16)/worldWidth, (viewportHeight-16)/worldHeight))
      : Math.max(.035, Math.min(1, (viewportWidth - 72) / (maxX - minX), (viewportHeight - 72) / (maxY - minY)));
    translateX = (viewportWidth - (maxX - minX) * zoom) / 2 - minX * zoom;
    translateY = (viewportHeight - (maxY - minY) * zoom) / 2 - minY * zoom;
    fitted = true;
    applyTransform();
  }

  let anchorX, anchorY, lastFrame;
  function zoomStep(now) {
    const blend = 1 - Math.exp(-Math.max(1, now-lastFrame)/32);
    lastFrame = now;
    const done = Math.abs(Math.log(targetZoom/zoom)) < .001;
    scaleAt(done ? targetZoom/zoom : (targetZoom/zoom)**blend, anchorX, anchorY);
    zoomFrame = done ? 0 : requestAnimationFrame(zoomStep);
  }
  function zoomAt(factor, x = viewportWidth / 2, y = viewportHeight / 2) {
    anchorX=x; anchorY=y;
    targetZoom = Math.min(4, Math.max(.035, (zoomFrame ? targetZoom : zoom) * factor));
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      stopZoom();
      scaleAt(targetZoom / zoom, x, y);
    } else if (!zoomFrame) {
      lastFrame = performance.now()-8;
      zoomFrame = requestAnimationFrame(zoomStep);
    }
  }

  function scaleAt(factor, x, y) {
    const next = Math.min(4, Math.max(.035, zoom * factor));
    translateX = x - (x - translateX) * next / zoom;
    translateY = y - (y - translateY) * next / zoom;
    zoom = next;
    applyTransform();
  }

  function trace(seed, direction) {
    const found = new Set([seed]);
    const queue = [seed];
    for (let index = 0; index < queue.length; index++) {
      const id = queue[index];
      const candidates = direction === 'before' ? incoming.get(id) : outgoing.get(id);
      for (const edge of candidates) {
        if (!visibleKinds.has(edge.kind)) continue;
        const other = direction === 'before' ? edge.from : edge.to;
        if (found.has(other)) continue;
        found.add(other);
        queue.push(other);
      }
      for (const edge of [...incoming.get(id), ...outgoing.get(id)]) {
        if (edge.kind !== 'corequisite' || !visibleKinds.has(edge.kind)) continue;
        const other = edge.from === id ? edge.to : edge.from;
        if (!found.has(other)) { found.add(other); queue.push(other); }
      }
    }
    return found;
  }

  function conditionExpression(expression) {
    if (!expression) return make('span', 'sg-condition-unknown', words.unknown);
    if (expression.type === 'none') return make('span', '', words.none);
    if (expression.type === 'unknown') {
      const text = local(expression, 'text') || expression.text || words.unknown;
      return make('span', 'sg-condition-unknown', text);
    }
    if (expression.type === 'course') {
      const button = make('button', 'sg-condition-course', expression.code);
      button.type = 'button';
      if (nodes.has(expression.code)) listen(button, 'click', () => selectNode(expression.code));
      else listen(button, 'click', () => container.dispatchEvent(new CustomEvent('scheme-graph-course', {bubbles: true, detail: {code: expression.code}})));
      return button;
    }
    const group = make('span', 'sg-condition-group');
    if (expression.type === 'atLeast') group.append(make('span', 'sg-condition-operator', words.atLeast(expression.count)));
    group.append(doc.createTextNode('('));
    (expression.items || []).forEach((item, index) => {
      if (index) group.append(make('span', 'sg-condition-operator', expression.type === 'all' ? words.and : expression.type === 'any' ? words.or : ' · '));
      group.append(conditionExpression(item));
    });
    group.append(doc.createTextNode(')'));
    return group;
  }

  function renderConditions(node) {
    const sections = [];
    for (const key of ['prerequisite', 'corequisite']) {
      const rule = node.requirements?.[key] || node.requirements?.[key + 's'];
      if (!rule) continue;
      const block = make('section', 'sg-condition-block');
      block.append(make('h4', '', words[key + 'Conditions']));
      const expression = make('div', 'sg-condition-expression');
      expression.append(rule.state === 'unavailable' ? make('span', 'sg-condition-unknown', words.unavailable) : conditionExpression(rule.expression));
      block.append(expression);
      sections.push(block);
    }
    return sections;
  }

  function renderPanel(node) {
    panel.replaceChildren();
    const heading = make('div', 'sg-detail-heading');
    const titleWrap = make('div');
    titleWrap.append(make('span', 'sg-detail-kind sg-detail-kind-' + node.kind, words[node.kind]), make('h3', 'sg-detail-code', node.id));
    const close = make('button', 'sg-detail-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', words.close);
    listen(close, 'click', () => selectNode(null));
    heading.append(titleWrap, close);
    panel.append(heading, make('p', 'sg-detail-title', nodeTitle(node)));
    if (node.streams?.length) panel.append(make('p', 'sg-detail-streams', (!zh && node.streams_en?.length ? node.streams_en : node.streams).map(stream => typeof stream === 'string' ? stream : local(stream, 'name')).filter(Boolean).join(' · ')));
    const issues = issuesFor(node);
    if (issues.length) {
      const block = make('details', 'sg-issue-details');
      block.append(make('summary', '', words.issues + ' · ' + issues.length));
      const list = make('ul');
      for (const issue of issues) list.append(make('li', '', issue));
      block.append(list);
      panel.append(block);
    }
    const action = make('button', 'sg-course-details', words.details + ' ↗');
    action.type = 'button';
    listen(action, 'click', () => container.dispatchEvent(new CustomEvent('scheme-graph-course', {bubbles: true, detail: {code: node.id}})));
    if (node.available) panel.append(action);
    panel.append(...renderConditions(node));
    const sections = [
      [words.before, incoming.get(node.id).filter(edge => edge.kind === 'prerequisite'), 'from'],
      [words.concurrent, incoming.get(node.id).filter(edge => edge.kind === 'corequisite'), 'from'],
      [words.after, outgoing.get(node.id).filter(edge => edge.kind === 'prerequisite'), 'to'],
      [words.coAfter, outgoing.get(node.id).filter(edge => edge.kind === 'corequisite'), 'to'],
    ];
    let relationCount = 0;
    for (const [label, relations, side] of sections) {
      if (!relations.length) continue;
      const block = make('section', 'sg-detail-relations');
      block.append(make('h4', '', label));
      const list = make('ul');
      for (const edge of relations) {
        relationCount++;
        const other = nodes.get(edge[side]);
        const item = make('li');
        const button = make('button', 'sg-related-course');
        button.type = 'button';
        button.append(make('strong', '', other.id), make('span', '', nodeTitle(other)));
        if (edge.optional || edge.uncertain) button.append(make('small', '', edge.uncertain ? words.uncertain : words.optional));
        listen(button, 'click', () => selectNode(other.id));
        item.append(button);
        list.append(item);
      }
      block.append(list);
      panel.append(block);
    }
    if (!relationCount) panel.append(make('p', 'sg-no-links', words.noLinks));
    const requirements = node.requirements;
    if (requirements) {
      const sourceText = make('details', 'sg-rule-details');
      sourceText.append(make('summary', '', words.rules));
      for (const key of ['prerequisite', 'corequisite']) {
        const rule = requirements[key] || requirements[key + 's'];
        const text = typeof rule === 'string' ? rule : local(rule, 'source') || local(rule, 'text');
        if (!text) continue;
        sourceText.append(make('h4', '', key === 'prerequisite' ? words.prerequisiteOriginal : words.corequisiteOriginal), make('p', '', text));
      }
      if (sourceText.childElementCount > 1) panel.append(sourceText);
    }
    panel.scrollTop = 0;
  }

  function selectNode(id, options = {}) {
    if (id != null && !nodes.has(String(id))) return;
    if (root.classList.contains('sg-preview')) previewLinks(null);
    const clearing = selectedId && id == null;
    selectedId = id == null ? null : String(id);
    root.classList.toggle('sg-has-selection', Boolean(selectedId));
    allLinks.hidden = Boolean(selectedId);
    focusPill.hidden = !selectedId;
    panel.hidden = !selectedId;
    search.value = '';
    results.hidden = true;
    const before = selectedId ? trace(selectedId, 'before') : new Set();
    const after = selectedId ? trace(selectedId, 'after') : new Set();
    const related = new Set([...before, ...after]);
    const direction = (up, down) => up && down ? 'both' : up ? 'before' : down ? 'after' : '';

    if (selectedId) {
      renderPanel(nodes.get(selectedId));
    }
    for (const [key, element] of nodeElements) {
      const path = key === selectedId ? 'current' : direction(before.has(key), after.has(key));
      element.dataset.path = path;
      miniElements.get(key).dataset.path = path;
      element.classList.toggle('sg-selected', key === selectedId);
      element.classList.toggle('sg-muted', Boolean(selectedId) && !related.has(key));
      element.classList.remove('sg-search-hit');
      element.setAttribute('aria-pressed', String(key === selectedId));
      miniElements.get(key).classList.toggle('sg-mini-muted', Boolean(selectedId) && !related.has(key));
    }
    for (const {edge, element} of edgeElements) {
      const path = direction(before.has(edge.from) && before.has(edge.to), after.has(edge.from) && after.has(edge.to));
      element.dataset.path = path;
      element.classList.toggle('sg-adjacent', edge.from === selectedId || edge.to === selectedId);
      const active = !selectedId || Boolean(path);
      element.classList.toggle('sg-edge-muted', !active);
      element.classList.toggle('sg-edge-selected', Boolean(selectedId) && active);
    }
    status.textContent = selectedId ? selectedId + ' · ' + related.size + ' ' + words.linked : nodes.size + ' ' + words.courses + ' · ' + edges.length + ' ' + words.relations;
    if (selectedId || clearing) {
      arrangeFocus();
      resize(false);
      if (!options.restore) fitView();
    }
  }

  function updateSearch() {
    if (root.classList.contains("sg-preview")) previewLinks(null);
    const tokens = search.value.normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    if (selectedId) {
      selectedId = null;
      root.classList.remove('sg-has-selection');
      allLinks.hidden = false;
      panel.hidden = true;
      focusPill.hidden = true;
      for (const element of nodeElements.values()) element.setAttribute('aria-pressed', 'false');
      arrangeFocus();
      resize(false);
      fitView();
    }
    const matches = tokens.length ? [...nodes.keys()].filter(id => tokens.every(token => searchIndex.get(id).includes(token))) : [];
    const found = new Set(matches);
    for (const [id, element] of nodeElements) {
      delete element.dataset.path;
      delete miniElements.get(id).dataset.path;
      element.classList.remove('sg-selected');
      element.classList.toggle('sg-muted', Boolean(tokens.length) && !found.has(id));
      element.classList.toggle('sg-search-hit', found.has(id));
      miniElements.get(id).classList.toggle('sg-mini-muted', Boolean(tokens.length) && !found.has(id));
    }
    for (const {element} of edgeElements) {
      element.classList.toggle('sg-edge-muted', Boolean(tokens.length));
      delete element.dataset.path;
      element.classList.remove('sg-edge-selected');
    }
    results.replaceChildren();
    results.hidden = !tokens.length;
    if (!tokens.length) {
      status.textContent = nodes.size + ' ' + words.courses + ' · ' + edges.length + ' ' + words.relations;
      return;
    }
    status.textContent = matches.length + ' ' + words.matches;
    if (!matches.length) results.append(make('p', '', words.noMatches));
    for (const id of matches.slice(0, 12)) {
      const button = make('button', 'sg-search-result');
      button.type = 'button';
      button.append(make('strong', '', id), make('span', '', nodeTitle(nodes.get(id))));
      listen(button, 'click', () => selectNode(id));
      results.append(button);
    }
    if (matches.length && matches.length <= 12) fitView(matches);
  }

  function resize(refit = true) {
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    if (!width || !height) return;
    const oldWidth = viewportWidth;
    const oldHeight = viewportHeight;
    viewportWidth = width;
    viewportHeight = height;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    if (selectedId && refit && (width !== oldWidth || height !== oldHeight)) {
      arrangeFocus();
      fitView();
    } else if (!fitted) {
      fitView();
    } else if (refit && oldWidth && Math.abs(width - oldWidth) > oldWidth * .3) fitView();
    else {
      translateX += (width - oldWidth) / 2;
      translateY += (height - oldHeight) / 2;
      applyTransform();
    }
  }

  function setExpanded(expanded) {
    if (expanded) expandedReturnFocus = doc.activeElement;
    root.classList.toggle('sg-expanded', expanded);
    fullButton.textContent = expanded ? '↙' : '⤢';
    fullButton.title = expanded ? words.collapse : words.expand;
    fullButton.setAttribute('aria-label', fullButton.title);
    fullButton.setAttribute('aria-pressed', String(expanded));
    requestAnimationFrame(() => resize());
    if (!expanded) expandedReturnFocus?.focus({preventScroll: true});
  }

  function setAccent(colour) {
    const candidate = typeof colour === 'string' && CSS.supports('color', colour) ? colour : getComputedStyle(container).getPropertyValue('--accent').trim() || '#5a4acb';
    root.style.setProperty('--sg-accent', candidate);
    if (measure) {
      measure.fillStyle = '#5a4acb';
      measure.fillStyle = candidate;
      measure.fillRect(0, 0, 1, 1);
      const [r, g, b] = measure.getImageData(0, 0, 1, 1).data;
      const luminance = [.2126 * r, .7152 * g, .0722 * b].reduce((a, b) => a + b) / 255;
      root.style.setProperty('--sg-accent-ink', luminance > .62 ? '#20243b' : '#ffffff');
    }
  }

  listen(search, 'input', updateSearch);
  listen(search, 'keydown', event => {
    if (event.key === 'Escape') { search.value = ''; updateSearch(); search.blur(); }
    if (event.key === 'Enter') {
      event.preventDefault();
      results.querySelector('button')?.click();
    }
    if (event.key === 'ArrowDown') { event.preventDefault(); results.querySelector('button')?.focus(); }
  });
  listen(svg, 'click', event => {
    if (suppressClick) { suppressClick = false; return; }
    const id = event.target.closest('[data-graph-node]')?.getAttribute('data-graph-node');
    selectNode(id ?? null);
  });
  listen(svg, 'dblclick', event => {
    const id = event.target.closest('[data-graph-node]')?.getAttribute('data-graph-node');
    if (id) fitView(new Set([...trace(id, 'before'), ...trace(id, 'after')]));
  });
  listen(svg, 'keydown', event => {
    const id = event.target.closest('[data-graph-node]')?.getAttribute('data-graph-node');
    if (!id || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    selectNode(id);
  });
  listen(viewport, 'keydown', event => {
    if (event.target === search || event.target.closest('button, input')) return;
    if (['+', '=', '-', '0', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape'].includes(event.key)) event.preventDefault();
    if (event.key === '+' || event.key === '=') zoomAt(1.85);
    if (event.key === '-') zoomAt(1 / 1.85);
    if (event.key === '0') fitView();
    if (event.key === 'ArrowLeft') translateX += 70;
    if (event.key === 'ArrowRight') translateX -= 70;
    if (event.key === 'ArrowUp') translateY += 70;
    if (event.key === 'ArrowDown') translateY -= 70;
    if (event.key === 'Escape') selectNode(null);
    applyTransform();
  });
  listen(viewport, 'wheel', event => {
    if (event.target.closest('.sg-results')) return;
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY) && !event.ctrlKey) {
      translateX -= event.deltaX;
      applyTransform();
    } else {
      zoomAt(Math.exp(-event.deltaY * (event.deltaMode === 1 ? .18 : event.deltaMode === 2 ? .75 : event.ctrlKey ? .021 : .0068)), event.clientX - rect.left, event.clientY - rect.top);
    }
  }, {passive: false});
  function pointerGesture() {
    const points = [...pointerPositions.values()];
    const [a, b = a] = points;
    const rect = viewport.getBoundingClientRect();
    return {x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top, distance: Math.hypot(a.x - b.x, a.y - b.y)};
  }
  listen(viewport, 'pointerdown', event => {
    if (event.button !== 0 || event.target.closest('button, input, .sg-results, .sg-minimap')) return;
    stopZoom();
    pointerPositions.set(event.pointerId, {x: event.clientX, y: event.clientY});
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('sg-panning');
    if (pointerPositions.size === 1) {
      suppressClick = false;
      pointerStartNode = event.target.closest('[data-graph-node]')?.getAttribute('data-graph-node') || null;
    } else suppressClick = true;
  });
  listen(viewport, 'pointermove', event => {
    if (!pointerPositions.has(event.pointerId)) return;
    const before = pointerGesture();
    pointerPositions.set(event.pointerId, {x: event.clientX, y: event.clientY});
    const after = pointerGesture();
    const deltaX = after.x - before.x;
    const deltaY = after.y - before.y;
    if (Math.abs(deltaX) + Math.abs(deltaY) > 1 || pointerPositions.size > 1) suppressClick = true;
    translateX += deltaX;
    translateY += deltaY;
    if (before.distance) scaleAt((after.distance / before.distance) ** 1.45, after.x, after.y);
    else applyTransform();
  });
  listen(viewport, 'pointerup', event => {
    if (!pointerPositions.has(event.pointerId)) return;
    if (pointerPositions.size === 1 && !suppressClick) {
      selectNode(pointerStartNode);
    }
    suppressClick = true;
  });
  listen(viewport, 'lostpointercapture', event => {
    pointerPositions.delete(event.pointerId);
    if (!pointerPositions.size) viewport.classList.remove('sg-panning');
  });
  listen(minimap, 'click', event => {
    const matrix = minimap.getScreenCTM();
    if (!matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    translateX = viewportWidth / 2 - point.x * zoom;
    translateY = viewportHeight / 2 - point.y * zoom;
    applyTransform();
    event.stopPropagation();
  });
  listen(minimap, 'keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fitView(); } });
  listen(doc, 'keydown', event => {
    if (event.key === 'Escape' && root.classList.contains('sg-expanded')) setExpanded(false);
    if (event.key === 'Tab' && root.classList.contains('sg-expanded')) {
      const focusable = [...root.querySelectorAll('input, button:not([hidden]), [tabindex="0"]')].filter(element => element.getClientRects().length);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  draw();
  setAccent(accent);
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => resize());
  });
  observer.observe(viewport);
  const api = {
    snapshot() {
      return {selectedId, all:allLinks.getAttribute('aria-pressed') === 'true', mini:miniToggle.getAttribute('aria-pressed') === 'true', query:search.value, kinds:[...visibleKinds], expanded:root.classList.contains('sg-expanded'),
        zoom:zoom, x:translateX, y:translateY};
    },
    restore(state) {
      if (!state) return;
      stopZoom();
      setModes(state.all ?? !dense, Boolean(state.mini));
      visibleKinds.clear();
      for (const kind of state.kinds) visibleKinds.add(kind);
      for (const button of legend.querySelectorAll('[data-edge-kind]')) button.setAttribute('aria-pressed',String(visibleKinds.has(button.dataset.edgeKind)));
      for (const {edge,element} of edgeElements) element.classList.toggle('sg-edge-hidden',!visibleKinds.has(edge.kind));
      if (root.classList.contains('sg-expanded') !== state.expanded) setExpanded(state.expanded);
      selectNode(state.selectedId, {restore:true});
      search.value = state.query;
      if (state.query) updateSearch();
      zoom = state.zoom;
      translateX = state.x;
      translateY = state.y;
      applyTransform();
    },
    destroy() {
      stopZoom();
      controller.abort();
      observer.disconnect();
      cancelAnimationFrame(resizeFrame);
      pointerPositions.clear();
      root.remove();
      schemeGraphInstances.delete(container);
    },
    setAccent,
    selectNode,
    fit: fitView,
    reset() { search.value = ''; selectNode(null); fitView(); },
  };
  schemeGraphInstances.set(container, api);
  return api;
}

globalThis.renderSchemeGraph = renderSchemeGraph;

const plannerStorageKey = 'cuhksz-sis-planner-2026-27-term2-v1';
const plannerDayCodes = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const plannerFieldNames = ['code', 'title', 'instructor', 'time', 'credits'];
const plannerPalette = [
  { hex: '#A89BF2', zh: '鸢尾紫', en: 'Iris' },
  { hex: '#83BEF2', zh: '晴空蓝', en: 'Sky' },
  { hex: '#72CDBD', zh: '薄荷绿', en: 'Mint' },
  { hex: '#A0CE82', zh: '鼠尾草', en: 'Sage' },
  { hex: '#E5C46E', zh: '蜂蜜黄', en: 'Honey' },
  { hex: '#E8A37F', zh: '杏桃橙', en: 'Apricot' },
  { hex: '#E597B4', zh: '玫瑰粉', en: 'Rose' },
  { hex: '#C6A2DD', zh: '丁香紫', en: 'Lilac' },
  { hex: '#7BB9CB', zh: '湖水蓝', en: 'Lagoon' },
  { hex: '#A5B1C9', zh: '雾霭蓝', en: 'Slate' },
];
const plannerCopy = {
  zh: {
    cart: '购物车', emptyCart: '左上角点击「探索」，搜索课程并加入购物车。', timetable: '模拟课表',
    term: '2026–27 第二学期',
    remove: '移出购物车', addSection: '添加班次', schedule: '排入课表',
    colour: '课程颜色', code: '课程代码', title: '课程名称', instructor: '授课老师',
    time: '时间', credits: '学分', fields: '课表字段', noConflict: '无冲突',
    conflict: '有冲突', timePending: '上课时间待定', notAvailable: '班次信息待更新',
    incomplete: '以下班次没有完整时段，暂未绘入课表。', unknownCredits: '门课程学分待定',
    days: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
    drop: '松开即可排入课表', drag: '拖入课表', section: '班次', sections: '个班次',
  },
  en: {
    cart: 'Shopping cart', emptyCart: 'Add a course to your cart in the catalogue to see it here.', timetable: 'Timetable',
    term: '2026–27 Term 2',
    remove: 'Remove from cart', addSection: 'Add a section', schedule: 'Add to timetable',
    colour: 'Course colour', code: 'Course code', title: 'Course title', instructor: 'Instructor',
    time: 'Time', credits: 'credits', fields: 'Show on course blocks', noConflict: 'No conflict',
    conflict: 'Time conflict!', timePending: 'Time TBA', notAvailable: 'Section awaiting update',
    incomplete: 'These sections have incomplete meeting times and cannot yet be drawn.', unknownCredits: 'courses with credits TBA',
    days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    drop: 'Drop to add to timetable', drag: 'Drag into timetable', section: 'Section', sections: 'sections',
  },
};
const collapsedCourses = new Set();
let plannerState;
let plannerDraggingKey = '';
let plannerFitFrame;

function plannerWords() {
  return plannerCopy[language];
}

function cleanPlannerState(value) {
  const source = value && typeof value === 'object' ? value : {};
  const items = Array.isArray(source.items) ? source.items : [];
  const unique = new Map();
  for (const item of items.slice(0, 500)) {
    if (!item || typeof item.code !== 'string' || !/^[A-Z]{2,8}\d{4}[A-Z]?$/.test(item.code)) continue;
    const id = String(item.id ?? '');
    if (!id || id.length > 100) continue;
    unique.set(item.code + ':' + id, { code: item.code, id, scheduled: item.scheduled === true });
  }
  const colours = {};
  for (const [code, index] of Object.entries(source.colours || {}).slice(0, 1000)) {
    if (/^[A-Z]{2,8}\d{4}[A-Z]?$/.test(code) && Number.isInteger(index) && index >= 0 && index < plannerPalette.length) colours[code] = index;
  }
  const fields = Array.isArray(source.fields)
    ? plannerFieldNames.filter(field => source.fields.includes(field)) : [...plannerFieldNames];
  return { items: [...unique.values()], colours, fields };
}

function currentPlannerState() {
  plannerState ??= cleanPlannerState(readLocal(plannerStorageKey, null));
  return plannerState;
}

function capturePlanner() {
  const state = currentPlannerState();
  return { items: state.items.map(item => ({ ...item })), colours: { ...state.colours }, fields: [...state.fields] };
}

function restorePlanner(snapshot) {
  plannerState = cleanPlannerState(snapshot);
  writeLocal(plannerStorageKey, plannerState);
  renderPlanner();
  document.dispatchEvent(new Event('planner-change'));
}

function plannerCourse(code) {
  return courses.find(course => course.code === code);
}

function plannerSections(course) {
  return Array.isArray(course?.plannerSections) ? course.plannerSections : [];
}

function plannerKey(item) {
  return item.code + ':' + item.id;
}

function inCart(code, sectionId) {
  return currentPlannerState().items.some(item => item.code === code && (sectionId == null || item.id === String(sectionId)));
}

function savePlannerAction() {
  writeLocal(plannerStorageKey, currentPlannerState());
  renderPlanner();
  document.dispatchEvent(new Event('planner-change'));
  recordAction();
}

function toggleCart(code, sectionId) {
  const state = currentPlannerState();
  const course = plannerCourse(code);
  const available = plannerSections(course);
  if (sectionId == null && inCart(code)) {
    state.items = state.items.filter(item => item.code !== code);
    savePlannerAction();
    return false;
  }
  const section = sectionId == null
    ? available.find(item => /LEC/i.test(item.component || item.label)) || available[0]
    : available.find(item => String(item.id) === String(sectionId));
  if (!section) return false;
  const id = String(section.id);
  const existing = state.items.findIndex(item => item.code === code && item.id === id);
  if (existing >= 0) state.items.splice(existing, 1);
  else state.items.push({ code, id, scheduled: false });
  savePlannerAction();
  return existing < 0;
}

function plannerColour(code) {
  const choice = currentPlannerState().colours[code];
  const index = choice ?? [...code].reduce((sum, character) => sum + character.charCodeAt(0), 0) % plannerPalette.length;
  const hex = plannerPalette[index].hex;
  const rgb = [1, 3, 5].map(start => Number.parseInt(hex.slice(start, start + 2), 16)).join(', ');
  return { index, hex, rgb };
}

function plannerMinutes(value) {
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour <= 24 && minute < 60 && (hour < 24 || minute === 0) ? hour * 60 + minute : null;
}

function plannerClock(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map(number => String(number).padStart(2, '0')).join(':');
}

function plannerDays(value) {
  const text = Array.isArray(value) ? value.join('') : String(value ?? '');
  const compact = text.replace(/[\s,、/]/g, '');
  if (/^(Mo|Tu|We|Th|Fr|Sa|Su)+$/i.test(compact)) {
    return [...new Set(compact.match(/../g).map(day => plannerDayCodes.findIndex(code => code.toLowerCase() === day.toLowerCase())))];
  }
  return [];
}

function plannerTeacher(meeting) {
  return [...new Set(instructorEntities(meeting).map(instructorLabel).filter(Boolean))].join(' / ') || 'TBA';
}

function plannerMeetings(section) {
  return Array.isArray(section?.meetings) ? section.meetings : [];
}

function plannerCredits(course) {
  const valid = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  if (!valid(course?.credits)) return null;
  const minimum = Number(course.credits);
  const maximum = valid(course.credits_max) ? Number(course.credits_max) : minimum;
  return { minimum, maximum: Math.max(minimum, maximum) };
}

function plannerCreditLabel(course) {
  const credits = plannerCredits(course);
  if (!credits) return 'TBA';
  return credits.minimum === credits.maximum ? String(credits.minimum) : credits.minimum + '–' + credits.maximum;
}

function plannerMeetingLabel(meeting, copy) {
  const days = plannerDays(meeting.days).map(day => copy.days[day]).join(', ');
  const start = plannerMinutes(meeting.start);
  const end = plannerMinutes(meeting.end);
  return [days, start !== null && end !== null ? plannerClock(start) + '–' + plannerClock(end) : 'TBA'].filter(Boolean).join(' ');
}

function plannerSessionLabel(item, section, copy) {
  return section?.label || item.id || copy.section;
}

function sectionComponent(section) {
  const label = section?.label || '';
  const component = section?.component || label.match(/[-–—]([A-Za-z]+)/)?.[1];
  if (component) return component.toUpperCase();
  return {L:'LEC', T:'TUT', B:'LAB'}[label[0]] || '';
}

function plannerSessionCard(item, course, section, copy) {
  const key = plannerKey(item);
  const label = plannerSessionLabel(item, section, copy);
  const component = sectionComponent(section);
  const options = plannerSections(course).filter(candidate => !component || sectionComponent(candidate) === component);
  const optionMarkup = options.map(candidate => `<option value="${e(candidate.id)}"${String(candidate.id) === item.id ? ' selected' : ''}>${e(candidate.label || candidate.id)}</option>`).join('');
  const meetings = [...new Set(plannerMeetings(section).map(meeting => plannerMeetingLabel(meeting, copy) + ' · ' + plannerTeacher(meeting)))];
  return `<div class="planner-cart-session" draggable="true" data-planner-key="${e(key)}">
    <div class="planner-session-top">
      <button type="button" class="planner-drag-handle" draggable="true" data-planner-drag aria-label="${e(copy.drag + ' ' + item.code + ' ' + label)}" title="${e(copy.drag)}">⠿</button>
      <label class="planner-session-check"><input type="checkbox" data-planner-scheduled="${e(key)}" data-planner-focus="schedule-${e(key)}"${item.scheduled ? ' checked' : ''}${section ? '' : ' disabled'} aria-label="${e(copy.schedule + ' ' + item.code + ' ' + label)}"><span class="sr-only">${e(copy.schedule)}</span></label>
      <select data-planner-section="${e(key)}" data-planner-focus="section-${e(key)}" aria-label="${e(item.code + ' ' + copy.section)}"${section ? '' : ' disabled'}>${section ? optionMarkup : `<option>${e(label)}</option>`}</select>
      <button type="button" class="planner-remove" data-planner-remove="${e(key)}" aria-label="${e(copy.remove + ' ' + item.code + ' ' + label)}" title="${e(copy.remove)}">×</button>
    </div>
    <p class="planner-session-times">${section ? meetings.map(e).join('<br>') || 'TBA' : e(copy.notAvailable)}</p>
  </div>`;
}

function plannerCartMarkup(copy) {
  const grouped = new Map();
  for (const item of currentPlannerState().items) {
    if (!grouped.has(item.code)) grouped.set(item.code, []);
    grouped.get(item.code).push(item);
  }
  const cards = [...grouped].map(([code, items]) => {
    const course = plannerCourse(code);
    const colour = plannerColour(code);
    const available = plannerSections(course);
    const remaining = available.filter(section => !items.some(item => item.id === String(section.id)));
    const colours = plannerPalette.map((option, index) => `<button type="button" class="planner-colour" style="--swatch:${option.hex}" data-planner-colour="${e(code)}" data-colour-index="${index}" data-planner-focus="colour-${e(code)}-${index}" aria-label="${e(option[language])}" aria-pressed="${index === colour.index}" title="${e(option[language])}">${index === colour.index ? '✓' : ''}</button>`).join('');
    const collapsed = collapsedCourses.has(code);
    return `<article class="planner-cart-course" style="--course-rgb:${colour.rgb}">
      <div class="planner-cart-course-heading"><button class="cart-fold" type="button" data-fold="${e(code)}" aria-label="${e(code + ' ' + localField(course, 'title'))}" aria-expanded="${!collapsed}">›</button><button class="planner-course-link" type="button" data-planner-view-course="${e(code)}">${e(code)}</button>
        <span class="planner-cart-course-name" title="${e(localField(course, 'title'))}">${e(localField(course, 'title'))}</span>
        <span>${e(plannerCreditLabel(course))} ${e(copy.credits)}</span></div>
      <div class="cart-options" ${collapsed ? 'hidden' : ''}>
      <div class="planner-palette" role="group" aria-label="${e(code + ' ' + copy.colour)}">${colours}</div>
      ${items.map(item => plannerSessionCard(item, course, available.find(section => String(section.id) === item.id), copy)).join('')}
      ${remaining.length ? `<select class="planner-add-section" data-planner-add="${e(code)}" data-planner-focus="add-${e(code)}" aria-label="${e(code + ' ' + copy.addSection)}"><option value="">${e(copy.addSection)}</option>${remaining.map(section => `<option value="${e(section.id)}">${e(section.label || section.id)}</option>`).join('')}</select>` : ''}
      </div>
    </article>`;
  }).join('');
  return `<div class="catalogue-heading personal-heading"><h2 id="cart-title">${e(copy.cart)}</h2><span class="result-count">${e(words().results(grouped.size))}</span></div>
    <div class="planner-cart-list course-list" tabindex="0">${cards || `<div class="course-empty">${e(copy.emptyCart)}</div>`}</div>`;
}

function scheduledPlannerItems() {
  return currentPlannerState().items.filter(item => item.scheduled).map(item => {
    const course = plannerCourse(item.code);
    return { ...item, course, section: plannerSections(course).find(section => String(section.id) === item.id) };
  });
}

function assignPlannerTextLanes(group) {
  const laneEnds = [];
  for (const block of group) {
    let lane = laneEnds.findIndex(end => end <= block.start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = block.end;
    block.lane = lane;
  }
  for (const block of group) block.lanes = laneEnds.length;
}

function plannerCalendarData() {
  const scheduled = scheduledPlannerItems();
  const counts = new Map();
  const duplicates = new Set();
  for (const item of scheduled) {
    const type = sectionComponent(item.section);
    if (!type) continue;
    const key = item.code + ':' + type;
    if (counts.has(key)) {
      duplicates.add(plannerKey(counts.get(key)));
      duplicates.add(plannerKey(item));
    }
    counts.set(key, item);
  }
  const blocks = [];
  const pending = [];
  const seen = new Set();
  for (const item of scheduled) {
    let incomplete = !item.section || !plannerMeetings(item.section).length;
    for (const meeting of plannerMeetings(item.section)) {
      const days = plannerDays(meeting.days);
      const start = plannerMinutes(meeting.start);
      const end = plannerMinutes(meeting.end);
      if (!days.length || start === null || end === null || end <= start) {
        incomplete = true;
        continue;
      }
      for (const day of days) {
        const signature = [plannerKey(item), day, start, end, plannerTeacher(meeting)].join('|');
        if (seen.has(signature)) continue;
        seen.add(signature);
        blocks.push({ item, meeting, day, start, end, conflict: duplicates.has(plannerKey(item)) });
      }
    }
    if (incomplete) pending.push(item);
  }
  const byDay = plannerDayCodes.map((_, day) => blocks.filter(block => block.day === day).sort((a, b) => a.start - b.start));
  for (const day of byDay) {
    for (let left = 0; left < day.length; left++) {
      for (let right = left + 1; right < day.length && day[right].start < day[left].end; right++) {
        if (plannerKey(day[left].item) === plannerKey(day[right].item)) continue;
        day[left].conflict = true;
        day[right].conflict = true;
      }
    }
  }
  for (const day of byDay) {
    let group = [];
    let groupEnd = -1;
    for (const block of day) {
      if (block.start >= groupEnd && group.length) {
        assignPlannerTextLanes(group);
        group = [];
      }
      group.push(block);
      groupEnd = Math.max(groupEnd, block.end);
    }
    assignPlannerTextLanes(group);
  }
  const first = Math.min(510, ...blocks.map(block => block.start));
  const last = Math.max(1260, ...blocks.map(block => block.end));
  const start = Math.floor(first / 30) * 30;
  const end = Math.ceil(last / 30) * 30;
  const dayCount = Math.max(5, ...blocks.map(block => block.day + 1));
  return { scheduled, byDay, pending, start, end, dayCount, duplicates, conflict: duplicates.size > 0 || blocks.some(block => block.conflict) };
}

function plannerBlockText({item, meeting, start, end}, copy) {
  const label = plannerSessionLabel(item, item.section, copy);
  return {
    code: item.code + ' · ' + label.replace(/\(.*$/, ''),
    title: localField(item.course, 'title'),
    instructor: plannerTeacher(meeting),
    time: plannerClock(start) + '–' + plannerClock(end),
    credits: plannerCreditLabel(item.course) + ' ' + copy.credits,
  };
}

function plannerBlockMarkup(block, rangeStart, rangeEnd, copy, backgroundOnly = false) {
  const { item, meeting, start, end } = block;
  const colour = plannerColour(item.code);
  const label = plannerSessionLabel(item, item.section, copy);
  const text = plannerBlockText(block, copy);
  const title = [item.code, localField(item.course, 'title'), label, copy.days[block.day], text.time, text.instructor, text.credits].filter(Boolean).join(' · ');
  const top = (start - rangeStart) * 100 / (rangeEnd - rangeStart);
  const height = (end - start) * 100 / (rangeEnd - rangeStart);
  if (backgroundOnly) return `<div class="planner-event-fill${block.conflict ? ' is-conflict' : ''}" style="--course-rgb:${colour.rgb};top:${top}%;height:${height}%" aria-hidden="true"></div>`;
  const fields = currentPlannerState().fields.map(field => `<span class="planner-event-line planner-event-${field}">${e(text[field])}</span>`).join('');
  return `<div class="planner-event${block.conflict ? ' is-conflict' : ''}" style="--course-rgb:${colour.rgb};--text-lane:${block.lane};--text-lanes:${block.lanes};top:${top}%;height:${height}%" ><button type="button" class="planner-event-text" data-slot="${e(plannerKey(item))}" aria-label="${e(title)}" aria-controls="slot-actions" aria-haspopup="dialog">${fields}</button></div>`;
}

function plannerTotalCredits(scheduled) {
  const unique = new Map(scheduled.filter(item => item.course && item.section).map(item => [item.code, item.course]));
  let minimum = 0;
  let maximum = 0;
  let missing = 0;
  for (const course of unique.values()) {
    const credit = plannerCredits(course);
    if (!credit) missing++;
    else { minimum += credit.minimum; maximum += credit.maximum; }
  }
  const round = value => Number(value.toFixed(2)).toLocaleString(locale());
  const label = minimum === maximum ? round(minimum) : round(minimum) + '–' + round(maximum);
  return { label: (missing ? '≥ ' : '') + label, missing };
}

function plannerFields(copy) {
  return `<fieldset class="planner-fields" aria-label="${e(copy.fields)}">${plannerFieldNames.map(field => `<label><input type="checkbox" data-planner-field="${field}" data-planner-focus="field-${field}"${currentPlannerState().fields.includes(field) ? ' checked' : ''}><span>${e(copy[field])}</span></label>`).join('')}</fieldset>`;
}

function plannerCalendarMarkup(copy) {
  const calendar = plannerCalendarData();
  const credits = plannerTotalCredits(calendar.scheduled);
  const slots = (calendar.end - calendar.start) / 30;
  let labels = '';
  for (let minute = calendar.start; minute < calendar.end; minute += 30) {
    labels += `<div class="planner-time-label" style="grid-row:${(minute - calendar.start) / 30 + 2}">${plannerClock(minute)}<span>–${plannerClock(minute + 30)}</span></div>`;
  }
  const columns = calendar.byDay.slice(0, calendar.dayCount).map((blocks, day) => `<div class="planner-day-heading" role="columnheader" style="grid-column:${day + 2};grid-row:1">${e(copy.days[day])}</div><div class="planner-day-track" style="grid-column:${day + 2};grid-row:2 / span ${slots}">${blocks.map(block => plannerBlockMarkup(block, calendar.start, calendar.end, copy, true)).join('')}${blocks.map(block => plannerBlockMarkup(block, calendar.start, calendar.end, copy)).join('')}</div>`).join('');
  const pending = calendar.pending.length ? `<div class="planner-time-pending"><p>${e(copy.incomplete)}</p><ul>${calendar.pending.map(item => `<li>${e(item.code)} · ${e(plannerSessionLabel(item, item.section, copy))} · ${e(item.section ? copy.timePending : copy.notAvailable)}</li>`).join('')}</ul></div>` : '';
  return `<header class="planner-timetable-heading"><div><h2 id="timetable-title">${e(copy.timetable)}</h2><p>${e(copy.term)}</p></div>${plannerFields(copy)}<div class="planner-summary" aria-live="polite"><span class="planner-conflict${calendar.conflict ? ' has-conflict' : ''}">${calendar.conflict ? '!' : '✓'} ${e(calendar.conflict ? copy.conflict : copy.noConflict)}</span><strong>${e(credits.label)} ${e(copy.credits)}</strong><button type="button" class="plain-button" id="zoom-open">${e(words().zoomIn)}</button></div></header>
    ${calendar.duplicates.size ? `<p class="duplicate-warning">${language === 'zh' ? '同一门课选了多个同类班次' : 'Multiple sections of the same type'} · ${calendar.scheduled.filter(item => calendar.duplicates.has(plannerKey(item))).map(item => e(item.code + ' ' + item.section.label)).join(' / ')}</p>` : ''}
    <div class="planner-scroll" tabindex="0" aria-label="${e(copy.timetable)}">
      <div class="planner-board" style="--planner-days:${calendar.dayCount};--planner-slots:${slots}">
        <div class="planner-day-heading planner-time-heading" style="grid-column:1;grid-row:1">${e(copy.time)}</div>${labels}${columns}
      </div>
    </div>
    <p class="planner-drop-message" aria-hidden="true">${e(copy.drop)}</p>
    ${pending}${credits.missing ? `<p class="planner-credits-note">${credits.missing} ${e(copy.unknownCredits)}</p>` : ''}`;
}

function fitPlannerText() {
  cancelAnimationFrame(plannerFitFrame);
  plannerFitFrame = requestAnimationFrame(() => {
    for (const block of document.querySelectorAll('.planner-event')) {
      const text = block.querySelector('.planner-event-text');
      if (!text || !block.clientWidth || !block.clientHeight) continue;
      let fontSize = 12;
      text.style.fontSize = fontSize + 'px';
      while (fontSize > 2 && (text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1)) {
        fontSize -= .5;
        text.style.fontSize = fontSize + 'px';
      }
    }
  });
}

const slotActions = document.getElementById('slot-actions');
document.querySelector('.timetable-panel').addEventListener('click', event => {
  const slot = event.target.closest('[data-slot]');
  if (!slot) return;
  const rect = slot.getBoundingClientRect();
  slotActions.dataset.key = slot.dataset.slot;
  slotActions.setAttribute('aria-label', slot.getAttribute('aria-label'));
  slotActions.showPopover();
  const box = slotActions.getBoundingClientRect();
  const left = Math.max(8, Math.min(innerWidth - box.width - 8, rect.left + (rect.width - box.width)/2));
  const top = rect.bottom + box.height + 14 < innerHeight ? rect.bottom + 6 : Math.max(8,rect.top - box.height - 6);
  slotActions.style.left = left + 'px';
  slotActions.style.top = top + 'px';
});
slotActions.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const key = slotActions.dataset.key;
  const item = currentPlannerState().items.find(row => plannerKey(row) === key);
  slotActions.hidePopover();
  if (!item) return;
  if (button.id === 'slot-remove') setPlannerScheduled(key,false);
  else {
    showWorkspace('explore');
    void selectCourse(item.code);
  }
});
function dismissSlotActions() {
  if (slotActions.matches(':popover-open')) slotActions.hidePopover();
}
document.getElementById('mine').addEventListener('scroll', dismissSlotActions, true);
window.addEventListener('resize', dismissSlotActions);

function renderPlanner() {
  dismissSlotActions();
  const cart = document.querySelector('.personal-cart');
  const timetable = document.querySelector('.timetable-panel');
  if (!cart || !timetable) return;
  const copy = plannerWords();
  const scroll = cart.querySelector('.planner-cart-list')?.scrollTop || 0;
  const focus = document.activeElement?.dataset.plannerFocus;
  cart.classList.add('personal-study');
  cart.innerHTML = plannerCartMarkup(copy);
  timetable.innerHTML = plannerCalendarMarkup(copy);
  cart.querySelector('.planner-cart-list').scrollTop = scroll;
  if (focus && !zoomDialog.open) document.querySelector('[data-planner-focus="' + CSS.escape(focus) + '"]')?.focus({ preventScroll: true });
  fitPlannerText();
  if (zoomDialog.open) refreshPicture();
}

function setPlannerScheduled(key, scheduled) {
  const item = currentPlannerState().items.find(candidate => plannerKey(candidate) === key);
  if (!item) return;
  item.scheduled = scheduled;
  savePlannerAction();
}

function plannerHandleChange(event) {
  const input = event.target;
  if (input.dataset.plannerScheduled) setPlannerScheduled(input.dataset.plannerScheduled, input.checked);
  if (input.dataset.plannerField) {
    const fields = currentPlannerState().fields;
    const selectedFields = new Set(fields);
    if (input.checked) selectedFields.add(input.dataset.plannerField);
    else selectedFields.delete(input.dataset.plannerField);
    currentPlannerState().fields = plannerFieldNames.filter(field => selectedFields.has(field));
    savePlannerAction();
  }
  if (input.dataset.plannerAdd && input.value) toggleCart(input.dataset.plannerAdd, input.value);
  if (input.dataset.plannerSection) {
    const state = currentPlannerState();
    const item = state.items.find(candidate => plannerKey(candidate) === input.dataset.plannerSection);
    if (!item) return;
    const existing = state.items.find(candidate => candidate.code === item.code && candidate.id === input.value && candidate !== item);
    if (existing) {
      existing.scheduled ||= item.scheduled;
      state.items = state.items.filter(candidate => candidate !== item);
    } else item.id = input.value;
    savePlannerAction();
  }
}

document.addEventListener('change', plannerHandleChange);
document.addEventListener('click', event => {
  const fold = event.target.closest('[data-fold]');
  if (fold) {
    const code = fold.dataset.fold;
    const collapsed = !collapsedCourses.has(code);
    if (collapsed) collapsedCourses.add(code);
    else collapsedCourses.delete(code);
    fold.setAttribute('aria-expanded', String(!collapsed));
    fold.closest('article').querySelector('.cart-options').hidden = collapsed;
    return;
  }
  const button = event.target.closest('[data-planner-remove], [data-planner-colour], [data-planner-view-course]');
  if (!button) return;
  if (button.dataset.plannerRemove) {
    currentPlannerState().items = currentPlannerState().items.filter(item => plannerKey(item) !== button.dataset.plannerRemove);
    savePlannerAction();
  }
  if (button.dataset.plannerColour) {
    currentPlannerState().colours[button.dataset.plannerColour] = Number(button.dataset.colourIndex);
    savePlannerAction();
  }
  if (button.dataset.plannerViewCourse) {
    showWorkspace('explore');
    void selectCourse(button.dataset.plannerViewCourse);
  }
});

document.addEventListener('dragstart', event => {
  const card = event.target.closest('.planner-cart-session');
  if (!card) return;
  if (event.target.closest('input, select, button') && !event.target.closest('[data-planner-drag]')) { event.preventDefault(); return; }
  plannerDraggingKey = card.dataset.plannerKey;
  event.dataTransfer.setData('application/x-cuhksz-section', plannerDraggingKey);
  event.dataTransfer.setData('text/plain', plannerDraggingKey);
  event.dataTransfer.effectAllowed = 'copy';
  document.querySelector('.timetable-panel')?.classList.add('planner-drag-ready');
});
document.addEventListener('dragover', event => {
  if (!plannerDraggingKey) return;
  const mine = event.target.closest('#mine');
  if (mine) {
    const bounds = mine.getBoundingClientRect();
    if (event.clientY > bounds.bottom - 60) mine.scrollTop += 14;
    if (event.clientY < bounds.top + 60) mine.scrollTop -= 14;
  }
  const target = event.target.closest('.timetable-panel');
  if (!target) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  target.classList.add('planner-drop-active');
});
document.addEventListener('dragleave', event => {
  const target = event.target.closest('.timetable-panel');
  if (target && !target.contains(event.relatedTarget)) target.classList.remove('planner-drop-active');
});
document.addEventListener('drop', event => {
  if (!plannerDraggingKey || !event.target.closest('.timetable-panel')) return;
  event.preventDefault();
  const key = plannerDraggingKey;
  endPlannerDrag();
  setPlannerScheduled(key, true);
});
function endPlannerDrag() {
  plannerDraggingKey = '';
  document.querySelector('.timetable-panel')?.classList.remove('planner-drag-ready', 'planner-drop-active');
}
document.addEventListener('dragend', endPlannerDrag);
window.addEventListener('resize', fitPlannerText);

function drawTimetable(canvas) {
  const ctx = canvas.getContext('2d');
  const calendar = plannerCalendarData();
  const copy = plannerWords();
  const credits = plannerTotalCredits(calendar.scheduled);
  const style = getComputedStyle(document.documentElement);
  const accent = style.getPropertyValue('--purple');
  const {width, height} = canvas;
  const left = 238;
  const top = 190;
  const bottom = height - (calendar.pending.length ? 145 : 52);
  const dayWidth = (width - left - 50) / calendar.dayCount;
  const scale = (bottom - top) / (calendar.end - calendar.start);
  const yAt = minute => top + (minute - calendar.start) * scale;
  const font = (size, weight = 500) => {
    ctx.font = weight + ' ' + size + 'px Arial, "PingFang SC", sans-serif';
  };
  function box(x, y, w, h, colour, radius = 0) {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fill();
  }
  function drawLines(fields, x, y, w, h) {
    if (!fields.length) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,w,h);
    ctx.clip();
    let lines;
    let size = 26;
    for (; size >= 5; size--) {
      font(size, 600);
      lines = [];
      for (const field of fields) {
        let line = '';
        for (const token of field.match(/[A-Za-z0-9’'-]+|./gu) || []) {
          const pieces = ctx.measureText(token).width > w - 12 ? [...token] : [token];
          for (const piece of pieces) {
            if (line && ctx.measureText(line + piece).width > w - 12) {
              lines.push(line.trim());
              line = '';
            }
            if (line || piece.trim()) line += piece;
          }
        }
        if (line.trim()) lines.push(line.trim());
      }
      if (lines.length * size * 1.18 <= h - 6) break;
    }
    const step = Math.min(size * 1.18, h / Math.max(1, lines.length));
    font(Math.max(1, step / 1.18), 600);
    ctx.fillStyle = '#20243b';
    lines.forEach((line, index) => ctx.fillText(line, x + w/2, y + h/2 + (index - (lines.length-1)/2) * step, w-4));
    ctx.restore();
  }
  box(0,0,width,height,'white');
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  font(44, 750);
  ctx.fillStyle = '#20243b';
  ctx.fillText('CUHKSZ SIS   ·   ' + copy.term, 52, 62);
  ctx.textAlign = 'right';
  font(32, 650);
  ctx.fillStyle = calendar.conflict ? '#af3451' : accent;
  ctx.fillText((calendar.conflict ? copy.conflict : copy.noConflict) + '    ' + credits.label + ' ' + copy.credits, width-52, 62);
  ctx.textAlign = 'center';
  box(50,110,width-100,80,style.getPropertyValue('--pale'),24);
  ctx.fillStyle = accent;
  ctx.fillText(copy.time,144,150);
  for (let day=0; day<calendar.dayCount; day++) ctx.fillText(copy.days[day],left+(day+.5)*dayWidth,150);
  font(22);
  for (let minute=calendar.start; minute<calendar.end; minute+=30) {
    const y = yAt(minute);
    if (minute%60 === 0) box(50,y,width-100,scale*30,'#f8f9fc');
    box(50,y,width-100,2,'#e1e7f2');
    ctx.fillStyle = '#565e74';
    ctx.fillText(plannerClock(minute)+'–'+plannerClock(minute+30),144,y+15*scale);
  }
  for (let day=0; day<=calendar.dayCount; day++) box(left+day*dayWidth,top,2,bottom-top,'#e1e7f2');
  box(50,bottom,width-100,2,'#e1e7f2');
  for (const blocks of calendar.byDay) {
    for (const block of blocks) {
      box(left+block.day*dayWidth+4,yAt(block.start),dayWidth-8,(block.end-block.start)*scale,
        'rgba('+plannerColour(block.item.code).rgb+',.57)',18);
    }
    for (const block of blocks) {
      const content = plannerBlockText(block,copy);
      const lane = (dayWidth-8)/block.lanes;
      drawLines(currentPlannerState().fields.map(field => content[field]), left+block.day*dayWidth+4+block.lane*lane,
        yAt(block.start),lane,(block.end-block.start)*scale);
    }
  }
  if (calendar.pending.length) {
    drawLines([copy.timePending + ' · ' + calendar.pending.map(item => item.code + ' ' + plannerSessionLabel(item,item.section,copy)).join('   ')],50,bottom+8,width-100,118);
  }
}

const zoomDialog = document.getElementById('zoom-dialog');
const zoomStage = document.getElementById('zoom-stage');
const zoomCanvas = zoomStage.querySelector('canvas');
const zoomPointers = new Map();
let pictureZoom = 1;
let pictureX = 0;
let pictureY = 0;

function refreshPicture() {
  const fields = document.getElementById('zoom-fields');
  const focused = document.activeElement?.dataset.plannerField;
  fields.innerHTML = plannerFields(plannerWords());
  if (focused) fields.querySelector('[data-planner-field="' + focused + '"]')?.focus({preventScroll:true});
  document.getElementById('zoom-language').textContent = language === 'zh' ? 'EN' : '中文';
  drawTimetable(zoomCanvas);
  placePicture();
}

document.getElementById('zoom-language').addEventListener('click', () => {
  language = language === 'zh' ? 'en' : 'zh';
  applyLanguage();
  updateAddress();
  recordAction();
});

function placePicture() {
  const width = zoomStage.clientWidth;
  const height = zoomStage.clientHeight;
  const fit = Math.min(width / zoomCanvas.width, height / zoomCanvas.height);
  const limitX = Math.max(0,(zoomCanvas.width * fit * pictureZoom - width)/2);
  const limitY = Math.max(0,(zoomCanvas.height * fit * pictureZoom - height)/2);
  pictureX = Math.min(limitX, Math.max(-limitX,pictureX));
  pictureY = Math.min(limitY, Math.max(-limitY,pictureY));
  zoomCanvas.style.transform = `translate(-50%, -50%) translate(${pictureX}px,${pictureY}px) scale(${fit*pictureZoom})`;
  zoomDialog.querySelector('[data-zoom=reset]').textContent = Math.round(pictureZoom*100) + '%';
}

function changeZoom(factor, x=0, y=0) {
  const next = Math.min(8,Math.max(1,pictureZoom*factor));
  pictureX = x + (pictureX-x)*next/pictureZoom;
  pictureY = y + (pictureY-y)*next/pictureZoom;
  pictureZoom = next;
  placePicture();
}

function gesture() {
  const [a,b=a] = zoomPointers.values();
  const rect = zoomStage.getBoundingClientRect();
  return {x:(a.x+b.x-rect.left-rect.right)/2, y:(a.y+b.y-rect.top-rect.bottom)/2,
    distance:Math.hypot(a.x-b.x,a.y-b.y)};
}
zoomStage.addEventListener('pointerdown', event => {
  zoomStage.setPointerCapture(event.pointerId);
  zoomPointers.set(event.pointerId,event);
});
zoomStage.addEventListener('pointermove', event => {
  if (!zoomPointers.has(event.pointerId)) return;
  const before = gesture();
  zoomPointers.set(event.pointerId,event);
  const after = gesture();
  pictureX += after.x-before.x;
  pictureY += after.y-before.y;
  changeZoom(before.distance ? after.distance/before.distance : 1,after.x,after.y);
});
zoomStage.addEventListener('lostpointercapture', event => zoomPointers.delete(event.pointerId));
zoomStage.addEventListener('wheel', event => {
  event.preventDefault();
  const rect = zoomStage.getBoundingClientRect();
  changeZoom(Math.exp(-event.deltaY*.003),event.clientX-rect.left-rect.width/2,event.clientY-rect.top-rect.height/2);
}, {passive:false});
zoomStage.addEventListener('dblclick', () => changeZoom(pictureZoom > 1 ? 0 : 2));
window.addEventListener('resize', () => { if (zoomDialog.open) placePicture(); });
document.addEventListener('click', event => {
  if (!event.target.closest('#zoom-open')) return;
  zoomDialog.showModal();
  refreshPicture();
  changeZoom(0);
});
zoomDialog.addEventListener('click', event => {
  const action = event.target.dataset.zoom;
  if (action) changeZoom({in:1.35,out:1/1.35,reset:0}[action]);
});
function closePicture() {
  if (zoomDialog.classList.contains('closing')) return;
  zoomDialog.classList.add('closing');
  Promise.allSettled(zoomDialog.getAnimations().map(animation => animation.finished)).then(() => {
    zoomDialog.close();
    zoomDialog.classList.remove('closing');
    zoomPointers.clear();
  });
}
zoomDialog.addEventListener('cancel', event => { event.preventDefault(); closePicture(); });
document.getElementById('zoom-close').addEventListener('click',closePicture);
document.getElementById('save-image').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = zoomCanvas.toDataURL('image/png');
  link.download = 'CUHKSZ-2026-27-Term-2.png';
  link.click();
});

// Registry study schemes use different meanings of "stream": alternative curricula,
// optional endorsements and elective pools. A preview never changes the saved profile.
const trStudy = (zh,en) => language === 'zh' ? zh : en;
const exclusionPairs = [["ACT3011","ACT3111"],["ACT3011","ACT3112"],["ACT4214","ACT6214"],["AIE1001","CSC1001"],["AIE1001","CSC1003"],["AIE1001","CSC1005"],["AIR5064","CSC4130"],["AIR6002","DDA4210"],["AIR6011","DDA4220"],["AIR6063","CSC3160"],["BIO1001","BIO1008"],["BIO2002","GEB2105"],["BIO3001","GEB2105"],["BIO4201","BSC6026"],["BIO4202","BSC6027"],["BIO4203","BSC6015"],["BIO4204","BSC6007"],["BME3200","ECE3001"],["CBH5007","DDA4010"],["CHI1000","CHI1000I"],["CHI1000I","CLC1101"],["CHM1001","CHM1011"],["CHM2002","MSE2002"],["CHM2210","MSE2002"],["CHM3210","MSE6201"],["CHM3420","MSE6203"],["CHM4328","CHM6348"],["CHM4340","CHM6342"],["CIE6038","ECE4102"],["CIE6053","ECE3300"],["CIE6103","PHY3810"],["CIE6129","CSC4160"],["CIE6138","ECE4103"],["CLC1101","CLC1201"],["CLC1101","CLC1301"],["CLC1101","CLC1401"],["CLC1101","CLC2301"],["CLC1201","CLC1301"],["CLC1201","CLC1401"],["CLC1201","CLC2301"],["CLC1301","CLC1401"],["CLC1301","CLC2301"],["CSC1001","CSC1003"],["CSC1001","CSC1005"],["CSC1002","CSC1004"],["CSC1002","CSC1006"],["CSC1003","CSC1005"],["CSC1004","CSC1006"],["CSC3002","CSC3200"],["CSC3050","CSC3060"],["CSC3100","CSC3200"],["CSC3180","ECE4010"],["CSC4005","CSC6115"],["CSC4005","MDS5114"],["CSC4100","CSC5051"],["CSC4100","CSC6052"],["CSC4100","MDS5110"],["CSC4107","CSC6139"],["CSC4107","MDS5114"],["CSC4118","CSC6118"],["CSC4120","CSC4120H"],["CSC4124","CSC6124"],["CSC4130","CSC5056"],["CSC4140","CSC5055"],["CSC4140","CSC6116"],["CSC4150","CSC6108"],["CSC4160","CSC6109"],["CSC4160","DDA6304"],["CSC4220","CSC6138"],["CSC4240","CSC6203"],["CSC4303","CSC5036"],["CSC4303","CSC6203"],["CSC6135","DDA4310"],["DAI1000","ITE1000"],["DDA2010","DDA3020"],["DDA2010","DDA3020H"],["DDA2010","FTE4560"],["DDA2081","ERG2081"],["DDA2082","ERG2082"],["DDA2083","ERG2083"],["DDA3020","DDA3020H"],["DDA3020","FTE4560"],["DDA3020H","FTE4560"],["DDA4100","ERG4100"],["DDA4100","FTE4999"],["DDA4100","MGT4188"],["DDA4220","MBI6011"],["DDA4302","DDA6201"],["DDA4310","DDA6310"],["DDA5002","MAT3007"],["DDA5002","MAT3007H"],["DDA6020","MAT3280"],["DMS3002","STA4001"],["DMS3002","STA4001H"],["ECE1810","ECE1811"],["ECE2810","ECE2811"],["ECE4002","MCE5922"],["ECE4003","MCE6004"],["ECE4050","MCE5921"],["ECE4513","MCE5904"],["ECO2121","ECO2121H"],["ECO2121","STA2001"],["ECO2121","STA2001H"],["EIE4005","MAT4006"],["ENB3003","TRA2520"],["ENE3015","ENE6045"],["ENG1001","ENG1001K"],["ENG1001","ENG1001M"],["ENG1001","ENG1001T"],["ENG1001K","ENG1001M"],["ENG1001K","ENG1001T"],["ENG1001M","ENG1001T"],["ENG1002","ENG1002K"],["ENG1002","ENG1002M"],["ENG1002","ENG1002T"],["ENG1002K","ENG1002M"],["ENG1002K","ENG1002T"],["ENG1002M","ENG1002T"],["ENG1006","ENL1001"],["ENG1006","ENL1002"],["ENG1006","ENL1003"],["ENG1006","ENL1004"],["ENG2001","ENG2001A"],["ENG2001","ENG2001K"],["ENG2001","ENG2001M"],["ENG2001","ENG2001T"],["ENG2001","ENG2001U"],["ENG2001A","ENG2001K"],["ENG2001A","ENG2001M"],["ENG2001A","ENG2001T"],["ENG2001A","ENG2001U"],["ENG2001K","ENG2001M"],["ENG2001K","ENG2001T"],["ENG2001K","ENG2001U"],["ENG2001M","ENG2001T"],["ENG2001M","ENG2001U"],["ENG2001T","ENG2001U"],["ENG2002","ENG2002B"],["ENG2002","ENG2002H"],["ENG2002","ENG2002K"],["ENG2002","ENG2002M"],["ENG2002","ENG2002S"],["ENG2002","ENG2002T"],["ENG2002B","ENG2002H"],["ENG2002B","ENG2002K"],["ENG2002B","ENG2002M"],["ENG2002B","ENG2002S"],["ENG2002B","ENG2002T"],["ENG2002H","ENG2002K"],["ENG2002H","ENG2002M"],["ENG2002H","ENG2002S"],["ENG2002H","ENG2002T"],["ENG2002K","ENG2002M"],["ENG2002K","ENG2002S"],["ENG2002K","ENG2002T"],["ENG2002M","ENG2002S"],["ENG2002M","ENG2002T"],["ENG2002S","ENG2002T"],["ERG2050","GEB2405"],["ERG4100","FTE4999"],["ERG4100","MGT4188"],["FTE4999","MGT4188"],["GED2118","PHI1103"],["HSS1005","PSY1010"],["IBA4007","IBA8007"],["IBA4011","IBA8011"],["IBA4013","IBA8013"],["IDE2000","MGT2030"],["MAT1001","MAT1005"],["MAT1001","MAT1010"],["MAT1001","MAT1011"],["MAT1002","MAT1002B"],["MAT1002","MAT1012"],["MAT1002B","MAT1012"],["MAT1005","MAT1010"],["MAT1005","MAT1011"],["MAT1010","MAT1011"],["MAT2001","MAT2002"],["MAT2040","MAT2041"],["MAT2040","MAT2041A"],["MAT2040","MAT2042"],["MAT2041","MAT2041A"],["MAT2041","MAT2042"],["MAT2041A","MAT2042"],["MAT2050","MAT2060"],["MAT3007","MAT3007H"],["MAT3007","MDS6106"],["MAT3007","MFE5100"],["MAT3040","MAT3042"],["MAT4005","MAT4006"],["MBI6006","STA4606"],["MSE3002","MSE6105"],["MSE3007","MSE6106"],["MSE3011","MSE6002"],["MSE3022","MSE6205"],["MSE3404","MSE6110"],["MSE6111","PHY3710"],["MSE6302","PHY3110"],["MSE6307","PHY4004"],["MSE6548","PHY4960"],["PED1001","PED1101"],["PED1001","PED1102"],["PED1001","PED1103"],["PED1001","PED1103F"],["PED1001","PED1103M"],["PED1001","PED1104"],["PED1001","PED1105"],["PED1001","PED1106"],["PED1001","PED1107"],["PED1001","PED1108"],["PED1001","PED1109"],["PED1001","PED1110"],["PED1001","PED1111"],["PED1001","PED1112"],["PED1001","PED1113"],["PED1001","PED1114"],["PED1001","PED1115"],["PED1001","PED1116"],["PED1001","PED1117"],["PED1001","PED1118"],["PED1001","PED1119"],["PED1001","PED1120"],["PED1001","PED1121"],["PED1001","PED1122"],["PED1001","PED1123"],["PED1001","PED1124"],["PED1002","PED1201"],["PED1002","PED1202"],["PED1002","PED1203"],["PED1002","PED1204"],["PED1002","PED1205"],["PED1002","PED1206"],["PED1002","PED1207"],["PED1002","PED1208"],["PED1002","PED1209"],["PED1002","PED1210"],["PED1002","PED1211"],["PED1002","PED1212"],["PED1002","PED1213"],["PED1002","PED1214"],["PED1002","PED1215"],["PED1002","PED1216"],["PED1002","PED1217"],["PED1002","PED1218"],["PED1002","PED1219"],["PED1002","PED1220"],["PED1002","PED1221"],["PED1002","PED1222"],["PED1002","PED1223"],["PED1002","PED1224"],["PED1101","PED1102"],["PED1101","PED1103"],["PED1101","PED1103F"],["PED1101","PED1103M"],["PED1101","PED1104"],["PED1101","PED1105"],["PED1101","PED1106"],["PED1101","PED1107"],["PED1101","PED1108"],["PED1101","PED1109"],["PED1101","PED1110"],["PED1101","PED1111"],["PED1101","PED1112"],["PED1101","PED1113"],["PED1101","PED1114"],["PED1101","PED1115"],["PED1101","PED1116"],["PED1101","PED1117"],["PED1101","PED1118"],["PED1101","PED1119"],["PED1101","PED1120"],["PED1101","PED1121"],["PED1101","PED1122"],["PED1101","PED1123"],["PED1101","PED1124"],["PED1101","PED1201"],["PED1101","PED2004"],["PED1102","PED1103"],["PED1102","PED1103F"],["PED1102","PED1103M"],["PED1102","PED1104"],["PED1102","PED1105"],["PED1102","PED1106"],["PED1102","PED1107"],["PED1102","PED1108"],["PED1102","PED1109"],["PED1102","PED1110"],["PED1102","PED1111"],["PED1102","PED1112"],["PED1102","PED1113"],["PED1102","PED1114"],["PED1102","PED1115"],["PED1102","PED1116"],["PED1102","PED1117"],["PED1102","PED1118"],["PED1102","PED1119"],["PED1102","PED1120"],["PED1102","PED1121"],["PED1102","PED1122"],["PED1102","PED1123"],["PED1102","PED1124"],["PED1102","PED1202"],["PED1103","PED1103F"],["PED1103","PED1103M"],["PED1103","PED1104"],["PED1103","PED1105"],["PED1103","PED1106"],["PED1103","PED1107"],["PED1103","PED1108"],["PED1103","PED1109"],["PED1103","PED1110"],["PED1103","PED1111"],["PED1103","PED1112"],["PED1103","PED1113"],["PED1103","PED1114"],["PED1103","PED1115"],["PED1103","PED1116"],["PED1103","PED1117"],["PED1103","PED1118"],["PED1103","PED1119"],["PED1103","PED1120"],["PED1103","PED1121"],["PED1103","PED1122"],["PED1103","PED1123"],["PED1103","PED1124"],["PED1103","PED1203"],["PED1103","PED2006"],["PED1103F","PED1103M"],["PED1103F","PED1104"],["PED1103F","PED1105"],["PED1103F","PED1106"],["PED1103F","PED1107"],["PED1103F","PED1108"],["PED1103F","PED1109"],["PED1103F","PED1110"],["PED1103F","PED1111"],["PED1103F","PED1112"],["PED1103F","PED1113"],["PED1103F","PED1114"],["PED1103F","PED1115"],["PED1103F","PED1116"],["PED1103F","PED1117"],["PED1103F","PED1118"],["PED1103F","PED1119"],["PED1103F","PED1120"],["PED1103F","PED1121"],["PED1103F","PED1122"],["PED1103F","PED1123"],["PED1103F","PED1124"],["PED1103M","PED1104"],["PED1103M","PED1105"],["PED1103M","PED1106"],["PED1103M","PED1107"],["PED1103M","PED1108"],["PED1103M","PED1109"],["PED1103M","PED1110"],["PED1103M","PED1111"],["PED1103M","PED1112"],["PED1103M","PED1113"],["PED1103M","PED1114"],["PED1103M","PED1115"],["PED1103M","PED1116"],["PED1103M","PED1117"],["PED1103M","PED1118"],["PED1103M","PED1119"],["PED1103M","PED1120"],["PED1103M","PED1121"],["PED1103M","PED1122"],["PED1103M","PED1123"],["PED1103M","PED1124"],["PED1104","PED1105"],["PED1104","PED1106"],["PED1104","PED1107"],["PED1104","PED1108"],["PED1104","PED1109"],["PED1104","PED1110"],["PED1104","PED1111"],["PED1104","PED1112"],["PED1104","PED1113"],["PED1104","PED1114"],["PED1104","PED1115"],["PED1104","PED1116"],["PED1104","PED1117"],["PED1104","PED1118"],["PED1104","PED1119"],["PED1104","PED1120"],["PED1104","PED1121"],["PED1104","PED1122"],["PED1104","PED1123"],["PED1104","PED1124"],["PED1104","PED1204"],["PED1105","PED1106"],["PED1105","PED1107"],["PED1105","PED1108"],["PED1105","PED1109"],["PED1105","PED1110"],["PED1105","PED1111"],["PED1105","PED1112"],["PED1105","PED1113"],["PED1105","PED1114"],["PED1105","PED1115"],["PED1105","PED1116"],["PED1105","PED1117"],["PED1105","PED1118"],["PED1105","PED1119"],["PED1105","PED1120"],["PED1105","PED1121"],["PED1105","PED1122"],["PED1105","PED1123"],["PED1105","PED1124"],["PED1105","PED1205"],["PED1106","PED1107"],["PED1106","PED1108"],["PED1106","PED1109"],["PED1106","PED1110"],["PED1106","PED1111"],["PED1106","PED1112"],["PED1106","PED1113"],["PED1106","PED1114"],["PED1106","PED1115"],["PED1106","PED1116"],["PED1106","PED1117"],["PED1106","PED1118"],["PED1106","PED1119"],["PED1106","PED1120"],["PED1106","PED1121"],["PED1106","PED1122"],["PED1106","PED1123"],["PED1106","PED1124"],["PED1106","PED1206"],["PED1106","PED2002"],["PED1107","PED1108"],["PED1107","PED1109"],["PED1107","PED1110"],["PED1107","PED1111"],["PED1107","PED1112"],["PED1107","PED1113"],["PED1107","PED1114"],["PED1107","PED1115"],["PED1107","PED1116"],["PED1107","PED1117"],["PED1107","PED1118"],["PED1107","PED1119"],["PED1107","PED1120"],["PED1107","PED1121"],["PED1107","PED1122"],["PED1107","PED1123"],["PED1107","PED1124"],["PED1108","PED1109"],["PED1108","PED1110"],["PED1108","PED1111"],["PED1108","PED1112"],["PED1108","PED1113"],["PED1108","PED1114"],["PED1108","PED1115"],["PED1108","PED1116"],["PED1108","PED1117"],["PED1108","PED1118"],["PED1108","PED1119"],["PED1108","PED1120"],["PED1108","PED1121"],["PED1108","PED1122"],["PED1108","PED1123"],["PED1108","PED1124"],["PED1108","PED1208"],["PED1109","PED1110"],["PED1109","PED1111"],["PED1109","PED1112"],["PED1109","PED1113"],["PED1109","PED1114"],["PED1109","PED1115"],["PED1109","PED1116"],["PED1109","PED1117"],["PED1109","PED1118"],["PED1109","PED1119"],["PED1109","PED1120"],["PED1109","PED1121"],["PED1109","PED1122"],["PED1109","PED1123"],["PED1109","PED1124"],["PED1109","PED1209"],["PED1110","PED1111"],["PED1110","PED1112"],["PED1110","PED1113"],["PED1110","PED1114"],["PED1110","PED1115"],["PED1110","PED1116"],["PED1110","PED1117"],["PED1110","PED1118"],["PED1110","PED1119"],["PED1110","PED1120"],["PED1110","PED1121"],["PED1110","PED1122"],["PED1110","PED1123"],["PED1110","PED1124"],["PED1110","PED1210"],["PED1111","PED1112"],["PED1111","PED1113"],["PED1111","PED1114"],["PED1111","PED1115"],["PED1111","PED1116"],["PED1111","PED1117"],["PED1111","PED1118"],["PED1111","PED1119"],["PED1111","PED1120"],["PED1111","PED1121"],["PED1111","PED1122"],["PED1111","PED1123"],["PED1111","PED1124"],["PED1112","PED1113"],["PED1112","PED1114"],["PED1112","PED1115"],["PED1112","PED1116"],["PED1112","PED1117"],["PED1112","PED1118"],["PED1112","PED1119"],["PED1112","PED1120"],["PED1112","PED1121"],["PED1112","PED1122"],["PED1112","PED1123"],["PED1112","PED1124"],["PED1113","PED1114"],["PED1113","PED1115"],["PED1113","PED1116"],["PED1113","PED1117"],["PED1113","PED1118"],["PED1113","PED1119"],["PED1113","PED1120"],["PED1113","PED1121"],["PED1113","PED1122"],["PED1113","PED1123"],["PED1113","PED1124"],["PED1113","PED1213"],["PED1114","PED1115"],["PED1114","PED1116"],["PED1114","PED1117"],["PED1114","PED1118"],["PED1114","PED1119"],["PED1114","PED1120"],["PED1114","PED1121"],["PED1114","PED1122"],["PED1114","PED1123"],["PED1114","PED1124"],["PED1114","PED1214"],["PED1115","PED1116"],["PED1115","PED1117"],["PED1115","PED1118"],["PED1115","PED1119"],["PED1115","PED1120"],["PED1115","PED1121"],["PED1115","PED1122"],["PED1115","PED1123"],["PED1115","PED1124"],["PED1115","PED1215"],["PED1116","PED1117"],["PED1116","PED1118"],["PED1116","PED1119"],["PED1116","PED1120"],["PED1116","PED1121"],["PED1116","PED1122"],["PED1116","PED1123"],["PED1116","PED1124"],["PED1116","PED1216"],["PED1117","PED1118"],["PED1117","PED1119"],["PED1117","PED1120"],["PED1117","PED1121"],["PED1117","PED1122"],["PED1117","PED1123"],["PED1117","PED1124"],["PED1117","PED1217"],["PED1118","PED1119"],["PED1118","PED1120"],["PED1118","PED1121"],["PED1118","PED1122"],["PED1118","PED1123"],["PED1118","PED1124"],["PED1118","PED1218"],["PED1119","PED1120"],["PED1119","PED1121"],["PED1119","PED1122"],["PED1119","PED1123"],["PED1119","PED1124"],["PED1119","PED1219"],["PED1120","PED1121"],["PED1120","PED1122"],["PED1120","PED1123"],["PED1120","PED1124"],["PED1121","PED1122"],["PED1121","PED1123"],["PED1121","PED1124"],["PED1121","PED1221"],["PED1121","PED2003"],["PED1122","PED1123"],["PED1122","PED1124"],["PED1122","PED1222"],["PED1123","PED1124"],["PED1123","PED1223"],["PED1201","PED1202"],["PED1201","PED1203"],["PED1201","PED1204"],["PED1201","PED1205"],["PED1201","PED1206"],["PED1201","PED1207"],["PED1201","PED1208"],["PED1201","PED1209"],["PED1201","PED1210"],["PED1201","PED1211"],["PED1201","PED1212"],["PED1201","PED1213"],["PED1201","PED1214"],["PED1201","PED1215"],["PED1201","PED1216"],["PED1201","PED1217"],["PED1201","PED1218"],["PED1201","PED1219"],["PED1201","PED1220"],["PED1201","PED1221"],["PED1201","PED1222"],["PED1201","PED1223"],["PED1201","PED1224"],["PED1201","PED2004"],["PED1202","PED1203"],["PED1202","PED1204"],["PED1202","PED1205"],["PED1202","PED1206"],["PED1202","PED1207"],["PED1202","PED1208"],["PED1202","PED1209"],["PED1202","PED1210"],["PED1202","PED1211"],["PED1202","PED1212"],["PED1202","PED1213"],["PED1202","PED1214"],["PED1202","PED1215"],["PED1202","PED1216"],["PED1202","PED1217"],["PED1202","PED1218"],["PED1202","PED1219"],["PED1202","PED1220"],["PED1202","PED1221"],["PED1202","PED1222"],["PED1202","PED1223"],["PED1202","PED1224"],["PED1203","PED1204"],["PED1203","PED1205"],["PED1203","PED1206"],["PED1203","PED1207"],["PED1203","PED1208"],["PED1203","PED1209"],["PED1203","PED1210"],["PED1203","PED1211"],["PED1203","PED1212"],["PED1203","PED1213"],["PED1203","PED1214"],["PED1203","PED1215"],["PED1203","PED1216"],["PED1203","PED1217"],["PED1203","PED1218"],["PED1203","PED1219"],["PED1203","PED1220"],["PED1203","PED1221"],["PED1203","PED1222"],["PED1203","PED1223"],["PED1203","PED1224"],["PED1203","PED2006"],["PED1204","PED1205"],["PED1204","PED1206"],["PED1204","PED1207"],["PED1204","PED1208"],["PED1204","PED1209"],["PED1204","PED1210"],["PED1204","PED1211"],["PED1204","PED1212"],["PED1204","PED1213"],["PED1204","PED1214"],["PED1204","PED1215"],["PED1204","PED1216"],["PED1204","PED1217"],["PED1204","PED1218"],["PED1204","PED1219"],["PED1204","PED1220"],["PED1204","PED1221"],["PED1204","PED1222"],["PED1204","PED1223"],["PED1204","PED1224"],["PED1205","PED1206"],["PED1205","PED1207"],["PED1205","PED1208"],["PED1205","PED1209"],["PED1205","PED1210"],["PED1205","PED1211"],["PED1205","PED1212"],["PED1205","PED1213"],["PED1205","PED1214"],["PED1205","PED1215"],["PED1205","PED1216"],["PED1205","PED1217"],["PED1205","PED1218"],["PED1205","PED1219"],["PED1205","PED1220"],["PED1205","PED1221"],["PED1205","PED1222"],["PED1205","PED1223"],["PED1205","PED1224"],["PED1206","PED1207"],["PED1206","PED1208"],["PED1206","PED1209"],["PED1206","PED1210"],["PED1206","PED1211"],["PED1206","PED1212"],["PED1206","PED1213"],["PED1206","PED1214"],["PED1206","PED1215"],["PED1206","PED1216"],["PED1206","PED1217"],["PED1206","PED1218"],["PED1206","PED1219"],["PED1206","PED1220"],["PED1206","PED1221"],["PED1206","PED1222"],["PED1206","PED1223"],["PED1206","PED1224"],["PED1206","PED2002"],["PED1207","PED1208"],["PED1207","PED1209"],["PED1207","PED1210"],["PED1207","PED1211"],["PED1207","PED1212"],["PED1207","PED1213"],["PED1207","PED1214"],["PED1207","PED1215"],["PED1207","PED1216"],["PED1207","PED1217"],["PED1207","PED1218"],["PED1207","PED1219"],["PED1207","PED1220"],["PED1207","PED1221"],["PED1207","PED1222"],["PED1207","PED1223"],["PED1207","PED1224"],["PED1208","PED1209"],["PED1208","PED1210"],["PED1208","PED1211"],["PED1208","PED1212"],["PED1208","PED1213"],["PED1208","PED1214"],["PED1208","PED1215"],["PED1208","PED1216"],["PED1208","PED1217"],["PED1208","PED1218"],["PED1208","PED1219"],["PED1208","PED1220"],["PED1208","PED1221"],["PED1208","PED1222"],["PED1208","PED1223"],["PED1208","PED1224"],["PED1209","PED1210"],["PED1209","PED1211"],["PED1209","PED1212"],["PED1209","PED1213"],["PED1209","PED1214"],["PED1209","PED1215"],["PED1209","PED1216"],["PED1209","PED1217"],["PED1209","PED1218"],["PED1209","PED1219"],["PED1209","PED1220"],["PED1209","PED1221"],["PED1209","PED1222"],["PED1209","PED1223"],["PED1209","PED1224"],["PED1210","PED1211"],["PED1210","PED1212"],["PED1210","PED1213"],["PED1210","PED1214"],["PED1210","PED1215"],["PED1210","PED1216"],["PED1210","PED1217"],["PED1210","PED1218"],["PED1210","PED1219"],["PED1210","PED1220"],["PED1210","PED1221"],["PED1210","PED1222"],["PED1210","PED1223"],["PED1210","PED1224"],["PED1211","PED1212"],["PED1211","PED1213"],["PED1211","PED1214"],["PED1211","PED1215"],["PED1211","PED1216"],["PED1211","PED1217"],["PED1211","PED1218"],["PED1211","PED1219"],["PED1211","PED1220"],["PED1211","PED1221"],["PED1211","PED1222"],["PED1211","PED1223"],["PED1211","PED1224"],["PED1212","PED1213"],["PED1212","PED1214"],["PED1212","PED1215"],["PED1212","PED1216"],["PED1212","PED1217"],["PED1212","PED1218"],["PED1212","PED1219"],["PED1212","PED1220"],["PED1212","PED1221"],["PED1212","PED1222"],["PED1212","PED1223"],["PED1212","PED1224"],["PED1213","PED1214"],["PED1213","PED1215"],["PED1213","PED1216"],["PED1213","PED1217"],["PED1213","PED1218"],["PED1213","PED1219"],["PED1213","PED1220"],["PED1213","PED1221"],["PED1213","PED1222"],["PED1213","PED1223"],["PED1213","PED1224"],["PED1214","PED1215"],["PED1214","PED1216"],["PED1214","PED1217"],["PED1214","PED1218"],["PED1214","PED1219"],["PED1214","PED1220"],["PED1214","PED1221"],["PED1214","PED1222"],["PED1214","PED1223"],["PED1214","PED1224"],["PED1214","PED2005"],["PED1215","PED1216"],["PED1215","PED1217"],["PED1215","PED1218"],["PED1215","PED1219"],["PED1215","PED1220"],["PED1215","PED1221"],["PED1215","PED1222"],["PED1215","PED1223"],["PED1215","PED1224"],["PED1216","PED1217"],["PED1216","PED1218"],["PED1216","PED1219"],["PED1216","PED1220"],["PED1216","PED1221"],["PED1216","PED1222"],["PED1216","PED1223"],["PED1216","PED1224"],["PED1217","PED1218"],["PED1217","PED1219"],["PED1217","PED1220"],["PED1217","PED1221"],["PED1217","PED1222"],["PED1217","PED1223"],["PED1217","PED1224"],["PED1218","PED1219"],["PED1218","PED1220"],["PED1218","PED1221"],["PED1218","PED1222"],["PED1218","PED1223"],["PED1218","PED1224"],["PED1219","PED1220"],["PED1219","PED1221"],["PED1219","PED1222"],["PED1219","PED1223"],["PED1219","PED1224"],["PED1220","PED1221"],["PED1220","PED1222"],["PED1220","PED1223"],["PED1220","PED1224"],["PED1221","PED1222"],["PED1221","PED1223"],["PED1221","PED1224"],["PED1221","PED2003"],["PED1222","PED1223"],["PED1222","PED1224"],["PED1223","PED1224"],["PHY1001","PHY1011"],["PHY1010","PHY2001"],["PHY2002","PHY4510"],["PHY3120","PHY5110"],["PSY4210","PSY5160"],["STA2001","STA2001H"],["STA2002","STA2002H"],["STA4001","STA4001H"]];
const exclusions = new Map();
for (const [a,b] of exclusionPairs) {
  for (const [x,y] of [[a,b],[b,a]]) {
    if (!exclusions.has(x)) exclusions.set(x,new Set());
    exclusions.get(x).add(y);
  }
}
function excludedByStudy() {
  const hidden = new Set();
  if (filters.conflicts !== 'hide') return hidden;
  for (const code of completed) {
    const course = resolveReferencedCourse(code);
    for (const alias of [code,...(course ? [course.code,...courseCodeAliases(course)] : [])]) {
      for (const other of exclusions.get(alias) || []) hidden.add(other);
    }
  }
  for (const code of completed) hidden.delete(resolveReferencedCourse(code)?.code || code);
  return hidden;
}
function studyPolicy(p,r) {
  const options = new Map();
  for (const g of r?.groups || []) if (g.stream_zh) options.set(g.stream_zh,localField(g,'stream'));
  const pool = p.id==='registry-56' || (p.id==='registry-58' && r?.entry_year>=2025);
  return {options,pool,max:r?.stream_declaration_max_streams || 1,required:!!r?.stream_choice_required};
}
function planned(p,r=selectedRule(p)) {
  if (!profile?.program_ids?.includes(p.id) || !r) return [];
  const {options,max}=studyPolicy(p,r);
  return (profile.streams?.[r.entry_year+':'+p.id] || []).filter(s=>options.has(s)).slice(0,max);
}
function streamInfo(p,r) {
  if (!r) return trStudy('该年份暂无方案','No scheme for this cohort');
  const {required,max}=studyPolicy(p,r);
  if (max===2) return trStudy('可选 0–2 个方向，每个至少 15 学分','Up to two streams · 15 units each');
  if (required) return trStudy('毕业须选一个方向，可暂不决定','One stream required · decide later');
  if (p.id==='registry-364') return trStudy('大二结束前选择一个方向或不申报','Choose one stream or no stream by the end of year 2');
  if (p.id==='registry-64') return trStudy('可选方向 · 指定课程至少 15 学分','Optional concentration · 15 units');
  if (p.id==='registry-58' && r.entry_year<2025) return trStudy('可选金融统计，需满足三组条件','Optional Financial Statistics · three conditions');
  return trStudy('最多选一个方向，申报须修至少 4 门','Optional · one stream, at least four courses');
}
function streamControls(p,r,values) {
  const {options,max,required}=studyPolicy(p,r);
  if (!options.size) return '';
  const label = trStudy('专业方向','Stream');
  const empty = required || p.id==='registry-364' ? trStudy('暂未选择','Undecided') : trStudy('不申报方向','No stream');
  return `<div class="stream-editor"><small>${e(streamInfo(p,r))}</small>${Array.from({length:max},(_,i)=>
    `<select aria-label="${e(programName(p)+' · '+label+' '+(i+1))}" data-stream-for="${e(p.id)}">
      <option value="">${e(i ? trStudy('不选第二方向','No second stream') : empty)}</option>
      ${[...options].map(([id,name])=>`<option value="${e(id)}" ${values[i]===id?'selected':''}>${e(name)}</option>`).join('')}
    </select>`).join('')}</div>`;
}
function syncChoices(root) {
  for(const box of root.querySelectorAll('.stream-editor')) {
    const selects=[...box.querySelectorAll('select')];
    for(const s of selects) for(const o of s.options) o.disabled=!!o.value && selects.some(t=>t!==s && t.value===o.value);
  }
}
function profileDraft() {
  return {ids:[...programSelect.querySelectorAll('input:checked')].map(x=>x.value),
    choices:[...programSelect.querySelectorAll('select')].map(s=>s.value)};
}
function saveDraft() {
  const ids=profileDraft().ids;
  const streams={...profile?.streams};
  for(const k of Object.keys(streams)) if(!ids.includes(k.split(':')[1])) delete streams[k];
  for(const id of ids) {
    const controls=[...programSelect.querySelectorAll('select')].filter(x=>x.dataset.streamFor===id);
    if(controls.length) streams[profile.entry_year+':'+id]=[...new Set(controls.map(x=>x.value).filter(Boolean))];
  }
  saveProfile({program_ids:ids,streams});
}
function appliesToPlan(p,r,g) {
  if(!g.stream_zh) return true;
  const choices=planned(p,r);
  if(!choices.length) return p.id==='registry-364' ? g.stream_zh==='不申报方向' : !g.optional_concentration;
  return choices.includes(g.stream_zh) || p.id==='registry-56' || (p.id==='registry-58' && r.entry_year>=2025);
}
const canonicalStudyCode = code=>resolveReferencedCourse(code)?.code || code;
const pdfCredits = {"specific":{"registry-363:2025":{"BMA3002":3.0,"BMA3011":3.0,"BMA3020":3.0,"BMA3301":3.0,"BMA4001":3.0,"BMA4020":3.0,"BMA4270":3.0,"BMA4280":3.0,"BMA4311":3.0,"BMA4312":3.0,"BMA4313":2.0},"registry-363:2026":{"BMA3002":3.0,"BMA3011":3.0,"BMA3020":3.0,"BMA3301":3.0,"BMA4001":3.0,"BMA4020":3.0,"BMA4270":3.0,"BMA4280":3.0,"BMA4311":3.0,"BMA4312":3.0,"BMA4313":2.0},"registry-363:2027":{"BMA3002":3.0,"BMA3011":3.0,"BMA3020":3.0,"BMA3301":3.0,"BMA4001":3.0,"BMA4020":3.0,"BMA4270":3.0,"BMA4280":3.0,"BMA4311":3.0,"BMA4312":3.0,"BMA4313":2.0},"registry-65:2024":{"ECO3390":3.0},"registry-65:2025":{"ECO3390":3.0,"SME4001":3.0},"registry-65:2026":{"ECO3390":3.0,"SME4001":3.0},"registry-65:2027":{"ECO3390":3.0,"SME4001":3.0},"registry-66:2026":{"BMA3301":3.0},"registry-66:2027":{"BMA3301":3.0},"registry-67:2026":{"BMA3002":3.0,"BMA4001":3.0},"registry-67:2027":{"BMA3002":3.0,"BMA4001":3.0},"registry-63:2024":{"ACT4112":3.0,"ACT4113":3.0,"BMA3002":3.0},"registry-63:2025":{"ACT4112":3.0,"ACT4113":3.0,"BMA3002":3.0},"registry-63:2026":{"ACT4112":3.0,"ACT4113":3.0,"BMA3002":3.0},"registry-63:2027":{"ACT4112":3.0,"ACT4113":3.0,"BMA3002":3.0},"registry-235:2023":{"CHM4410":3.0},"registry-235:2024":{"CHM2118E":3.0,"CHM2228E":3.0,"CHM3418E":3.0,"CHM4410":3.0},"registry-235:2025":{"CHM2118E":3.0,"CHM2228E":3.0,"CHM3418E":3.0,"CHM4410":3.0},"registry-235:2026":{"CHM2118E":3.0,"CHM2228E":3.0,"CHM3418E":3.0,"CHM4410":3.0},"registry-235:2027":{"CHM2118E":3.0,"CHM2228E":3.0,"CHM3418E":3.0,"CHM4410":3.0},"registry-275:2023":{"ECE4004":3.0,"ECE4152":3.0,"ECE4180":3.0,"ECE4190":3.0},"registry-275:2024":{"ECE4152":3.0,"ECE4701":3.0},"registry-275:2025":{"ISE3015":3.0,"ECE4152":3.0,"ECE4701":3.0,"ECE4014":3.0,"ECE4105":3.0},"registry-275:2026":{"ISE3015":3.0,"ECE4152":3.0,"ECE4701":3.0,"ECE4014":3.0,"ECE4105":3.0},"registry-275:2027":{"ISE3015":3.0,"ECE4152":3.0,"ECE4701":3.0,"ECE4014":3.0,"ECE4105":3.0},"registry-289:2023":{"MSE3406":3.0,"MSE3407":3.0,"MSE3408":3.0,"MSE3510":3.0,"MSE4450":3.0,"MSE4550":3.0,"MSE4560":3.0},"registry-289:2024":{"MSE4450":3.0,"MSE3407":3.0,"MSE3408":3.0,"MSE4550":3.0,"MSE4560":3.0},"registry-289:2025":{"MSE4450":3.0,"MSE3407":3.0,"MSE3408":3.0,"MSE4550":3.0,"MSE4560":3.0},"registry-289:2026":{"MSE4450":3.0,"MSE3407":3.0,"MSE3408":3.0,"MSE4550":3.0,"MSE4560":3.0},"registry-289:2027":{"MSE4450":3.0,"MSE3407":3.0,"MSE3408":3.0,"MSE4550":3.0,"MSE4560":3.0},"registry-59:2023":{"MAT4080":3.0},"registry-59:2024":{"MAT4080":3.0,"AIE3002":3.0,"ERG2010":3.0,"MAT6630":3.0},"registry-59:2025":{"MAT4080":3.0,"AIE3002":3.0,"ERG2010":3.0,"MAT6630":3.0},"registry-59:2026":{"MAT4080":3.0,"AIE3002":3.0,"ERG2010":3.0,"MAT6630":3.0},"registry-59:2027":{"MAT4080":3.0,"AIE3002":3.0,"ERG2010":3.0,"MAT6630":3.0},"registry-60:2023":{"EIE3250":3.0},"registry-60:2024":{"ERG2010":3.0},"registry-60:2025":{"ERG2010":3.0},"registry-60:2026":{"ERG2010":3.0},"registry-60:2027":{"ERG2010":3.0},"registry-270:2023":{"PHY3960":3.0,"PHY4250":1.0,"PHY4610":3.0,"PHY4820":3.0,"PHY4830":3.0},"registry-270:2024":{"PHY3960":3.0,"PHY4250":1.0,"PHY4610":3.0,"PHY4820":3.0,"PHY4830":3.0},"registry-270:2025":{"PHY3960":3.0,"PHY4250":1.0,"PHY4610":3.0,"PHY4820":3.0,"PHY4830":3.0},"registry-270:2026":{"PHY3960":3.0,"PHY4250":1.0,"PHY4610":3.0,"PHY4820":3.0,"PHY4830":3.0},"registry-270:2027":{"PHY3960":3.0,"PHY4250":1.0,"PHY4610":3.0,"PHY4820":3.0,"PHY4830":3.0},"registry-23:2023":{"ENB4206":3.0},"registry-23:2024":{"ENB4206":3.0},"registry-23:2025":{"ENB3006":3.0,"ENB3007":3.0,"ENB4002":3.0,"ENB2401":3.0,"ENB3401":3.0,"ENB2402":3.0,"ENB4401":3.0,"TRA2350":3.0,"TRA3211":3.0},"registry-23:2026":{"ENB3006":3.0,"ENB3007":3.0,"ENB4002":3.0,"ENB2401":3.0,"ENB3401":3.0,"ENB2402":3.0,"ENB4401":3.0,"TRA2350":3.0,"TRA3211":3.0},"registry-23:2027":{"ENB3006":3.0,"ENB3007":3.0,"ENB4002":3.0,"ENB2401":3.0,"ENB3401":3.0,"ENB2402":3.0,"ENB4401":3.0,"TRA2350":3.0,"TRA3211":3.0},"registry-348:2024":{"GLB1030":3.0,"GLB4010":3.0,"GLB4020":3.0,"GLB4030":3.0,"GLB4040":3.0,"GLB3120":3.0,"GLB3140":3.0,"GLB3170":3.0,"GLB4110":3.0,"GLB4120":3.0,"GLB4130":3.0,"GLB4140":3.0,"GLB4170":3.0,"URM3130":3.0},"registry-348:2025":{"GLB4020":3.0,"GLB4030":3.0,"GLB4040":3.0,"GLB3120":3.0,"GLB3140":3.0,"GLB3170":3.0,"GLB4010":3.0,"GLB4110":3.0,"GLB4120":3.0,"GLB4130":3.0,"GLB4140":3.0,"GLB4170":3.0,"URM3130":3.0},"registry-348:2026":{"GLB4020":3.0,"GLB4030":3.0,"GLB4040":3.0,"GLB3120":3.0,"GLB3140":3.0,"GLB3170":3.0,"GLB4010":3.0,"GLB4110":3.0,"GLB4120":3.0,"GLB4130":3.0,"GLB4140":3.0,"GLB4170":3.0,"URM3130":3.0},"registry-348:2027":{"GLB4020":3.0,"GLB4030":3.0,"GLB4040":3.0,"GLB3120":3.0,"GLB3140":3.0,"GLB3170":3.0,"GLB4010":3.0,"GLB4110":3.0,"GLB4120":3.0,"GLB4130":3.0,"GLB4140":3.0,"GLB4170":3.0,"URM3130":3.0},"registry-344:2024":{"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4150":3.0,"URM4160":3.0},"registry-344:2025":{"URM3210":3.0,"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4150":3.0,"URM4160":3.0},"registry-344:2026":{"URM3210":3.0,"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4150":3.0,"URM4160":3.0},"registry-344:2027":{"URM3210":3.0,"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4150":3.0,"URM4160":3.0},"registry-58:2023":{"STA3042":3.0},"registry-58:2024":{"STA3042":3.0},"registry-58:2025":{"STA3042":3.0},"registry-58:2026":{"STA3042":3.0},"registry-58:2027":{"STA3042":3.0},"registry-274:2023":{"MUS2500":2.0,"MUS2401":2.0,"MUS4503":2.0,"MUS4504":2.0},"registry-274:2024":{"MUS4503":2.0,"MUS4504":2.0,"MUS2401":2.0},"registry-274:2025":{"MUS4503":2.0,"MUS4504":2.0,"MUS2401":2.0},"registry-237:2023":{"MUS1220":2.0,"MUS1221":2.0},"registry-237:2024":{"MUS4027":2.0,"MUS4028":2.0,"MUS4029":1.0,"MUS4030":1.0},"registry-237:2025":{"MUS4027":2.0,"MUS4028":2.0,"MUS4029":1.0,"MUS4030":1.0},"registry-237:2026":{"MUS4029":1.0,"MUS4030":1.0},"registry-237:2027":{"MUS4029":1.0,"MUS4030":1.0},"registry-364:2025":{"AIE1003":2.0,"AIE1004":2.0,"AIE2081":2.0,"AIE2082":2.0,"AIE2083":2.0,"AIE3010":3.0,"AIE3015":3.0,"AIE3100":3.0,"AIE3206":3.0,"AIE4100":3.0,"AIE3202":3.0,"AIE3002":3.0,"AIE3003":3.0,"AIE3006":3.0,"ECE4320":3.0,"BMA3011":3.0},"registry-364:2026":{"AIE1003":2.0,"AIE1004":2.0,"AIE2081":2.0,"AIE2082":2.0,"AIE2083":2.0,"AIE3010":3.0,"AIE3015":3.0,"AIE3100":3.0,"AIE3206":3.0,"AIE4100":3.0,"AIE3202":3.0,"AIE3002":3.0,"AIE3003":3.0,"AIE3006":3.0,"ECE4320":3.0,"BMA3011":3.0},"registry-364:2027":{"AIE1003":2.0,"AIE1004":2.0,"AIE2081":2.0,"AIE2082":2.0,"AIE2083":2.0,"AIE3010":3.0,"AIE3015":3.0,"AIE3100":3.0,"AIE3206":3.0,"AIE4100":3.0,"AIE3202":3.0,"AIE3002":3.0,"AIE3003":3.0,"AIE3006":3.0,"ECE4320":3.0,"BMA3011":3.0},"registry-62:2025":{"FIN4180":3.0},"registry-62:2026":{"FIN4180":3.0},"registry-62:2027":{"FIN4180":3.0},"minor-registry-71:2023":{"IDE3003":3.0,"IDE3004":3.0,"IDE3006":3.0},"minor-registry-71:2024":{"IDE3003":3.0,"IDE3004":3.0,"IDE3006":3.0},"minor-registry-71:2025":{"IDE3003":3.0,"IDE3004":3.0,"IDE3006":3.0},"minor-registry-71:2026":{"IDE3003":3.0,"IDE3004":3.0,"IDE3006":3.0},"minor-registry-71:2027":{"IDE3003":3.0,"IDE3004":3.0,"IDE3006":3.0},"minor-registry-356:2023":{"CHM4410":3.0},"minor-registry-356:2024":{"CHM4410":3.0},"minor-registry-356:2025":{"CHM4410":3.0},"minor-registry-356:2026":{"CHM4410":3.0},"minor-registry-356:2027":{"CHM4410":3.0},"minor-registry-298:2023":{"ECE4004":3.0,"ECE4180":3.0,"ECE4190":3.0},"minor-registry-298:2024":{"ECE4004":3.0,"ECE4180":3.0,"ECE4190":3.0},"minor-registry-298:2025":{"ECE4004":3.0,"ECE4180":3.0,"ECE4190":3.0},"minor-registry-298:2026":{"ECE4004":3.0,"ECE4180":3.0,"ECE4190":3.0},"minor-registry-298:2027":{"ECE4004":3.0,"ECE4180":3.0,"ECE4190":3.0},"minor-registry-242:2023":{"EIE3250":3.0},"minor-registry-242:2024":{"EIE3250":3.0},"minor-registry-242:2025":{"EIE3250":3.0},"minor-registry-242:2026":{"EIE3250":3.0},"minor-registry-242:2027":{"EIE3250":3.0},"minor-registry-246:2023":{"CHI2013":3.0,"CHI2014":3.0,"CHI3003":3.0,"CHI3004":3.0,"CHI3005":3.0,"CHI3006":3.0,"CHI3007":3.0,"CHI4005":3.0,"CHI4007":3.0,"CHI4008":3.0,"CHI4010":3.0},"minor-registry-246:2024":{"CHI2013":3.0,"CHI2014":3.0,"CHI3003":3.0,"CHI3004":3.0,"CHI3005":3.0,"CHI3006":3.0,"CHI3007":3.0,"CHI4005":3.0,"CHI4007":3.0,"CHI4008":3.0,"CHI4010":3.0},"minor-registry-246:2025":{"CHI2013":3.0,"CHI2014":3.0,"CHI3003":3.0,"CHI3004":3.0,"CHI3005":3.0,"CHI3006":3.0,"CHI3007":3.0,"CHI4005":3.0,"CHI4007":3.0,"CHI4008":3.0,"CHI4010":3.0},"minor-registry-246:2026":{"CHI2013":3.0,"CHI2014":3.0,"CHI3003":3.0,"CHI3004":3.0,"CHI3005":3.0,"CHI3006":3.0,"CHI3007":3.0,"CHI4005":3.0,"CHI4007":3.0,"CHI4008":3.0,"CHI4010":3.0},"minor-registry-246:2027":{"CHI2013":3.0,"CHI2014":3.0,"CHI3003":3.0,"CHI3004":3.0,"CHI3005":3.0,"CHI3006":3.0,"CHI3007":3.0,"CHI4005":3.0,"CHI4007":3.0,"CHI4008":3.0,"CHI4010":3.0},"minor-registry-463:2025":{"URM3210":3.0,"URM4150":3.0,"CSS3210":3.0,"GLB3140":3.0},"minor-registry-463:2026":{"URM3210":3.0,"URM4150":3.0,"CSS3210":3.0,"GLB3140":3.0},"minor-registry-463:2027":{"URM3210":3.0,"URM4150":3.0,"CSS3210":3.0,"GLB3140":3.0},"minor-registry-331:2023":{"LIT2201":3.0,"LIT2202":3.0,"LIT2203":3.0,"LIT2204":3.0,"LIT2205":3.0,"LIT2206":3.0,"LIT3004":3.0,"LIT3005":3.0,"LIT3006":3.0},"minor-registry-331:2024":{"LIT2201":3.0,"LIT2202":3.0,"LIT2203":3.0,"LIT2204":3.0,"LIT2205":3.0,"LIT2206":3.0,"LIT3004":3.0,"LIT3005":3.0,"LIT3006":3.0},"minor-registry-331:2025":{"LIT2201":3.0,"LIT2202":3.0,"LIT2203":3.0,"LIT2204":3.0,"LIT2205":3.0,"LIT2206":3.0,"LIT3004":3.0,"LIT3005":3.0,"LIT3006":3.0},"minor-registry-331:2026":{"LIT2201":3.0,"LIT2202":3.0,"LIT2203":3.0,"LIT2204":3.0,"LIT2205":3.0,"LIT2206":3.0,"LIT3004":3.0,"LIT3005":3.0,"LIT3006":3.0},"minor-registry-331:2027":{"LIT2201":3.0,"LIT2202":3.0,"LIT2203":3.0,"LIT2204":3.0,"LIT2205":3.0,"LIT2206":3.0,"LIT3004":3.0,"LIT3005":3.0,"LIT3006":3.0},"minor-registry-247:2023":{"GLB3101":3.0,"GLB3102":3.0,"GLB4020":3.0,"ENG4105":3.0,"HSS2101":3.0},"minor-registry-247:2024":{"GLB3101":3.0,"GLB3102":3.0,"GLB4020":3.0,"ENG4105":3.0,"HSS2101":3.0},"minor-registry-248:2023":{"HST3209":3.0,"GEC3110":3.0},"minor-registry-248:2024":{"HST3209":3.0,"GEC3110":3.0},"minor-registry-248:2025":{"HST3209":3.0,"GEC3110":3.0},"minor-registry-248:2026":{"HST3209":3.0,"GEC3110":3.0},"minor-registry-248:2027":{"HST3209":3.0,"GEC3110":3.0},"minor-registry-359:2025":{"GLB4020":3.0},"minor-registry-359:2026":{"GLB4020":3.0},"minor-registry-359:2027":{"GLB4020":3.0},"minor-registry-349:2023":{"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4130":3.0,"URM4150":3.0,"URM4160":3.0},"minor-registry-349:2024":{"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4130":3.0,"URM4150":3.0,"URM4160":3.0},"minor-registry-349:2025":{"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4130":3.0,"URM4150":3.0,"URM4160":3.0},"minor-registry-349:2026":{"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4130":3.0,"URM4150":3.0,"URM4160":3.0},"minor-registry-349:2027":{"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4130":3.0,"URM4150":3.0,"URM4160":3.0},"minor-registry-362:2023":{"DDA3010":3.0},"minor-registry-362:2024":{"DDA3010":3.0},"minor-registry-362:2025":{"DDA3010":3.0},"minor-registry-362:2026":{"DDA3010":3.0},"minor-registry-362:2027":{"DDA3010":3.0},"minor-registry-70:2025":{"STA3042":3.0},"minor-registry-70:2026":{"STA3042":3.0},"minor-registry-70:2027":{"STA3042":3.0}},"missing":{"BMA3002":3.0,"BMA3011":3.0,"BMA3020":3.0,"BMA3301":3.0,"BMA4001":3.0,"BMA4020":3.0,"BMA4270":3.0,"BMA4280":3.0,"BMA4311":3.0,"BMA4312":3.0,"BMA4313":2.0,"SME4001":3.0,"ACT4112":3.0,"ACT4113":3.0,"CHM4410":3.0,"CHM2118E":3.0,"CHM2228E":3.0,"CHM3418E":3.0,"ECE4004":3.0,"ECE4152":3.0,"ECE4180":3.0,"ECE4190":3.0,"ECE4701":3.0,"ISE3015":3.0,"ECE4014":3.0,"ECE4105":3.0,"MSE3406":3.0,"MSE3407":3.0,"MSE3408":3.0,"MSE3510":3.0,"MSE4450":3.0,"MSE4550":3.0,"MSE4560":3.0,"MAT4080":3.0,"AIE3002":3.0,"ERG2010":3.0,"EIE3250":3.0,"PHY3960":3.0,"PHY4250":1.0,"PHY4610":3.0,"PHY4820":3.0,"PHY4830":3.0,"ENB4206":3.0,"ENB3006":3.0,"ENB3007":3.0,"ENB4002":3.0,"ENB2401":3.0,"ENB3401":3.0,"ENB2402":3.0,"ENB4401":3.0,"TRA2350":3.0,"TRA3211":3.0,"GLB1030":3.0,"GLB4010":3.0,"GLB4020":3.0,"GLB4030":3.0,"GLB4040":3.0,"GLB3120":3.0,"GLB3140":3.0,"GLB3170":3.0,"GLB4110":3.0,"GLB4120":3.0,"GLB4130":3.0,"GLB4140":3.0,"GLB4170":3.0,"URM3130":3.0,"URM4110":3.0,"URM4120":3.0,"URM4150":3.0,"URM4160":3.0,"URM3210":3.0,"STA3042":3.0,"MUS2500":2.0,"MUS2401":2.0,"MUS4027":2.0,"MUS4028":2.0,"MUS4029":1.0,"MUS4030":1.0,"AIE1003":2.0,"AIE1004":2.0,"AIE2081":2.0,"AIE2082":2.0,"AIE2083":2.0,"AIE3010":3.0,"AIE3015":3.0,"AIE3100":3.0,"AIE3206":3.0,"AIE4100":3.0,"AIE3202":3.0,"AIE3003":3.0,"AIE3006":3.0,"ECE4320":3.0,"FIN4180":3.0,"IDE3003":3.0,"IDE3004":3.0,"IDE3006":3.0,"CHI2013":3.0,"CHI2014":3.0,"CHI3003":3.0,"CHI3004":3.0,"CHI3005":3.0,"CHI3006":3.0,"CHI3007":3.0,"CHI4005":3.0,"CHI4007":3.0,"CHI4008":3.0,"CHI4010":3.0,"CSS3210":3.0,"LIT2201":3.0,"LIT2202":3.0,"LIT2203":3.0,"LIT2204":3.0,"LIT2205":3.0,"LIT2206":3.0,"LIT3004":3.0,"LIT3005":3.0,"LIT3006":3.0,"GLB3101":3.0,"GLB3102":3.0,"ENG4105":3.0,"HSS2101":3.0,"HST3209":3.0,"GEC3110":3.0,"URM4130":3.0,"DDA3010":3.0,"MSE4570":3,"TRA2360":3,"LIT3010":3,"MUS2501":3}};
function courseUnits(code,overrides={}) {
  return Number(overrides[code] ?? resolveReferencedCourse(code)?.credits ?? pdfCredits.missing[code])||0;
}
const unitSum = codes=>[...codes].reduce((n,c)=>n+courseUnits(c),0);
function studyCodes(g) {
  const set = new Set(g.codes || []);
  if(g.selectors?.length) for(const c of courses) if(g.selectors.some(s=>matchesSelector(c.code,s)))set.add(c.code);
  return [...set];
}
function earnedGroup(g,used=new Set(),overrides={}) {
  const units=code=>courseUnits(code,overrides);
  const unitSum=codes=>[...codes].reduce((n,c)=>n+units(c),0);
  let got = new Set(studyCodes(g).filter(hasCompletedCourse).map(canonicalStudyCode).filter(c=>!used.has(c)));
  const sort = (a,b)=>units(b)-units(a)||a.localeCompare(b);
  for(const sets of [...(g.substitutions||[]).map(x=>x.option_sets),g.option_sets]) {
    if (!sets?.length) continue;
    const paths=sets.map(arr=>arr.map(canonicalStudyCode).filter(c=>got.has(c)));
    const best=paths.slice().sort((a,b)=>unitSum(b)-unitSum(a)||b.length-a.length)[0];
    for(const c of paths.flat()) if(!best.includes(c)) got.delete(c);
  }
  for(const arr of g.alternatives||[]) {
    if(!Array.isArray(arr)||!arr.every(c=>typeof c==='string')) continue;
    for(const c of [...new Set(arr.map(canonicalStudyCode))].filter(c=>got.has(c)).sort(sort).slice(1)) got.delete(c);
  }
  const keep=[];
  for(const code of [...got].sort(sort)) {
    if (keep.some(k=>exclusions.get(k)?.has(code))) continue;
    if(g.choose_count && keep.length>=g.choose_count) break;
    if(g.maximum_units && unitSum(keep)+units(code)>g.maximum_units) continue;
    if(g.maximum_unit_subsets?.some(s=>s.codes.includes(code)&&unitSum(keep.filter(c=>s.codes.includes(c)))+units(code)>s.maximum_units))continue;
    keep.push(code);
  }
  return keep;
}
function normalizedGroups(p,r) {
  const out=[];
  for(const original of r.groups) {
    const g={...original},year=r.entry_year;
    const isSchool=g.source_area==='school_package';
    if(!g.minimum_units && isSchool) g.minimum_units=p.id==='registry-363'?21:(g.choose_count||g.codes.length)*3;
    if(p.id==='registry-58'&&g.source_area==='major_required')g.minimum_units=18;
    if(p.id==='registry-58'&&year<2025&&g.optional_concentration&&!g.choose_count) g.choose_count=1;
    if(p.id==='registry-57'&&year===2023&&g.label_en.includes('Group A'))g.minCount=4;
    if(p.id==='registry-66'&&g.stream_zh==='环球商务管理'&&g.kind==='elective') {
      if(year<=2024&&g.label_en.includes('Group B'))g.minimum_units=6;
      if(year>=2025&&g.label_en.includes('Group A'))g.minCount=1;
    }
    if(p.id==='registry-66' && year>=2025 && g.stream_zh==='环球商务管理' && g.label_en.includes('Group B')) {
      const split=year===2025?4:6;
      const [en,zh]=[g.notes_en,g.notes_zh].map(t=>(t||'').split(/\(c\)|（c）/));
      out.push({...g, codes:g.codes.slice(0,split),minCount:1,notes_en:en[0],notes_zh:zh[0]});
      Object.assign(g,{codes:g.codes.slice(split),label_en:'Remaining electives',label_zh:'其余选修课',notes_en:en[1]||'',notes_zh:zh[1]||''});
    }
    if(p.id==='registry-67'&&year===2023&&g.label_en.includes('Group B'))g.minimum_units=3;
    if((p.id==='registry-235'||(p.id==='registry-289'&&year===2023))&&g.kind==='elective'&&g.label_en.includes('Group B')){
      const split=g.codes.indexOf(p.id==='registry-235'?'BIO1001':'CHM3540');
      if(split>0){
        const [b,c]=[g.notes_en,g.notes_zh].map(v=>(v||'').split(/\([cC]\)|（[cC]）/));
        out.push({...g,codes:g.codes.slice(0,split),notes_en:b[0],notes_zh:c[0]});
        Object.assign(g,{codes:g.codes.slice(split),label_en:'Elective courses · Group C',label_zh:'选修课程 · C组',minimum_units:p.id==='registry-235'?9:3,notes_en:b[1]||'',notes_zh:c[1]||''});
      }
    }
    out.push(g);
  }
  return out;
}
function electiveGoal(p,r,groups) {
  const year=r.entry_year;
  const custom={'registry-363':24,'registry-64':year>=2025?24:18,'registry-63':year>=2026?21:18,
    'registry-67':year===2023?21:18,'registry-235':17,'registry-51':36,'registry-364':21,
    'registry-56':year>=2026?30:27,'registry-58':year>=2026?30:27,'registry-52':39};
  if(p.id==='registry-66')return groups.some(g=>g.stream_zh==='环球商务管理')?15:18;
  return r.elective_requirement?.minimum_units || custom[p.id] || groups.reduce((n,g)=>n+(g.minimum_units||0),0);
}
const meter=(n,total,unit=words().credits)=>`<span class="unit-counter">${n}${total?'/'+total:''} ${e(unit)}</span>`;
const progressTitle=(label,n,total)=>`<h3 class="study-title"><span>${e(label)}</span>${meter(n,total)}</h3>`;
function studySections(p,r,groups,choices) {
  const overrides=pdfCredits.specific[p.id+':'+r.entry_year]||{};
  const unitSum=codes=>[...codes].reduce((n,c)=>n+courseUnits(c,overrides),0);
  let html='',used=new Set();
  if (p.id==='registry-237' && r.entry_year>=2025 && choices.includes('指挥')) {
    html+=`<p class="policy-warning">${trStudy('指挥方向的官方方案开头写 71 学分，分项和表尾合计均为 69。以下按分项显示，请向教务处确认总要求。','The conducting scheme states 71 units at the top but lists 69 in its components and total. Confirm the overall requirement with Registry.')}</p>`;
  }
  for(const kind of ['school','required','stream','elective','concentration']){
    const list=groups.filter(g=>(g.source_area==='school_package'?'school':g.source_area==='stream_required'?'stream':g.optional_concentration?'concentration':g.kind)===kind);
    if(!list.length)continue;
    const goal=kind==='elective'?electiveGoal(p,r,list):list.reduce((n,g)=>n+(g.minimum_units||0),0);
    const title={school:trStudy('学院必修课','School package'),required:p.category==='minor'?trStudy('辅修必修课','Minor required'):trStudy('专业必修课','Major required'),stream:trStudy('方向必修课','Stream required'),elective:p.category==='minor'?trStudy('辅修选修课','Minor electives'):trStudy('专业选修课','Major electives'),concentration:trStudy('方向申报条件','Stream requirements')}[kind];
    let total=0,low=0;
    const counts=[],parts=[];
    const shared=kind==='elective'&&studyPolicy(p,r).pool;
    const supplemental=kind==='concentration';
    const strictGroups=p.category==='minor'||kind==='school'||['registry-235','registry-51','registry-364'].includes(p.id)||(p.id==='registry-289'&&r.entry_year===2023)||(p.id==='registry-66'&&r.entry_year<=2024)||(p.id==='registry-67'&&r.entry_year===2023);
    for(const g of list){
      const got=earnedGroup(g,(supplemental||shared)?new Set():used,overrides);
      const count=got.length;
      // Six courses in the common and concentration-specific elective lists combined.
      const psyPool = p.id==='registry-51' && kind==='elective' && !g.choose_count;
      counts.push(count);
      const take=[];
      if(!supplemental)for(const code of got){
        if(psyPool && total+unitSum(take)-counts[0]*3>=18) break;
        if(used.has(code)||[...used].some(k=>exclusions.get(k)?.has(code)))continue;
        if(strictGroups&&g.minimum_units&&unitSum(take)>=g.minimum_units&&!(p.id==='registry-364'&&g.stream_zh==='不申报方向')) break;
        if(kind==='elective'&&p.id==='registry-56'&&numericCode(code)<3000&&++low>2)continue;
        used.add(code);take.push(code);
      }
      total+=unitSum(take);
      const needed=g.minCount||g.choose_count||(shared&&choices.includes(g.stream_zh)?4:0);
      const counter=(needed ? meter(count,needed,trStudy('门','courses')) : '')+
        (needed && !g.minimum_units ? '' : meter(unitSum(shared||supplemental?got:take),g.minimum_units));
      let card=schemeGroup(g,counter);
      const unknown=got.filter(code=>!courseUnits(code,overrides)&&resolveReferencedCourse(code)?.credits==null);
      if(unknown.length)card+=`<p class="policy-warning">${trStudy('学分待核，未计入','Credits unknown, excluded')} · ${e(unknown.join(', '))}</p>`;
      const requirements=[...(g.level_requirements||[]), ...(g.level_requirement?[g.level_requirement]:[])];
      for(const req of requirements) {
        const earned=unitSum(got.filter(k=>numericCode(k)>=req.minimum_level && numericCode(k)<=(req.maximum_level||Infinity)));
        card+=`<p>${req.minimum_level}${req.maximum_level?'–'+req.maximum_level:'+'} ${meter(earned,req.minimum_units)}</p>`;
      }
      if(p.id==='registry-65' && kind==='elective'){
        const min=Number(g.notes_en?.replace(/\s+/g,' ').match(/at least (\d+) units from the economics/i)?.[1]);
        if(min)card+=`<p>ECO ${meter(unitSum(got.filter(c=>c.startsWith('ECO'))),min)}</p>`;
      }
      if(g.exemptions?.length) {
        const waived=g.exemptions.filter(x=>x.codes?.some(hasCompletedCourse)).flatMap(x=>x.waived_codes||[]);
        if(waived.length)card+=`<p class="dialog-note">${trStudy('可核对豁免资格（未自动计学分）','Check exemption eligibility (no automatic credit)')} · ${e(waived.join(', '))}</p>`;
      }
      if(list.length===1 && !supplemental && !needed && !g.maximum_units && !g.stream_zh && g.minimum_units===goal)
        card=card.replace(/<h4[^>]*>.*?<\/h4>/,'');
      parts.push(shared&&choices.length&&!choices.includes(g.stream_zh)?`<details class="study-pool"><summary>${e(localField(g,'stream')||localField(g,'label'))} ${counter}</summary>${card}</details>`:card);
    }
    html+=supplemental?`<h3>${title}</h3>`:progressTitle(title,goal?Math.min(goal,total):total,goal);
    if(kind==='elective'&&p.id==='registry-51'){
      html+=`<p>${trStudy('方向六门，另从其余候选池合计选六门','Six concentration courses and six other electives')} · ${meter(counts.slice(1).reduce((a,b)=>a+b,0),6,trStudy('门','courses'))}</p>`;
    }
    if(kind==='elective'&&p.id==='registry-58'){
      const areas=list.map((g,i)=>g.label_en.startsWith('Complementary')?0:counts[i]);
      html+=`<p>${trStudy('深度 · 单一领域','Depth · one area')} ${meter(Math.max(...areas),3,trStudy('门','courses'))} ${r.entry_year<2025?trStudy('广度','Breadth')+meter(counts.filter(Boolean).length,3,trStudy('类','areas')):''}</p>`;
    }
    if(kind==='elective'&&p.id==='registry-56')html+=`<p>${trStudy('低年级课程最多计入两门，可跨方向选课。','Up to two lower-level courses. Other streams also count.')}</p>`;
    html+=parts.join('');
  }
  return html;
}
function coreMarkup(p,year) {
  const major=p.category==='major'?p:selectedPrograms().find(x=>x.category==='major');
  const school=major?.school_zh;
  const music=school==='音乐学院',languages=['registry-23','registry-52'].includes(major?.id);
  const eng=languages?['ENL1001','ENL1002','ENL1003','ENL1004']:music?['ENG1001K','ENG1002K','ENG2001K','ENG2002K']:['ENG1001','ENG1002','ENG2001','ENG2002'+(!school?'':school==='人文社科学院'?'H':school==='经管学院'?'B':'S')];
  const fixed=[...eng,'CHI1000','GFN1000','GFH1000',year>=2025?'DAI1000':'ITE1000'];
  const pools=['GEA','GEB','GEC','GED','PED1','PED2'].map((label,i)=>{
    const codes=courses.filter(c=>i<4?c.code.startsWith(label):new RegExp('^PED(100'+(i-3)+'|1'+(i-3)+'[0-9]{2}[FM]?)$').test(c.code)).map(c=>c.code);
    return {label,codes,goal:i<4?3:1,earned:unitSum(codes.filter(hasCompletedCourse))};
  });
  const basic=fixed.reduce((n,c)=>n+(hasCompletedCourse(c)?(/^(ITE|DAI)/.test(c)?1:3):0),0);
  return progressTitle(trStudy('大学核心课','U Core'),basic+pools.reduce((n,g)=>n+Math.min(g.earned,g.goal),0),36)+
    (languages||music?`<p class="dialog-note">${music?trStudy('音乐学院按音乐专业英语 K 系列计算。','Music uses the K series.'):trStudy('英语和翻译专业按 ENL1001–1004 计算。','Language majors take ENL1001–1004.')}</p>`:'')+
    (p.category==='minor'?`<p class="dialog-note">${e(major?trStudy('按主修显示：','Based on ')+programName(major):trStudy('请选主修以确定英语版本','Select a major for the English track'))}</p>`:'')+
    `<div class="scheme-grid">${fixed.map(schemeCard).join('')}</div>`+
    pools.map(g=>`<details class="study-pool"><summary>${g.label} ${meter(Math.min(g.earned,g.goal),g.goal)}</summary><div class="scheme-grid">${g.codes.slice().sort((a,b)=>Number(hasCompletedCourse(b))-Number(hasCompletedCourse(a))).map(schemeCard).join('')}</div></details>`).join('');
}

const dictionaries = {
  zh: {
    unschedule: '从「模拟课表」中移除', slotDetails: '查看课程详情',
    subjects: '学科类别', allSubjects: '全选', noSubjects: '全不选',
    removeProgram:'移除', addProgram:'添加到「我的专业」', dropProgram:'从「我的专业」移除', otherPrograms:'其他专业',
    resizeOverview: '拖动调整四栏高度，双击恢复默认', clearLocal: '清空浏览器数据', clearTip: '这将清空已修读、我的收藏、购物车和模拟课表，删除入学年份及主辅修选择，并重置搜索和筛选。你的意见反馈和课程匿名评价不会删除。',
    completedTitle: '已修读课程', favorites: '已收藏课程', noFavorites: '左上角点击「探索」，搜索课程并收藏。', star: '收藏', unstar: '取消收藏',
    importPdf: '导入成绩单 PDF', choosePdf: '上传教务处开具的正式或非正式成绩单PDF文件', confirmPdf: '确认导入', pdfCancel: '取消',
    pdfMethod: '离线确定性程序', pdfProcess: '按照课程代码关键词提取你的课程，', pdfDiscard: '原pdf阅后即焚', pdfPrivacy: '，不会传入网站或保留在你的浏览器数据中，故不会侵犯你的个人敏感信息。待你确认识别无误后方可导入。', graphLink: '查看课程关系图',
    pdfBusy: '正在本机识别…', pdfError: '未识别到可导入的课程。请选择教务系统下载的、可复制文字的未加密 PDF（最多 30 MB）。',
    pdfCheck: (n,total) => `识别出 ${total} 门课，已选 ${n} 门。请核对课号和课名。`,
    pdfExclude: '识别有误，我要删掉', pdfInclude: '重新选中', pdfSaveError:'浏览器未能保存，请检查本地存储权限。', pdfDone:n=>`已新增 ${n} 门已修读课程`, pdfExisting:'已记录',
    programmeTip: '这是在模拟你的专业规划，可选多个主修辅修，可随时更换、清空，这只会影响到本网站的课程搜索界面展示的标签。',
    removeTaken: '移出已修读', zoomOut: '缩小', zoomIn: '放大', saveImage: '下载图片',
    allStreams: '全部方向', streamFilter: '按方向筛选课程', minimum: '至少', major: '主修', minor: '辅修', clearChoice: '清空', needYear: '请选择入学年份以查看适用的修读计划。', noProgram: '尚未选择主修或辅修', pool: '必选组', chooseN: '选', schemeMissing: '课程目录暂未收录',
    nextTerm: '26-27 第二学期有课', addSection: '加入购物车', addedSection: '已加入', removeSection: '移出购物车', chooseSection: '选择班次',
    reviews: '课程评价', reviewBody: '写下你的修读体验', reviewPublic: '评价会匿名公开。请勿填写个人联系方式。',
    reviewSend: '发布评价', reviewEmpty: '暂无课程评价。', reviewPosted: '评价已发布。', visitorAnonymous: '匿名',
    feedback: '意见反馈', feedbackMessage: '问题或建议', feedbackPrivate: '反馈内容仅站主可见。', feedbackContact: '联系邮箱（选填）',
    feedbackSend: '提交反馈', feedbackSent: '反馈已收到。', feedbackInbox: '反馈收件箱', feedbackEmpty: '暂无反馈。',
    ownerSignIn: '站主登录', visitorRemove: '移除', feedbackArchive: '归档', visitorMore: '加载更多',
    visitorSpam: '请减少重复字符或链接后再提交。', visitorCookies: '请允许本站使用 Cookie 后再提交。',
    visitorUnavailable: '课程评价和意见反馈功能需要开梯子使用；其他功能都可用。', visitorLimited: '发送过于频繁或内容重复，请稍后再试。',
    visitorInvalid: '请填写有效内容，正文最多 800 字符。', visitorOffline: '课程评价和反馈可在在线站点使用。',
    settings:'设置', themeColour:'主题色', brightness:'明度', customColour:'自选颜色', explore:'探索', mine:'我的', myProfile:'我的专业', detail:'详情', cart:'购物车', emptyCart:'购物车为空。', timeAxis:'时间', timetable:'模拟课表', undo:'上一步', redo:'下一步', noCompleted:'导入PDF或点击左上角「探索」标记已修读的课程。',
    download: '下载数据库', skip: '前往课程目录', catalogue: '课程目录', searchTitle: '搜索', filters: '筛选',
    searchPlaceholder: {code:'输入课程号', title:'输入课程名', instructor:'输入教师姓名'}, searchField: '搜索方式', searchMatch: '匹配方式',
    fieldCode: '搜课程号', fieldTitle: '搜课程名', fieldInstructor: '搜教师', fragment: '片段匹配', whole: '整词匹配',
    codeMin: '课程号最小值', codeMax: '课程号最大值', invalidNumber: '请输入非负整数。', rangeError: '最小值应小于或等于最大值。',
    completionFilter: '修读情况', allCourses: '全部课程', completed: '已修读', remaining: '未修读',
    requirementFilter: '课程种类', general: '大学核心课', school: '学院必修', schoolCourse:'学院必修课', safeOnly:'仅展示和已修课程不冲突的课', otherGeneral:'CEC / GEW', allGeneral:'全部大学核心课', ge: '通识', cec: 'CEC', english: '英语', other: '其他', allRequirements: '全部要求', required: '必修', elective: '选修',
    requiredCourse: '专业必修课', electiveCourse: '专业选修课', offeringFilter: '开课历史', offered: '曾开过课', neverOffered: '从未开过课',
    numberFilter: '课程编号范围', undergraduateRange: '本科课', graduateRange: '研究生课',
    sort: '排序', codeAsc: '课号升序', codeDesc: '课号降序', nameAsc: '课程名升序', nameDesc: '课程名降序',
    recent: '最近开课优先', termCount: '开课学期数优先', creditsAsc: '学分升序', creditsDesc: '学分降序',
    selectCoursePrompt: '请选择课程查看课程详情和开课记录',
    loading: '正在读取课程档案…', unavailable: '课程档案暂时无法读取，请稍后刷新。',
    noResults: '没有符合条件的课程。', results: (n) => `${n.toLocaleString()} 门`, more: '显示更多课程',
    noOutline: 'SIS 未提供课程大纲。', outlinePending: '课程大纲尚待核对。', noHistory: 'SIS 未列出开课学期。', historyPending: '开课历史尚待核对。', awaiting: '此课程的开课记录和大纲尚未收录。',
    overview: '课程信息', history: '开课历史', description: '课程简介', prerequisites: '先修课程', corequisites: '共修课程',
    outlineSource: (code) => `SIS 大纲来源课号 ${code}`,
    assessment: '评分规则', teaching: '每周安排', week: '周次', topic: '内容',
    term: '学期', allTerms: '所有学期', order: '排序', newest: '最新优先', oldest: '最早优先',
    day: '星期', time: '上课时间', instructor: '教师', allRows: '显示全部教师',
    capacity: '班级容量', enrolled: '已选人数', section: '班次', unlinkedSections: '尚未关联课表的班次',
    enrollmentNotListed: 'Class Search 未列出班次。',
    noMeetings: '当前学期没有符合教师关键词的记录。',
    source: '所有信息不保证真实性，仅供参考。信息通过sis.cuhk.edu.cn网页界面逐项搜索整理，未使用非法黑客手段。未经授权，请勿向他人尤其是校外无关人员传播。', credits: '学分', unknown: '待收录',
    profile: '专业与届别', profileAction: '选择主辅修', program: '专业', cohort: '入学年份', chooseProgram: '请选择专业', chooseCohort: '请选择入学年份',
    saveProfile: '保存选择', localOnly: '专业、届别和已修读标记保存在此浏览器。',
    chooseProfile: '选择专业与届别', unpublished: '该专业与届别的官方培养规则尚未发布。',
    rulesUnavailable: '专业列表暂时无法读取。', published: '已发布培养规则', ruleSource: '查看Registry官方版PDF修读计划',
    cartAction: '加购物车', cartRemove: '移除购物车', takenAction: '已修读', notTaken: '未修读',
    timeCorrection: 'L01 早期 SIS 记录为周五 01:30–04:30，2026 年 12 月 21 日复查已更新为周五 13:30–16:30。',
    completionTip: '点击切换已修读和未修读。记录仅保存在当前浏览器中。',
    markCompleted: (code) => `将 ${code} 标记为已修读`, close: '关闭',
    eligibilityFilter: '你的修读限制', eligible: '已满足先修', corequisiteNeeded: '需和某些课共修', approvalNeeded: '需交表',
    eligibilityUnknown: '修读条件需确认',
    instructorDirectory: '教师记录', displayResults: '中栏显示', sortSurname: '姓首字母 A–Z', sortGiven: '名首字母 A–Z', sortCoursesTaught: '开课数量从多到少', moreTeachers: '显示更多教师', noTeachers: '没有符合条件的教师。', instructorResults: (n) => `${n.toLocaleString()} 位教师`,
    ambiguousInstructor: '教师身份待核对', ambiguousInstructorNote: '这些署名或档案之间的对应关系尚未确认。',
    instructorHistory: '教师开课记录', instructorSummary: (courses, terms, sections) => `${courses.toLocaleString()} 门课程 · ${terms.toLocaleString()} 个课程学期 · ${sections.toLocaleString()} 个班次`,
    backToCourse: '返回课程', noInstructorHistory: '暂无教师开课记录。', course: '课程',
  },
  en: {
    unschedule: 'Remove from timetable', slotDetails: 'View course details',
    subjects: 'Subjects', allSubjects: 'Select all', noSubjects: 'Clear all',
    removeProgram:'Remove', addProgram:'Add to My programmes', dropProgram:'Remove from My programmes', otherPrograms:'Other programmes',
    resizeOverview: 'Drag to resize panels, double-click to reset', clearLocal: 'Clear browser data', clearTip: 'Clear completed courses, favorites, shopping cart, timetable, entry year, majors and minors, and reset search and filters. Feedback and anonymous reviews are kept.',
    completedTitle: 'Completed', favorites: 'Favorites', noFavorites: 'Star a course in the catalogue to save it here.', star: 'Add to favorites', unstar: 'Remove from favorites',
    importPdf: 'Import PDF', choosePdf: 'Upload an official or unofficial transcript PDF issued by the Registry', confirmPdf: 'Confirm import', pdfCancel: 'Cancel',
    pdfMethod: 'An offline, rule-based reader', pdfProcess: ' identifies courses by their codes. ', pdfDiscard: 'The PDF is discarded after reading', pdfPrivacy: ' and is never uploaded or saved in browser storage. Review the courses before confirming the import.', graphLink: 'View course map',
    pdfBusy: 'Reading locally…', pdfError: 'No courses found. Choose a text-based, unlocked SIS PDF up to 30 MB.',
    pdfCheck: (n,total) => `${n} of ${total} courses selected. Check the codes and titles.`,
    pdfExclude: 'Not completed', pdfInclude: 'Select again', pdfSaveError:'Browser storage is unavailable.', pdfDone:n=>`Added ${n} completed courses`, pdfExisting:'Already saved',
    programmeTip: 'Plan multiple majors and minors here. Change or clear them at any time to update the labels in course search.',
    removeTaken: 'Remove from completed', zoomOut: 'Zoom out', zoomIn: 'Zoom in', saveImage: 'Download PNG',
    allStreams: 'All streams', streamFilter: 'Filter courses by stream', minimum: 'At least ', major: 'Major', minor: 'Minor', clearChoice: 'Clear', needYear: 'Choose your entry year to see the applicable requirements.', noProgram: 'No majors or minors selected', pool: 'Required pool', chooseN: 'Choose ', schemeMissing: 'Unavailable in the catalogue',
    nextTerm: 'Offered in 26-27 Term 2', addSection: 'Add to cart', addedSection: 'In cart', removeSection: 'Remove from cart', chooseSection: 'Select section',
    reviews: 'Course reviews', reviewBody: 'Share your experience', reviewPublic: 'Reviews are public and anonymous. Please omit personal contact details.',
    reviewSend: 'Post review', reviewEmpty: 'No reviews yet.', reviewPosted: 'Review posted.', visitorAnonymous: 'Anonymous',
    feedback: 'Feedback', feedbackMessage: 'Question or suggestion', feedbackPrivate: 'Only the site owner can read this feedback.', feedbackContact: 'Contact email (optional)',
    feedbackSend: 'Send feedback', feedbackSent: 'Feedback received.', feedbackInbox: 'Feedback inbox', feedbackEmpty: 'No feedback yet.',
    ownerSignIn: 'Owner sign-in', visitorRemove: 'Remove', feedbackArchive: 'Archive', visitorMore: 'Load more',
    visitorSpam: 'Remove repeated characters or excessive links.', visitorCookies: 'Enable cookies for this site to submit.',
    visitorUnavailable: 'Unavailable right now. Please try again later.', visitorLimited: 'Too many submissions or duplicate text. Please try again later.',
    visitorInvalid: 'Enter a valid message of up to 800 characters.', visitorOffline: 'Reviews and feedback are available on the online site.',
    settings:'Settings', themeColour:'Theme colour', brightness:'Brightness', customColour:'Custom colour', explore:'Search', mine:'Schedule', myProfile:'My programme', detail:'Details', cart:'Shopping cart', emptyCart:'Your cart is empty.', timeAxis:'Time', timetable:'Timetable', undo:'Undo', redo:'Redo', noCompleted:'No courses marked as completed yet.',
    download: 'Download SQLite', skip: 'Skip to catalogue', catalogue: 'Course catalogue', searchTitle: 'Search', filters: 'Filters',
    searchPlaceholder: {code:'Enter a course code', title:'Enter a course title', instructor:'Enter an instructor name'}, searchField: 'Search by', searchMatch: 'Match mode',
    fieldCode: 'Code', fieldTitle: 'Title', fieldInstructor: 'Instructor', fragment: 'Fragment match', whole: 'Whole word match',
    codeMin: 'Minimum course number', codeMax: 'Maximum course number', invalidNumber: 'Enter a non-negative whole number.', rangeError: 'The minimum must be at most the maximum.',
    completionFilter: 'Completion', allCourses: 'All courses', completed: 'Completed', remaining: 'Not completed',
    requirementFilter: 'Course type', general:'U Core', school:'School required', schoolCourse:'School required', safeOnly:'Hide conflicts with completed courses', otherGeneral:'CEC / GEW', allGeneral:'All U Core courses', ge: 'General education', cec: 'CEC', english: 'English', other: 'Other', allRequirements: 'All requirements', required: 'Required', elective: 'Elective',
    requiredCourse: 'Major required', electiveCourse: 'Major elective', offeringFilter: 'Offering history', offered: 'Previously offered', neverOffered: 'Never offered',
    numberFilter: 'Course number range', undergraduateRange: 'Undergrad', graduateRange: 'Graduate',
    sort: 'Sort by', codeAsc: 'Course code ascending', codeDesc: 'Course code descending', nameAsc: 'Course title A–Z', nameDesc: 'Course title Z–A',
    recent: 'Latest offering', termCount: 'Most terms offered', creditsAsc: 'Credits ascending', creditsDesc: 'Credits descending',
    selectCoursePrompt: 'Select a course to view its details and offering history.',
    loading: 'Loading the course archive…', unavailable: 'The archive is temporarily unavailable. Please refresh in a moment.',
    noResults: 'No courses match these filters.', results: (n) => `${n.toLocaleString()} ${n === 1 ? 'course' : 'courses'}`, more: 'Show more courses',
    noOutline: 'SIS has no course outline for this course.', outlinePending: 'Course outline is awaiting verification.', noHistory: 'SIS lists no terms for this course.', historyPending: 'Offering history is awaiting verification.', awaiting: 'The outline and offering history for this course are awaiting collection.',
    overview: 'Course information', history: 'Offering history', description: 'Description', prerequisites: 'Prerequisites', corequisites: 'Co-requisites',
    outlineSource: (code) => `SIS outline source ${code}`,
    assessment: 'Assessment scheme', teaching: 'Weekly schedule', week: 'Week', topic: 'Topic',
    term: 'Term', allTerms: 'All terms', order: 'Order', newest: 'Newest first', oldest: 'Oldest first',
    day: 'Day', time: 'Days & time', instructor: 'Instructor', allRows: 'Show all instructors',
    capacity: 'Capacity', enrolled: 'Enrolled', section: 'Section', unlinkedSections: 'Sections awaiting timetable linkage',
    enrollmentNotListed: 'Class Search lists no sections.',
    noMeetings: 'No meetings in the selected term match the instructor search.',
    source: 'For reference only. Accuracy is not guaranteed. Data was compiled through sis.cuhk.edu.cn without illegal hacking. Do not share without permission, especially outside the university.', credits: 'credits', unknown: 'Awaiting collection',
    profile: 'Programme & cohort', profileAction: 'Choose programmes', program: 'Programme', cohort: 'Entry year', chooseProgram: 'Choose a programme', chooseCohort: 'Choose entry year',
    saveProfile: 'Save selection', localOnly: 'Your programme, cohort, and completed courses are saved in this browser.',
    chooseProfile: 'Choose your programme & cohort', unpublished: 'Official requirements for this programme and cohort have not been published.',
    rulesUnavailable: 'The programme list is temporarily unavailable.', published: 'Published programme requirements', ruleSource: 'View official Registry study plan (PDF)',
    cartAction: 'Add to cart', cartRemove: 'Remove', takenAction: 'Taken', notTaken: 'Not taken',
    timeCorrection: 'SIS previously listed L01 on Friday 01:30–04:30. The 21 December 2026 check confirmed Friday 13:30–16:30.',
    completionTip: 'Click to switch between taken and not taken. Saved only in this browser.',
    markCompleted: (code) => `Mark ${code} as completed`, close: 'Close',
    eligibilityFilter: 'Your enrolment requirements', eligible: 'Prerequisites met', corequisiteNeeded: 'Co-requisite needed', approvalNeeded: 'Approval needed',
    eligibilityUnknown: 'Requirements need review',
    instructorDirectory: 'Instructor records', displayResults: 'Show results as', sortSurname: 'Surname A–Z', sortGiven: 'Given name A–Z', sortCoursesTaught: 'Most courses taught', moreTeachers: 'Show more instructors', noTeachers: 'No instructors match these filters.', instructorResults: (n) => `${n.toLocaleString()} instructors`,
    ambiguousInstructor: 'Name needs review', ambiguousInstructorNote: 'The available records do not establish which names or profiles refer to the same instructor.',
    instructorHistory: 'Instructor teaching history', instructorSummary: (courses, terms, sections) => `${courses.toLocaleString()} courses · ${terms.toLocaleString()} course-terms · ${sections.toLocaleString()} sections`,
    backToCourse: 'Back to course', noInstructorHistory: 'No instructor teaching history is available.', course: 'Course',
  },
};

const $ = (selector) => document.querySelector(selector);
const search = $('#search');
const sort = $('#sort');
const list = $('#course-list');
const detail = $('#detail');
const profileDialog = $('#profile-dialog');
const programSelect = $('#program-select');
const cohortSelect = $('#cohort-select');
const searchFields = $('#search-field');
let searchField = 'code';
const searchMatch = $('#search-match');
const fragmentMatch = searchMatch.querySelector('[value="fragment"]');
const matchSettings = $('#search-match-settings');
const matchTrigger = $('#search-match-trigger');
const teacherSort = $('#teacher-sort');
let searchDisplay = 'courses';
const codeMin = $('#code-min');
const codeMax = $('#code-max');
const rangePresets = [['0','4999','0–4999','undergraduateRange'],['5000','','5000+','graduateRange']].map(([low, high, label, key]) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'filter-card range-preset';
  button.setAttribute('aria-controls','course-list');
  button.innerHTML = `<span>${label}</span><span data-copy="${key}"></span>`;
  codeMin.closest('.range-card').before(button);
  button.addEventListener('click', () => {
    const clear = button.getAttribute('aria-pressed') === 'true';
    codeMin.value = clear ? '' : low;
    codeMax.value = clear ? '' : high;
    refreshFilters();
  });
  return {button, low, high};
});

const filterCards = $('#filter-cards');
const filters = { conflicts:'hide', completion: '', requirement: '', offering: 'offered', eligibility: [] };
const welcomeKey = 'cuhksz-sis-welcome-v1';
const locationState = new URL(location.href);
let workspaceMode = locationState.searchParams.get('workspace') === 'mine' ? 'mine' : 'explore';
const profileKey = 'cuhksz-sis-profile-v1';
const completedKey = 'cuhksz-sis-completed-v1';
const pageSize = 100;
let language = locationState.searchParams.get('lang') === 'en' ? 'en' : 'zh';
let selected = locationState.searchParams.get('course')?.trim().toUpperCase() ?? '';
let view = ['history', 'reviews'].includes(locationState.searchParams.get('tab')) ? locationState.searchParams.get('tab') : 'overview';
let selectedTerm = locationState.searchParams.get('term') ?? '';
let termOrder = 'newest';
let filterHistory = false;
let courses = [];
let programs = [];
let programError = false;
let activeDetails = null;
let instructors = [];
const instructorIdIndex = new Map();
const instructorAliasIndex = new Map();
const courseIdentityIndex = new Map();
let selectedInstructor = locationState.searchParams.get('instructor') ?? '';
let activeInstructor = null;
let instructorError = false;
const instructorCache = new Map();
let detailError = false;
let catalogError = false;
let visibleLimit = pageSize;
let matchPanelPinned = false;
let profile = readLocal(profileKey, null);
if (profile && !Array.isArray(profile.program_ids)) {
  profile = { entry_year: profile.entry_year || null, program_ids: profile.program_id ? [profile.program_id] : [] };
}
const favoritesKey = 'cuhksz-sis-favorites-v1';
const savedFavorites = readLocal(favoritesKey, []);
const favorites = new Set(Array.isArray(savedFavorites) ? savedFavorites : []);
const savedCompleted = readLocal(completedKey, []);
const completed = new Set(Array.isArray(savedCompleted) ? savedCompleted.filter((code) => typeof code === 'string') : []);
const courseCache = new Map();
const membershipCache = new Map();
const sortOptions = ['codeAsc', 'codeDesc', 'nameAsc', 'nameDesc', 'recent', 'termCount', 'creditsAsc', 'creditsDesc'];

const locale = () => language === 'zh' ? 'zh-CN' : 'en';
const words = () => dictionaries[language];
const localField = (record, field) => record?.[`${field}_${language}`] || record?.[`${field}_en`] || record?.[`${field}_zh`] || '';
const normalize = (value) => String(value ?? '').normalize('NFKC').toLocaleLowerCase().trim();
const queryTokens = () => normalize(search.value).split(/\s+/).filter(Boolean);

function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function writeLocal(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Browsing remains available when local storage is disabled. */ }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}
const e = escapeHtml;

const searchTextCache = new Map();
function matchText(text, tokens, field = searchField) {
  if (!searchTextCache.has(text)) searchTextCache.set(text, normalize(text));
  const searchable = searchTextCache.get(text);
  if (matchSettings.hidden || fragmentMatch.checked) return tokens.every((token) => searchable.includes(token));
  if (field === 'code') return normalize(tokens.join('')).replace(/\s/g, '') === searchable.replace(/\s/g, '');
  const englishWords = new Set(searchable.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []);
  return tokens.every((token) => /[\u3400-\u9fff]/u.test(token) ? searchable.includes(token) : englishWords.has(token));
}

function instructorNames(record) {
  if (Array.isArray(record?.instructors)) return record.instructors.filter((name) => typeof name === 'string' && name.trim());
  return String(record?.instructor ?? '').split(/,\s*\n|\n/).map((name) => name.trim()).filter(Boolean);
}

function instructorRecord(value) {
  const identity = typeof value === 'object' ? value?.id || value?.name : value;
  return instructorIdIndex.get(identity) || instructorAliasIndex.get(normalize(identity));
}

function indexInstructors() {
  instructorIdIndex.clear();
  instructorAliasIndex.clear();
  for (const person of instructors) {
    instructorIdIndex.set(person.id || person.name, person);
    for (const name of [person.name, person.name_en, person.name_zh, ...(person.aliases ?? [])]) {
      if (!name) continue;
      const key = normalize(name);
      const prior = instructorAliasIndex.get(key);
      if (prior === undefined) instructorAliasIndex.set(key, person);
      else if (prior?.id !== person.id) instructorAliasIndex.set(key, null);
    }
  }
}

function instructorEntities(record) {
  if (record?.instructor_refs?.length) {
    return record.instructor_refs.map((person) => instructorRecord(person.id) || person);
  }
  return instructorNames(record).map((name) => instructorRecord(name) || { id: name, name });
}

function instructorLabel(person) {
  return (language === 'zh' ? person?.display_name_zh : '') || localField(person, 'name') || person?.name || '';
}

function matchesInstructor(person, tokens) {
  if (!tokens.length) return true;
  const nameTokens = tokens.some(token => /[,，]/.test(token))
    ? tokens.flatMap(token => token.split(/[,，]+/)).filter(Boolean) : tokens;
  return [person.name, person.name_en, person.name_zh, ...(person.aliases ?? [])]
    .some((name) => name && matchText(name, nameTokens, 'instructor'));
}

function findInstructor(course, tokens) {
  return tokens.length > 0 && instructorEntities(course).some((person) => matchesInstructor(person, tokens));
}

function evaluateRequirement(expression) {
  if (!expression || expression.type === 'unknown') return expression?.reason === 'approval' ? 'approval' : 'unknown';
  if (expression.type === 'none') return 'satisfied';
  if (expression.type === 'course') return hasCompletedCourse(expression.code) ? 'satisfied' : 'missing';
  const values = (expression.items ?? []).map(evaluateRequirement);
  if (!values.length) return 'unknown';
  if (expression.type === 'atLeast') {
    const threshold = Number(expression.count);
    if (!Number.isInteger(threshold) || threshold < 1) return 'unknown';
    const satisfied = values.filter((value) => value === 'satisfied').length;
    const possible = values.filter((value) => value !== 'missing').length;
    if (satisfied >= threshold) return 'satisfied';
    if (possible < threshold) return 'missing';
    return values.includes('unknown') ? 'unknown' : 'approval';
  }
  if (expression.type === 'all') {
    if (values.includes('missing')) return 'missing';
    if (values.includes('unknown')) return 'unknown';
    if (values.includes('approval')) return 'approval';
    return 'satisfied';
  }
  if (expression.type === 'any') {
    if (values.includes('satisfied')) return 'satisfied';
    if (values.includes('unknown')) return 'unknown';
    if (values.includes('approval')) return 'approval';
    return 'missing';
  }
  return 'unknown';
}

function requirementResult(requirement) {
  if (!requirement || requirement.status === 'unavailable') return 'unknown';
  if (requirement.status === 'none') return 'satisfied';
  return evaluateRequirement(requirement.expression);
}

function courseEligibility(course) {
  const prerequisites = requirementResult(course.requirements?.prerequisite);
  const corequisites = requirementResult(course.requirements?.corequisite);
  if (prerequisites === 'missing' || prerequisites === 'approval') return 'approval';
  if (prerequisites === 'unknown' || corequisites === 'unknown') return 'unknown';
  if (corequisites === 'approval') return 'approval';
  return corequisites === 'missing' ? 'corequisite' : 'eligible';
}

function eligibilityLabel(status) {
  const labels = { eligible: 'eligible', corequisite: 'corequisiteNeeded', approval: 'approvalNeeded', unknown: 'eligibilityUnknown' };
  return words()[labels[status]];
}

function renderInstructorNames(instructors) {
  const people = new Map();
  for (const person of instructors) {
    people.set(person.id || person.name, person);
  }
  return [...people].map(([id, person]) => `<button type="button" class="instructor-link" data-instructor="${e(id)}">${e(instructorLabel(person))}</button>${person.issues?.some(issue => issue.type !== 'generated-pronunciation') ? `<span class="identity-note">${e(words().ambiguousInstructor)}</span>` : ''}`).join('') || '—';
}

function renderInstructorIssues(person) {
  if (!person.issues?.length) return '';
  const review = person.issues.filter(issue => issue.type !== 'generated-pronunciation');
  const transliterated = review.length !== person.issues.length;
  const labels = [...new Set(review.flatMap(issue => issue.candidates ?? [])
    .map(candidate => [candidate.name_zh, candidate.name_en].filter(Boolean).join(' · ')))];
  const note = transliterated ? `<p class="detail-note">${language === 'zh' ? '英文栏使用中文姓名的普通话拼音。' : 'The English label uses the Mandarin pronunciation of the recorded Chinese name.'}</p>` : '';
  return note + (review.length ? `<details class="identity-review"><summary>${e(words().ambiguousInstructor)}</summary><p>${e(words().ambiguousInstructorNote)}</p>${labels.length ? `<p>${labels.map(e).join('<br>')}</p>` : ''}</details>` : '');
}

function instructorSortNames(person) {
  const name = person.name_en || person.name || person.name_zh;
  const comma = name.match(/^([^,]+),\s*(.+)$/);
  if (comma) return { surname: comma[1], given: comma[2] };
  const marked = (person.aliases ?? []).map(alias => alias.match(/^([^,]+),\s*(.+)$/)).find(parts =>
    parts && normalize(parts[2] + ' ' + parts[1]) === normalize(name));
  if (marked) return { surname: marked[1], given: marked[2] };
  if (/^[\p{Script=Han}]+$/u.test(name)) return { surname: name[0], given: name.slice(1) };
  const parts = name.trim().split(/\s+/);
  const surname = parts.pop();
  return { surname, given: parts.join(' ') || surname };
}

function updateSearchDisplay(copy) {
  search.placeholder = copy.searchPlaceholder[searchField];
  for (const [index, button] of searchFields.querySelectorAll('[data-field]').entries()) {
    const active = button.dataset.field === searchField;
    button.setAttribute('aria-pressed', String(active));
    if (active) searchFields.style.setProperty('--position', index);
  }
  const teachers = searchDisplay === 'teachers';
  const title = teachers ? copy.instructorDirectory : copy.catalogue;
  const control = $('#search-display');
  control.style.setProperty('--position', teachers ? 1 : 0);
  for (const button of control.querySelectorAll('[data-display]')) {
    button.setAttribute('aria-pressed', String(button.dataset.display === searchDisplay));
  }
  $('#catalogue-title').textContent = title;
  $('#explore [data-pane="catalogue"]').textContent = title;
  list.setAttribute('aria-label', title);
  sort.hidden = teachers;
  teacherSort.hidden = !teachers;
  $('.sort-line label').htmlFor = teachers ? teacherSort.id : sort.id;
  return teachers;
}

function renderInstructorDirectory(filteredCourses, teacherIds, copy) {
  const ids = new Set(filteredCourses.flatMap(instructorEntities).map(person => person.id || person.name));
  const people = instructors.filter(person => ids.has(person.id || person.name) && (!teacherIds || teacherIds.has(person.id)))
    .map(person => ({ person, ...instructorSortNames(person) }));
  const compare = new Intl.Collator('zh-u-co-pinyin', { sensitivity: 'base', numeric: true }).compare;
  const byGiven = teacherSort.value === 'given';
  people.sort((a, b) => (teacherSort.value === 'count' ? b.person.course_count - a.person.course_count : 0)
    || compare(byGiven ? a.given : a.surname, byGiven ? b.given : b.surname)
    || compare(byGiven ? a.surname : a.given, byGiven ? b.surname : b.given)
    || compare(a.person.id, b.person.id));
  $('#result-count').textContent = copy.instructorResults(people.length);
  list.innerHTML = people.slice(0, visibleLimit).map(({person}) => `<li><button type="button" class="instructor-result" data-instructor="${e(person.id)}"><span>${e(instructorLabel(person))}</span><small>${e(copy.results(person.course_count))}</small></button></li>`).join('')
    || `<li class="course-empty">${e(copy.noTeachers)}</li>`;
  if (people.length > visibleLimit) list.insertAdjacentHTML('beforeend', `<li><button class="load-more" type="button" id="load-more">${e(copy.moreTeachers)}</button></li>`);
}

function renderRequirement(outline, field, requirement) {
  const text = localField(outline, field) || words().unknown;
  const references = new Map((requirement?.references ?? []).map((reference) => [normalizeCourseCode(reference.code), reference]));
  const pattern = /\b[A-Z]{2,8}[\s–—-]?\d{4}[A-Z]?\b/gi;
  const linked = new Set();
  let cursor = 0;
  let html = '';
  for (const match of text.matchAll(pattern)) {
    html += e(text.slice(cursor, match.index));
    const code = normalizeCourseCode(match[0]);
    const reference = references.get(code);
    const target = resolveReferencedCourse(reference?.canonical_code || reference?.target_code || code);
    if (target) linked.add(target.code);
    html += target ? `<a class="requirement-link" href="?lang=${e(language)}&amp;course=${e(target.code)}" data-course-link="${e(target.code)}">${e(match[0])}</a>` : e(match[0]);
    cursor = match.index + match[0].length;
  }
  const extra = [...references.values()].map((reference) => resolveReferencedCourse(reference.canonical_code || reference.target_code || reference.code))
    .filter((course) => course && !linked.has(course.code) && linked.add(course.code));
  const unlisted = [...references.values()].filter(ref => !ref.available && !resolveReferencedCourse(ref.canonical_code || ref.target_code || ref.code));
  const unresolvedText = unlisted.length ? `<small class="rule-review-note">${e(language === 'zh' ? '目录中待核对的课号' : 'Unmatched catalogue codes')} · ${unlisted.map(ref => e(ref.code)).join(', ')}</small>` : '';
  return html + e(text.slice(cursor)) + (extra.length ? `<span class="requirement-references">${extra.map((course) => `<a class="requirement-link" href="?lang=${e(language)}&amp;course=${e(course.code)}" data-course-link="${e(course.code)}">${e(course.code)}</a>`).join(' · ')}</span>` : '') + unresolvedText;
}

function matchesSearch(course, tokens, teacherIds) {
  if (!tokens.length) return true;
  if (searchField === 'code') return course.searchCodes.some(candidate => {
    return (matchSettings.hidden || fragmentMatch.checked) ? tokens.every((token) => candidate.includes(token))
      : candidate === tokens.join('');
  });
  if (searchField === 'instructor') return course.instructor_refs.some(ref => teacherIds.has(ref.id));
  return [course.title_en, course.title_zh, ...(course.alternate_titles ?? [])].some((title) => matchText(title, tokens, 'title'));
}

function normalizeCourseCode(value) {
  return String(value ?? '').replace(/[\s–—-]/g, '').toUpperCase();
}

function courseCodeAliases(course) {
  return (course.code_aliases ?? course.course_aliases ?? []).map((alias) => typeof alias === 'string' ? alias : alias.code)
    .filter((code) => /^[A-Z]{2,8}[\s–—-]?\d{4}[A-Z]?$/i.test(String(code)));
}

const subjectRows = $('#subject-rows');
let excludedSubjects = new Set();
let subjectCodes = [];

function syncSubjects() {
  for (const button of subjectRows.querySelectorAll('[data-subject]')) {
    button.setAttribute('aria-pressed', String(!excludedSubjects.has(button.dataset.subject)));
  }
}

function buildSubjects() {
  subjectCodes = [...new Set(courses.map(course => course.subject))].sort();
  const rows = [];
  for (let offset = 0, size = 4; offset < subjectCodes.length; offset += size, size = 7 - size) {
    const row = subjectCodes.slice(offset, offset + size).map((code, index) => {
      const first = code[0] !== subjectCodes[offset + index - 1]?.[0];
      const label = first ? `<span class="subject-initial">${e(code[0])}</span>${e(code.slice(1))}` : e(code);
      return `<button type="button" class="subject-chip" data-subject="${e(code)}" aria-label="${e(code)}" aria-controls="course-list" ><span class="subject-code" style="--letters:${code.length}">${label}</span></button>`;
    });
    rows.push(`<div class="subject-row">${row.join('')}</div>`);
  }
  subjectRows.innerHTML = rows.join('');
  syncSubjects();
}

$('.subjects').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const code = button.dataset.subject;
  if (code) {
    if (excludedSubjects.has(code)) excludedSubjects.delete(code);
    else excludedSubjects.add(code);
  } else {
    excludedSubjects = new Set(button.dataset.subjectAction === 'none' ? subjectCodes : []);
  }
  syncSubjects();
  refreshFilters();
  recordAction();
});

function indexCourses() {
  courseIdentityIndex.clear();
  const primaryCodes = new Set(courses.map((course) => normalizeCourseCode(course.code)));
  for (const course of courses) courseIdentityIndex.set(normalizeCourseCode(course.code), course);
  for (const course of courses) {
    course.subject = course.code.match(/^[A-Z]+/)?.[0] || course.code;
    const aliases = courseCodeAliases(course);
    course.searchCodes = [course.code, ...aliases].map(normalizeCourseCode);
    for (const alias of aliases) {
      const key = normalizeCourseCode(alias);
      if (primaryCodes.has(key)) continue;
      const prior = courseIdentityIndex.get(key);
      if (prior === undefined) courseIdentityIndex.set(key, course);
      else if (prior?.code !== course.code) courseIdentityIndex.set(key, null);
    }
  }
}

function resolveReferencedCourse(code) {
  return courseIdentityIndex.get(normalizeCourseCode(code));
}

function hasCompletedCourse(code) {
  const course = resolveReferencedCourse(code);
  return completed.has(course?.code || normalizeCourseCode(code))
    || (course ? courseCodeAliases(course).some((alias) => completed.has(normalizeCourseCode(alias))) : false);
}

function numericCode(code) {
  const number = String(code).match(/^[A-Za-z]+\s*(\d+)/);
  return number ? Number(number[1]) : null;
}

function selectedPrograms() {
  return programs.filter(program => profile?.program_ids.includes(program.id));
}

function selectedRule(program) {
  return program.rules.find(rule => Number(rule.entry_year) === profile?.entry_year);
}

function programName(program) {
  const title = localField(program, 'name');
  return program.category === 'minor' ? title + (language === 'zh' ? '辅修' : ' Minor') : title;
}

function matchesSelector(code, selector) {
  const number = numericCode(code);
  const prefix = code.match(/^[A-Za-z]+/)?.[0]?.toUpperCase();
  const excluded = selector.codes_excluded ?? selector.exclude_codes ?? [];
  if (number === null || !prefix || excluded.some((value) => normalize(value) === normalize(code))) return false;
  const ranges = selector.code_ranges ?? [];
  const rangeMatch = ranges.some((range) => normalize(range.prefix) === normalize(prefix)
    && number >= Number(range.from) && number <= Number(range.to));
  const prefixes = selector.prefixes ?? [];
  const levels = selector.levels ?? [];
  const prefixMatch = prefixes.length > 0 && prefixes.some((value) => normalize(value) === normalize(prefix))
    && (!levels.length || levels.some((level) => Math.floor(number / 1000) * 1000 === Number(level)))
    && (selector.min_level == null || number >= Number(selector.min_level))
    && (selector.max_level == null || number <= Number(selector.max_level));
  return rangeMatch || prefixMatch;
}

function allCourseGroups(course) {
  if (!membershipCache.size && courses.length) {
    for (const item of courses) membershipCache.set(item.code, []);
    for (const program of programs) {
      const rule = selectedRule(program);
      for (const group of rule?.groups ?? []) {
        if (profile?.program_ids.includes(program.id) && !appliesToPlan(program,rule,group)) continue;
        const codes = new Set((group.codes || []).map(code => resolveReferencedCourse(code)?.code || code));
        if (group.selectors?.length) {
          for (const item of courses) {
            if (group.selectors.some(selector => matchesSelector(item.code, selector))) codes.add(item.code);
          }
        }
        for (const code of codes) membershipCache.get(code)?.push({...group, program, kind:group.source_area==='school_package'?'school':group.kind});
      }
    }
  }
  return membershipCache.get(course.code) || [];
}

function courseGroups(course) {
  return allCourseGroups(course).filter(group => profile?.program_ids.includes(group.program.id));
}

function renderGroupTags(course) {
  const labels = new Map();
  const kind = generalCategory(course.code);
  if (kind) labels.set(kind==='cec'?'CEC':kind==='gew'?'GEW':words().general + ' · ' + words()[kind], {kind: 'general', streams: new Set()});
  for (const group of allCourseGroups(course)) {
    const kind = words()[group.kind];
    const heading = programName(group.program) + ' · ' + kind;
    if (!labels.has(heading)) labels.set(heading, {kind: group.kind, programId: group.program.id, streams: new Set()});
    const pool = group.program.id==='registry-56'||(group.program.id==='registry-58'&&profile?.entry_year>=2025);
    const picked=profile?.streams?.[profile.entry_year+':'+group.program.id]||[];
    const stream = pool && picked.length && !picked.includes(group.stream_zh) ? '' : localField(group, 'stream');
    if (stream) labels.get(heading).streams.add(stream);
  }
  const visible = [];
  const other = [];
  for (const [heading, {kind, streams, programId}] of labels) {
    const label = streams.size ? heading + ' · ' + [...streams].join(language === 'zh' ? '、' : ', ') : heading;
    if (!programId) {
      visible.push(`<span class="requirement-tag general">${e(label)}</span>`);
      continue;
    }
    const target = profile?.program_ids.includes(programId) ? visible : other;
    target.push(`<button type="button" class="requirement-tag ${e(kind)}" data-preview-program="${e(programId)}" aria-haspopup="dialog">${e(label)}</button>`);
  }
  if (other.length) {
    visible.push(`<details class="other-programs"><summary>${e(words().otherPrograms)} +${other.length}</summary><div class="course-tags">${other.join('')}</div></details>`);
  }
  return visible.join('');

}

function updateAddress() {
  const url = new URL(location.href);
  url.searchParams.set('lang', language);
  if (workspaceMode === 'mine') url.searchParams.set('workspace','mine');
  else url.searchParams.delete('workspace');
  if (selected) url.searchParams.set('course', selected);
  else url.searchParams.delete('course');
  if (selected && view !== 'overview') {
    url.searchParams.set('tab', view);
    if (view === 'history' && selectedTerm) url.searchParams.set('term', selectedTerm);
    else url.searchParams.delete('term');
  } else {
    url.searchParams.delete('tab');
    url.searchParams.delete('term');
  }
  if (selectedInstructor) url.searchParams.set('instructor', selectedInstructor);
  else url.searchParams.delete('instructor');
  history.replaceState(null, '', url);
}

const themeKey = 'cuhksz-sis-theme-v1';
const palette = [
  ['#5a4acb', '鸢尾紫', 'Iris'], ['#276bb6', '湖蓝', 'Lake'],
  ['#168274', '青瓷绿', 'Jade'], ['#ba526e', '玫瑰红', 'Rose'],
  ['#af6a1c', '琥珀金', 'Amber'], ['#516071', '石板灰', 'Slate'],
];
let themeColour = readLocal(themeKey, palette[0][0]);
if (!/^#[\da-f]{6}$/i.test(themeColour)) themeColour = palette[0][0];
let hue = 0, saturation = 0, brightness = 1;
const wheel = $('#colour-wheel');
const brightnessInput = $('#colour-value');
const customColour = $('#theme-custom');

function readColour(hex) {
  const [r,g,b] = hex.slice(1).match(/../g).map(part => parseInt(part,16) / 255);
  const max = Math.max(r,g,b), delta = max - Math.min(r,g,b);
  if (delta) {
    const sector = max === r ? (g-b)/delta : max === g ? (b-r)/delta+2 : (r-g)/delta+4;
    hue = (sector * 60 + 360) % 360;
  }
  saturation = max ? delta / max : 0;
  brightness = max;
}

function wheelColour() {
  return '#' + [5,3,1].map(offset => {
    const k = (offset + hue/60) % 6;
    const channel = brightness * (1 - saturation * Math.max(0, Math.min(k,4-k,1)));
    return Math.round(channel*255).toString(16).padStart(2,'0');
  }).join('');
}

function applyColour(hex, fromWheel = false) {
  themeColour = hex;
  if (!fromWheel) readColour(hex);
  const rgb = hex.slice(1).match(/../g).map(part => parseInt(part,16));
  const luminance = channels => channels.reduce((sum, channel, i) => {
    const c = channel / 255;
    return sum + [0.2126,0.7152,0.0722][i] * (c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  },0);
  // Keep accent text readable on the site's light surfaces, including for pastel picks.
  while (luminance(rgb) > .15) for (let i=0;i<3;i++) rgb[i] = Math.floor(rgb[i]*.97);
  const root = document.documentElement.style;
  root.setProperty('--accent',hex);
  root.setProperty('--purple', 'rgb(' + rgb.join(' ') + ')');
  wheel.style.setProperty('--x', (50+50*saturation*Math.sin(hue*Math.PI/180))+'%');
  wheel.style.setProperty('--y', (50-50*saturation*Math.cos(hue*Math.PI/180))+'%');
  wheel.style.setProperty('--shade',1-brightness);
  brightnessInput.value = Math.round(brightness*100);
  customColour.value = hex;
  $('#theme-hex').textContent = hex.toUpperCase();
  for (const button of $('#theme-presets').children) button.setAttribute('aria-pressed',String(button.dataset.colour === hex));
}

function commitColour() {
  writeLocal(themeKey,themeColour);
  recordAction();
}

function labelColours() {
  for (const [hex,zh,en] of palette) {
    const button = $('#theme-presets').querySelector(`[data-colour="${hex}"]`);
    button.title = language === 'zh' ? zh : en;
    button.setAttribute('aria-label',button.title);
  }
}

for (const [hex] of palette) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.colour = hex;
  button.style.setProperty('--swatch',hex);
  button.addEventListener('click',()=>{applyColour(hex);commitColour();});
  $('#theme-presets').append(button);
}
function pickOnWheel(event) {
  const rect = wheel.getBoundingClientRect();
  const x = (event.clientX-rect.left)/rect.width*2-1, y=(event.clientY-rect.top)/rect.height*2-1;
  saturation = Math.min(1,Math.hypot(x,y));
  hue = (Math.atan2(x,-y)*180/Math.PI+360)%360;
  applyColour(wheelColour(),true);
}
wheel.addEventListener('pointerdown',event=>{
  if (event.button !== 0 || !event.isPrimary) return;
  wheel.setPointerCapture(event.pointerId);
  pickOnWheel(event);
});
wheel.addEventListener('pointermove',event=>{if(wheel.hasPointerCapture(event.pointerId))pickOnWheel(event);});
wheel.addEventListener('lostpointercapture',commitColour);
brightnessInput.addEventListener('input',()=>{brightness=Number(brightnessInput.value)/100;applyColour(wheelColour(),true);});
brightnessInput.addEventListener('change',commitColour);
customColour.addEventListener('input',()=>applyColour(customColour.value));
customColour.addEventListener('change',commitColour);
applyColour(themeColour);

function applyLanguage() {
  labelColours();
  $('.language').dataset.current = language;
  const copy = words();
  document.documentElement.lang = locale();
  document.title = 'CUHKSZ SIS';
  document.querySelectorAll('[data-copy]').forEach((element) => { element.textContent = copy[element.dataset.copy] ?? ''; });
  document.querySelectorAll('[data-label]').forEach((element) => element.setAttribute('aria-label', copy[element.dataset.label] ?? ''));
  document.querySelectorAll('[data-lang]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.lang === language)));
  $('#profile-close').setAttribute('aria-label', copy.close);
  list.setAttribute('aria-label', copy.catalogue);
  const sortKey = sort.value || 'codeAsc';
  sort.innerHTML = sortOptions.map((key) => `<option value="${key}">${e(copy[key])}</option>`).join('');
  sort.value = sortKey;
  renderPrograms();
  renderMyCourses();
  renderProfile();
  renderList();
  renderDetail();
}

function officialLink(rule) {
  if (!rule?.source_url) return '';
  try {
    const url = new URL(rule.source_url);
    return ['https:', 'http:'].includes(url.protocol) ? `<a class="plain-button" href="${e(url.href)}" target="_blank" rel="noopener noreferrer">${e(words().ruleSource)}</a>` : '';
  } catch { return ''; }
}

const yearDialog = $('#year-dialog');
const schemeDialog = $('#scheme-dialog');
const welcomeDialogs = [yearDialog, profileDialog, $('#transcript-dialog')];
function showWelcomeStep(index) {
  const dialog = welcomeDialogs[index];
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.className = 'plain-button';
  skip.textContent = language === 'zh' ? '跳过' : 'Skip';
  const original = dialog.querySelector('[data-clear], #transcript-cancel');
  original.replaceWith(skip);
  const title = dialog.querySelector('h2');
  if (dialog.id === 'transcript-dialog' && language === 'zh') {
    const note = dialog.querySelector('.dialog-note');
    const originalTitle = title.textContent;
    const originalNote = [...note.childNodes];
    dialog.classList.add('transcript-welcome');
    title.textContent = '导入成绩单PDF以批量记录你学过的课程';
    const privacy = document.createElement('strong');
    privacy.textContent = '你的个人信息和成绩不会被提取并记录，阅后即焚';
    note.replaceChildren('离线程序会按照课程代码关键字自动提取成绩单PDF中你修读过的课程，', privacy, '，请放心我们不会获取你的个人隐私。');
    dialog.addEventListener('close', () => {
      dialog.classList.remove('transcript-welcome');
      title.textContent = originalTitle;
      note.replaceChildren(...originalNote);
    }, {once:true});
  }
  const progress = document.createElement('small');
  progress.textContent = ' · ' + (index + 1) + '/3';
  title.append(progress);
  skip.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    skip.replaceWith(original);
    progress.remove();
    if (index < 2) showWelcomeStep(index + 1);
    else writeLocal(welcomeKey, true);
  }, {once:true});
  if (index === 0) openYear();
  else if (index === 1) openProfile();
  else $('#transcript-open').click();
}

function renderPrograms() {
  const copy = words();
  $('#profile-save').disabled = !programs.length;
  if (!programs.length) {
    programSelect.textContent = programError ? copy.rulesUnavailable : copy.loading;
    return;
  }
  programSelect.innerHTML = ['major', 'minor'].map(category => {
    const entries = programs.filter(program => program.category === category);
    if (!entries.length) return '';
    return `<fieldset class="programme-options" data-category="${category}"><legend>${e(copy[category])}</legend>
      ${entries.map(program => `<div class="plan-entry"><label><input type="checkbox" value="${e(program.id)}"
        ${profile?.program_ids.includes(program.id) ? 'checked' : ''}>
        <span>${e(localField(program, 'name'))}</span></label>
        ${program.category==='major' ? (selectedRule(program) ? streamControls(program,selectedRule(program),planned(program)) : '<small class="stream-editor">'+e(profile?.entry_year?copy.unpublished:copy.needYear)+'</small>') : ''}</div>`).join('')}
    </fieldset>`;
  }).join('');
  syncChoices(programSelect);
}
programSelect.addEventListener('change',()=>syncChoices(programSelect));

function renderProfile() {
  const copy = words();
  const selected = selectedPrograms();
  $('#year-open').textContent = [copy.cohort, profile?.entry_year].filter(Boolean).join(' · ');
  $('#program-buttons').innerHTML = selected.map(program =>
    `<div class="programme-row">
      <button class="programme-link" type="button" data-scheme="${e(program.id)}" aria-haspopup="dialog">
        <span class="programme-category">${e(copy[program.category])}</span>
        <span>${e(localField(program, 'name'))}${planned(program).length?`<small class="chosen-stream">${e(planned(program).map(x=>studyPolicy(program,selectedRule(program)).options.get(x)).join(' · '))}</small>`:''}</span>
      </button>
      <button class="remove-taken" type="button" data-drop-program="${e(program.id)}">${e(copy.removeProgram)}</button>
    </div>`).join('') || `<p class="dialog-note">${e(programError ? copy.rulesUnavailable : copy.noProgram)}</p>`;
}

function saveProfile(change) {
  profile = {entry_year: null, program_ids: [], ...profile, ...change};
  if (change.program_ids) profile.streams = Object.fromEntries(Object.entries(profile.streams||{}).filter(([key])=>profile.program_ids.includes(key.split(':')[1])));
  writeLocal(profileKey, profile);
  membershipCache.clear();
  renderProfile();
  refreshFilters();
  renderDetail();
  recordAction();
}

function openYear() {
  cohortSelect.value = profile?.entry_year ?? '';
  yearDialog.showModal();
}

function openProfile() {
  renderPrograms();
  profileDialog.showModal();
  programSelect.scrollTop = 0;
}

function schemeCard(code) {
  const course = resolveReferencedCourse(code);
  const key = course?.code || code;
  const link = course ? `<button type="button" data-scheme-course="${e(key)}" title="${e(localField(course,'title'))}">${e(code)}</button>`
    : `<span class="scheme-unlisted">${e(code)}<small>${e(words().schemeMissing)}</small></span>`;
  return `<div class="scheme-card">${link}<span class="catalogue-actions">${takenButton(key, words())}</span></div>`;
}

function schemeGroup(group,counter) {
  const copy = words();
  const codes = new Set(group.codes || []);
  if (group.selectors?.length) {
    for (const course of courses) {
      if (group.selectors.some(selector => matchesSelector(course.code, selector))) codes.add(course.code);
    }
  }
  const limits = group.maximum_units?[trStudy('上限 ','Max ')+group.maximum_units+' '+copy.credits]:[];
  const label = group.kind === 'elective' && group.source_kind === 'required'
    ? (language === 'zh' ? '选定此方向后必修' : 'Required within this stream')
    : localField(group, 'label');
  const title = [...new Set([localField(group, 'stream'), label, ...limits].filter(Boolean))];
  const notes = localField(group, 'notes').replace(/[ \t]+/g, ' ').trim();
  const showNotes = !codes.size || /或|任选|任選|其中|至少|最多|每[組组]|\bor\b|choose|at least|at most|from each|either|except|must/i.test(notes);
  return `<section class="scheme-group">
    <h4 class="study-title"><span>${e(title.join(' · '))}</span>${counter}</h4>
    ${showNotes && notes ? `<p class="scheme-explanation">${e(notes)}</p>` : ''}
    <div class="scheme-grid">${[...codes].map(schemeCard).join('')}</div>
  </section>`;
}

const schemeCache = new Map();
function syncProgramAction() {
  const saved = profile?.program_ids.includes(schemeDialog.dataset.program);
  $('#scheme-membership').textContent = saved ? words().dropProgram : words().addProgram;
}

function changeProgram(id, add) {
  const ids = new Set(profile?.program_ids || []);
  if (add) ids.add(id);
  else ids.delete(id);
  saveProfile({program_ids:[...ids]});
  syncProgramAction();
}

$('#scheme-membership').addEventListener('click', () => {
  const id = schemeDialog.dataset.program;
  changeProgram(id, !profile?.program_ids.includes(id));
});
$('#explore').addEventListener('click', event => {
  const tag = event.target.closest('[data-preview-program]');
  if (!tag) return;
  const program = programs.find(item => item.id === tag.dataset.previewProgram);
  if (!program) return;
  showWorkspace('mine');
  $('#mine').scrollTop = 0;
  recordAction();
  void showScheme(program);
}, true);

let updateStudyProgress=null;
async function showScheme(program) {
  updateStudyProgress=null;
  // Keep the live button (and its listeners) outside content while replacing a scheme.
  const membership = $('#scheme-membership');
  $('#scheme-content').before(membership);
  schemeDialog.dataset.program = program.id;
  syncProgramAction();
  const requested = program.id;
  if (online && !schemeCache.has(requested) && selectedRule(program)) {
    const dialogBody = $('#scheme-content');
    $('#scheme-title').textContent = programName(program);
    dialogBody.textContent = words().loading;
    schemeDialog.dataset.program = requested;
    schemeDialog.showModal();
    try {
      schemeCache.set(requested, await readJson('/api/schemes/' + encodeURIComponent(requested)));
    } catch {
      if (schemeDialog.dataset.program === requested) dialogBody.textContent = words().rulesUnavailable;
      return;
    }
    if (!schemeDialog.open || schemeDialog.dataset.program !== requested) return;
  }
  schemeDialog.dataset.program = requested;
  program = schemeCache.get(requested) || program;
  const copy = words();
  const rule = selectedRule(program);
  $('#scheme-title').textContent = programName(program);
  const content = $('#scheme-content');
  if (!rule) {
    content.textContent = profile?.entry_year ? copy.unpublished : copy.needYear;
    if(profile?.entry_year) {
      content.insertAdjacentHTML('beforeend','<div class="scheme-sections"></div>');
      updateStudyProgress=()=>{content.querySelector('.scheme-sections').innerHTML=coreMarkup(program,profile.entry_year);};
      updateStudyProgress();
    }
  } else {
    const notes = localField(rule, 'notes').replace(/[ \t]+/g, ' ');
    const summary = localField(rule, 'summary');
    const policy=studyPolicy(program,rule);
    const preferred=planned(program,rule);
    const initial=preferred[0] || (program.id==='registry-364'?'不申报方向':'');
    const minimum = rule.minimum_units || notes.match(/(?:須至少修畢[^。\n]{0,25}共|minimum of\s+)(\d+)\s*(?:學分|学分|units)/i)?.[1];
    const total = minimum ? ' · ' + copy.minimum + minimum + ' ' + copy.credits : '';
    content.innerHTML = `<div class="scheme-meta"><strong>${e(copy.cohort)} · ${profile.entry_year}${e(total)}</strong>${officialLink(rule)}</div>
      ${summary ? `<p class="scheme-explanation">${e(summary)}</p>` : ''}
      ${policy.options.size ? `<label class="scheme-stream">${e(copy.streamFilter)}<select>
        <option value="">${e(copy.allStreams)}</option>
        ${preferred.length>1?`<option value="*" selected>${trStudy('我的方向','My streams')}</option>`:''}
        ${[...policy.options].map(([id,name])=>`<option value="${e(id)}" ${preferred.length<2&&id===initial?'selected':''}>${e(name)}</option>`).join('')}</select></label>
        <p class="dialog-note">${e(streamInfo(program,rule))} · ${trStudy('此处仅预览，保存请用「选择主辅修」','Preview only. Save via programme selection.')}</p>` : ''}
      <p class="dialog-note">${trStudy('按已修读标记估算，豁免、审批和跨专业重复学分请对照官方计划。','Estimated from marked courses. Check exemptions, approvals and overlaps against the official plan.')}</p>
      <div class="scheme-sections"></div>`;
    const graphBar = content.querySelector('.scheme-meta');
    if (rule.graphId) {
      const link = document.createElement('button');
      link.className = 'plain-button';
      link.type = 'button';
      link.id = 'open-scheme-map';
      link.textContent = copy.graphLink;
      link.addEventListener('click', () => openSchemeMap(program, rule));
      graphBar.append(link);
    }
    graphBar.append(membership);
    const select = content.querySelector('select');
    const groups=normalizedGroups(program,rule);
    const renderSections = () => {
      const chosen=select?.value==='*'?preferred:select?.value?[select.value]:[];
      const section=content.querySelector('.scheme-sections');
      const open=[...section.querySelectorAll('details')].map(d=>d.open);
      const paths=policy.required||program.id==='registry-364';
      const renderPath=values=>studySections(program,rule,groups.filter(g=>!g.stream_zh||policy.pool||values.includes(g.stream_zh)||(!values.length&&!paths)),values);
      section.innerHTML=(paths&&!chosen.length&&policy.options.size
        ? [...policy.options].map(([id,title])=>`<details class="study-path"><summary>${e(title)}</summary>${renderPath([id])}</details>`).join('')
        : renderPath(chosen))+coreMarkup(program,rule.entry_year);
      if(!open.length && paths && !chosen.length) section.querySelector('.study-path')?.setAttribute('open','');
      else section.querySelectorAll('details').forEach((d,i)=>{if(open[i]) d.open=true;});
    };
    updateStudyProgress=renderSections;
    select?.addEventListener('change', renderSections);
    renderSections();
  }
  if (!schemeDialog.open) schemeDialog.showModal();
  schemeDialog.scrollTop = 0;
  resetDialogHistory(schemeDialog);
}

$('#profile-open').addEventListener('click', openProfile);
$('#year-open').addEventListener('click', () => openYear());
for (const dialog of [yearDialog, profileDialog, schemeDialog]) {
  dialog.querySelector('[data-dismiss]').addEventListener('click', () => dialog.close());
}
yearDialog.querySelector('[data-clear]').addEventListener('click', () => { cohortSelect.value = ''; });
profileDialog.querySelector('.programme-jump').addEventListener('click', event => {
  const category = event.target.closest('[data-jump]')?.dataset.jump;
  if (category) programSelect.querySelector(`[data-category="${category}"]`)?.scrollIntoView({block: 'start'});
});
profileDialog.querySelector('[data-clear]').addEventListener('click', () => {
  for (const input of programSelect.querySelectorAll('input')) input.checked = false;
  for (const select of programSelect.querySelectorAll('select')) select.value='';
  syncChoices(programSelect);
});
$('#year-form').addEventListener('submit', event => {
  event.preventDefault();
  saveProfile({entry_year: Number(cohortSelect.value) || null});
  yearDialog.close();
});
$('#profile-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!programs.length) return;
  saveDraft();
  profileDialog.close();
});
$('#program-buttons').addEventListener('click', event => {
  const remove = event.target.closest('[data-drop-program]');
  if (remove) {
    changeProgram(remove.dataset.dropProgram, false);
    return;
  }
  const button = event.target.closest('[data-scheme]');
  if (button) showScheme(programs.find(program => program.id === button.dataset.scheme));
});
schemeDialog.addEventListener('click', event => {
  const toggle = event.target.closest('[data-completed]');
  if (toggle) {
    hideCompletionTip();
    const code = toggle.dataset.completed;
    setCompleted(code, !completed.has(code));
    syncSchemeCompletion();
    recordAction();
    return;
  }
  const button = event.target.closest('[data-scheme-course]');
  if (!button) return;
  schemeDialog.close();
  showWorkspace('explore');
  void selectCourse(button.dataset.schemeCourse);
});
function syncSchemeCompletion() {
  const top=schemeDialog.scrollTop;
  const focused=document.activeElement?.dataset.completed;
  updateStudyProgress?.();
  if(focused) [...schemeDialog.querySelectorAll('[data-completed]')].find(b=>b.dataset.completed===focused&&b.getClientRects().length)?.focus({preventScroll:true});
  schemeDialog.scrollTop=top;
  for (const button of schemeDialog.querySelectorAll('[data-completed]')) {
    const taken = completed.has(button.dataset.completed);
    button.setAttribute('aria-pressed',String(taken));
    button.textContent = taken ? words().takenAction : words().notTaken;
  }
}

const planningTerm = '2026-27 Term 2';
const generalKind = $('#general-kind');
function generalCategory(code) {
  if (/^GEW/.test(code)) return 'gew';
  if (/^(GFN|GFH|GE[ABCD])\d/.test(code)) return 'ge';
  if (/^CEC\d/.test(code)) return 'cec';
  if (/^(ENG(100[12]|2001)[AKMTU]?|ENG2002[BSHKMT]?|ENL100[1-4])$/.test(code)) return 'english';
  if (/^(ITE1000|DAI1000|CHI1000I?|PED(?:100[12]|1[12]\d{2}[FM]?))$/.test(code)) return 'other';
  return '';
}

function matchesCategory(course) {
  if (!filters.requirement) return true;
  if (filters.requirement==='otherGeneral') return ['cec','gew'].includes(generalCategory(course.code));
  if (filters.requirement !== 'general') return courseGroups(course).some(group => group.kind === filters.requirement);
  const kind = generalCategory(course.code);
  return kind && !['cec','gew'].includes(kind) && (!generalKind.value || generalKind.value === kind);
}
generalKind.addEventListener('change', refreshFilters);

function matchesOffering(course) {
  if (filters.offering === 'next') return Boolean(course.plannerSections?.length);
  if (filters.offering === 'offered') return course.term_count > 0;
  if (filters.offering === 'never') return course.history_checked && course.term_count === 0;
  return true;
}

let teachingCodes = new Set();
function renderList() {
  const query = search.value.trim();
  matchSettings.hidden = query ? !/[a-z]/i.test(query) : language === 'zh';
  if (matchSettings.hidden) {
    matchPanelPinned = false;
    showMatchPanel(false);
  }
  generalKind.hidden = filters.requirement !== 'general';
  const showTeachers = updateSearchDisplay(words());
  if (!courses.length) {
    list.innerHTML = catalogError ? `<li class="course-empty" role="status">${e(words().unavailable)}</li>` : '';
    return;
  }
  const copy = words();
  const tokens = searchField === 'code' ? queryTokens().map(normalizeCourseCode) : queryTokens();
  const minimum = codeMin.valueAsNumber;
  const maximum = codeMax.valueAsNumber;
  const invalidBounds = !codeMin.validity.valid || !codeMax.validity.valid;
  const reversed = minimum > maximum;
  const invalidRange = invalidBounds || reversed;
  for (const {button, low, high} of rangePresets) {
    button.setAttribute('aria-pressed', String(!invalidRange && codeMin.value === low && codeMax.value === high));
  }
  $('#range-error').hidden = !invalidRange;
  $('#range-error').textContent = invalidBounds ? copy.invalidNumber : copy.rangeError;
  codeMin.setAttribute('aria-invalid', String(!codeMin.validity.valid || reversed));
  codeMax.setAttribute('aria-invalid', String(!codeMax.validity.valid || reversed));
  const teacherIds = searchField === 'instructor' && tokens.length
    ? new Set(instructors.filter(person => matchesInstructor(person,tokens)).map(person => person.id)) : null;
  const blocked = excludedByStudy();
  const ordered = invalidRange ? [] : courses.filter((course) => {
    const number = numericCode(course.code);
    return !blocked.has(course.code) && !excludedSubjects.has(course.subject) && matchesSearch(course, tokens, teacherIds)
      && (Number.isNaN(minimum) || (number !== null && number >= minimum))
      && (Number.isNaN(maximum) || (number !== null && number <= maximum))
      && (!filters.eligibility.length || filters.eligibility.includes(courseEligibility(course)))
      && (!filters.completion || completed.has(course.code) === (filters.completion === 'completed'))
      && matchesCategory(course)
      && matchesOffering(course);
  });
  teachingCodes = showTeachers && tokens.length && searchField !== 'instructor'
    ? new Set(ordered.map(course => course.code)) : new Set();
  if (showTeachers) {
    renderInstructorDirectory(ordered, teacherIds, copy);
    return;
  }
  const compareNames = new Intl.Collator(locale(), { numeric: true }).compare;
  const compareCodes = (a, b) => compareNames(a.code, b.code);
  const compareCredits = (a, b, direction) => {
    if (a.credits === null || a.credits === undefined) return b.credits === null || b.credits === undefined ? 0 : 1;
    if (b.credits === null || b.credits === undefined) return -1;
    return direction * (a.credits - b.credits);
  };
  const comparisons = {
    codeAsc: compareCodes, codeDesc: (a, b) => compareCodes(b, a),
    nameAsc: (a, b) => compareNames(localField(a, 'title'), localField(b, 'title')),
    nameDesc: (a, b) => compareNames(localField(b, 'title'), localField(a, 'title')),
    recent: (a, b) => termOrdinal(b.latest_term) - termOrdinal(a.latest_term),
    termCount: (a, b) => (b.term_count ?? 0) - (a.term_count ?? 0),
    creditsAsc: (a, b) => compareCredits(a, b, 1), creditsDesc: (a, b) => compareCredits(a, b, -1),
  };
  ordered.sort((a, b) => (comparisons[sort.value] ?? compareCodes)(a, b) || compareCodes(a, b));
  $('#result-count').textContent = (language === 'zh' ? '已显示 ' : 'Showing ') + copy.results(ordered.length);
  list.innerHTML = (ordered.length ? ordered.slice(0, visibleLimit).map((course) => `
    <li class="course-entry${completed.has(course.code) ? ' is-completed' : ''}">
      <button type="button" class="course-button" data-course="${e(course.code)}"${course.code === selected ? ' aria-current="true"' : ''}>
        <span class="course-code">${e(course.code)}</span>
      </button>
      ${starButton(course.code)}
      <button type="button" class="course-button course-name-link" data-course="${e(course.code)}">
        <span class="course-title">${e(localField(course, 'title'))}</span>
      </button>
      ${generalCategory(course.code) || allCourseGroups(course).length ? `<div class="course-tags">${renderGroupTags(course)}</div>` : ''}
      <div class="catalogue-actions">
        ${(course.credits_display ?? course.credits) == null ? '' : `<span class="course-credits">${e(course.credits_display ?? course.credits)} ${e(copy.credits)}</span>`}
        ${courseActions(course, copy)}
      </div>
    </li>`).join('') + (ordered.length > visibleLimit ? `<li><button class="load-more" type="button" id="load-more">${e(copy.more)}</button></li>` : '')
    : `<li class="course-empty">${e(copy.noResults)}</li>`);
}

function termOrdinal(term) {
  const year = Number(term?.match(/\b\d{4}\b/)?.[0]);
  if (!Number.isFinite(year)) return 0;
  const position = /summer/i.test(term) ? 99 : Number(term.match(/term\s*(\d+)/i)?.[1] ?? 0);
  return year * 100 + position;
}

function displayTerm(term) {
  return language === 'zh' ? term.replace(/^(\d{4})-(\d{2}) Term (\d+)$/, (_, start, end, number) => `${start}–${start.slice(0, 2)}${end} 学年第 ${number} 学期`) : term.replace('-', '–');
}

const dayCodes = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const chineseDays = ['一', '二', '三', '四', '五', '六', '日'];
const englishDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function displayDays(value) {
  if (!/^(Mo|Tu|We|Th|Fr|Sa|Su)+$/.test(value)) return value || '—';
  const parts = value.match(/../g).map((day) => dayCodes.indexOf(day));
  return language === 'zh' ? `周${parts.map((n) => chineseDays[n]).join('、')}` : parts.map((n) => englishDays[n]).join(', ');
}

function displayTime(value) {
  const time = String(value ?? '').trim();
  const parts = time.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!parts) return time;
  const [, hour, minute, period] = parts;
  const hour24 = period ? Number(hour) % 12 + (period.toUpperCase() === 'PM' ? 12 : 0) : Number(hour);
  return `${String(hour24).padStart(2, '0')}:${minute}`;
}

function displayTimeRange(start, end) {
  const from = displayTime(start);
  const to = displayTime(end);
  if (from && to && (from !== 'TBA' || to !== 'TBA')) return `${from}-${to}`;
  return from || to || '—';
}

function renderOverview({ course, outline, outline_check, assessment = [], weeks = [] }, copy) {
  if (!outline) return `<p class="state-message">${e(course?.has_details === 0 || course?.has_details === false ? copy.outlinePending : copy.noOutline)}</p>`;
  const outlineSource = outline_check?.source_course_code;
  return `
    <section aria-labelledby="description-heading">
      <h3 id="description-heading">${e(copy.description)}</h3>
      ${outlineSource && outlineSource !== course.code ? `<p class="detail-note">${e(copy.outlineSource(outlineSource))}</p>` : ''}
      <p class="description">${e(localField(outline, 'description') || copy.unknown)}</p>
      <dl class="requirements">
        <div><dt>${e(copy.prerequisites)}</dt><dd>${renderRequirement(outline, 'prerequisites', course.requirements?.prerequisite)}</dd></div>
        <div><dt>${e(copy.corequisites)}</dt><dd>${renderRequirement(outline, 'corequisites', course.requirements?.corequisite)}</dd></div>
      </dl>
      <p class="eligibility-status" data-status="${courseEligibility(course)}">${e(eligibilityLabel(courseEligibility(course)))}</p>
    </section>
    <section aria-labelledby="assessment-heading">
      <h3 id="assessment-heading">${e(copy.assessment)}</h3>
      ${assessment.length ? `<ul class="assessments">${assessment.map((item) => `<li><strong>${e(item.weight_percent)}%</strong><span>${e(localField(item, 'name'))}</span></li>`).join('')}</ul>` : `<p class="detail-note">${e(copy.unknown)}</p>`}
    </section>
    <section aria-labelledby="weeks-heading">
      <h3 id="weeks-heading">${e(copy.teaching)}</h3>
      ${weeks.length ? `<div class="table-scroll"><table class="weeks" aria-labelledby="weeks-heading">
        <thead><tr><th scope="col">${e(copy.week)}</th><th scope="col">${e(copy.topic)}</th></tr></thead>
        <tbody>${weeks.map((item) => `<tr><th scope="row">${e(item.week_label)}</th><td class="multi">${e(localField(item, 'topic'))}</td></tr>`).join('')}</tbody>
      </table></div>` : `<p class="detail-note">${e(copy.unknown)}</p>`}
    </section>`;
}

function sectionGroups(block) {
  const groups = new Map();
  for (const section of block.sections ?? []) {
    groups.set(section.class_number, { section, meetings: [] });
  }
  for (const meeting of block.meetings) {
    const section = meeting.section;
    const key = section?.class_number ?? Symbol();
    if (!groups.has(key)) groups.set(key, { section, meetings: [] });
    groups.get(key).meetings.push(meeting);
  }
  return [...groups.values()];
}

function sectionSlots(meetings) {
  const slots = new Map();
  for (const meeting of meetings) {
    const time = displayTimeRange(meeting.start_time, meeting.end_time);
    const days = meeting.days || '—';
    const knownDays = /^(Mo|Tu|We|Th|Fr|Sa|Su)+$/.test(days);
    const key = JSON.stringify([time, knownDays ? '' : days]);
    if (!slots.has(key)) slots.set(key, { time, days: new Set(), fallback: knownDays ? '' : days });
    const slot = slots.get(key);
    if (knownDays) for (const day of days.match(/../g)) slot.days.add(day);
  }
  return [...slots.values()].map(slot => {
    const days = slot.fallback || displayDays(dayCodes.filter(day => slot.days.has(day)).join(''));
    return days === slot.time ? e(days) : `<span>${e(days)}</span> <span>${e(slot.time)}</span>`;
  });
}

function sectionTable(groups, copy, headingId, showTeachers = true) {
  return `<div class="table-scroll"><table class="history" aria-labelledby="${headingId}">
    <thead><tr><th scope="col">${e(copy.section)}</th><th scope="col">${e(copy.time)}</th>${showTeachers ? `<th scope="col">${e(copy.instructor)}</th>` : ''}<th class="count-cell" scope="col">${e(copy.capacity)}</th><th class="count-cell" scope="col">${e(copy.enrolled)}</th></tr></thead>
    ${groups.map(({section, meetings}) => {
      const slots = meetings.length ? sectionSlots(meetings) : ['—'];
      const span = `rowspan="${slots.length}"`;
      const teachers = showTeachers ? renderInstructorNames(meetings.flatMap(instructorEntities)) : '';
      return `<tbody>${slots.map((slot, i) => i ? `<tr><td class="slot-cell">${slot}</td></tr>` : `<tr>
        <th class="section-id" scope="rowgroup" ${span}>${e(section?.section || section?.class_number || '—')}</th>
        <td class="slot-cell">${slot}</td>
        ${showTeachers ? `<td class="section-teachers" ${span}>${teachers}</td>` : ''}
        <td class="count-cell" ${span}>${e(section?.capacity ?? '—')}</td><td class="count-cell" ${span}>${e(section?.enrolled ?? '—')}</td>
      </tr>`).join('')}</tbody>`;
    }).join('')}
  </table></div>`;
}

function renderTerm(block, copy) {
  const termId = 'term-' + e(block.term.replaceAll(' ', '-'));
  return `<section class="term-block"><div class="term-heading"><h3 id="${termId}">${e(displayTerm(block.term))}</h3><small lang="en">Total: ${block.classes.length}</small></div>
    ${sectionTable(block.classes, copy, termId)}
    ${block.enrollment_state === 'not-listed' ? `<p class="detail-note">${e(copy.enrollmentNotListed)}</p>` : ''}
  </section>`;
}

function renderHistory({ history: terms = [], course }, copy) {
  if (!terms.length) return course?.history_checked
    ? `<p class="state-message">${e(copy.noHistory)} </p>`
    : `<p class="state-message">${e(copy.historyPending)} </p>`;
  const chronological = [...terms].sort((a, b) => termOrdinal(b.term) - termOrdinal(a.term) || b.term.localeCompare(a.term));
  if (!selectedTerm || (selectedTerm !== 'all' && !terms.some(({ term }) => term === selectedTerm))) selectedTerm = chronological[0]?.term ?? 'all';
  const tokens = queryTokens();
  const filterByInstructor = filterHistory && searchField === 'instructor' && tokens.length > 0;
  const ordered = termOrder === 'oldest' ? chronological.reverse() : chronological;
  const groups = ordered.filter(({ term }) => selectedTerm === 'all' || selectedTerm === term)
    .map(term => ({ ...term, classes: sectionGroups(term).filter(group =>
      !filterByInstructor || group.meetings.some(meeting => findInstructor(meeting, tokens))) }))
    .filter(term => term.classes.length);
  return `<div class="history-controls">
    <div><label for="term-select">${e(copy.term)}</label><select id="term-select">
      <option value="all"${selectedTerm === 'all' ? ' selected' : ''}>${e(copy.allTerms)}</option>
      ${ordered.map(({ term }) => `<option value="${e(term)}"${selectedTerm === term ? ' selected' : ''}>${e(displayTerm(term))}</option>`).join('')}
    </select></div>
    <div><label for="term-order">${e(copy.order)}</label><select id="term-order">
      <option value="newest"${termOrder === 'newest' ? ' selected' : ''}>${e(copy.newest)}</option>
      <option value="oldest"${termOrder === 'oldest' ? ' selected' : ''}>${e(copy.oldest)}</option>
    </select></div>
    ${filterByInstructor ? `<button type="button" id="all-instructors">${e(copy.allRows)}</button>` : ''}
  </div>
  ${groups.length ? groups.map((group) => renderTerm(group, copy)).join('') : `<p class="state-message">${e(copy.noMeetings)}</p>`}`;
}

let teachingIndex = 0;
let teachingMatches = [];
let teachingAnimation;

function jumpToTeaching(index) {
  if (!teachingMatches.length) return;
  teachingMatches[teachingIndex]?.removeAttribute('aria-current');
  teachingIndex = (index + teachingMatches.length) % teachingMatches.length;
  const link = teachingMatches[teachingIndex];
  link.setAttribute('aria-current', 'true');
  detail.querySelector('.teaching-find output').textContent = (teachingIndex + 1) + ' / ' + teachingMatches.length;
  const top = detail.scrollTop + link.getBoundingClientRect().top - detail.getBoundingClientRect().top - 64;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  detail.scrollTo({top: Math.max(0,top), behavior: reduced ? 'instant' : 'smooth'});
  teachingAnimation?.cancel();
  if (!reduced) {
    teachingAnimation = link.animate([
      { backgroundColor: '#ffdb60' }, { backgroundColor: '#ffb62f' }, { backgroundColor: '#ffdb60' }
    ], {delay: 280, duration: 580});
  }
}

function updateTeachingMatches() {
  const previous = teachingMatches[teachingIndex];
  for (const link of teachingMatches) {
    link.classList.remove('teaching-match');
    link.removeAttribute('aria-current');
  }
  teachingMatches = [];
  detail.querySelector('.teaching-find')?.remove();
  if (!selectedInstructor || !activeInstructor || !teachingCodes.size) return;
  teachingMatches = [...detail.querySelectorAll('.instructor-course-link')].filter(link => teachingCodes.has(link.dataset.courseLink));
  if (!teachingMatches.length) return;
  for (const link of teachingMatches) link.classList.add('teaching-match');
  const toolbar = document.createElement('div');
  toolbar.className = 'teaching-find';
  toolbar.innerHTML = `<output aria-live="polite"></output>
    <button type="button" data-step="-1" aria-label="${language === 'zh' ? '上一处' : 'Previous match'}">↑</button>
    <button type="button" data-step="1" aria-label="${language === 'zh' ? '下一处' : 'Next match'}">↓</button>`;
  toolbar.addEventListener('click', event => {
    const step = event.target.closest('[data-step]');
    if (step) jumpToTeaching(teachingIndex + Number(step.dataset.step));
  });
  detail.prepend(toolbar);
  const keep = previous && teachingMatches.findIndex(link =>
    link.dataset.courseLink === previous.dataset.courseLink && link.dataset.courseTerm === previous.dataset.courseTerm);
  jumpToTeaching(keep >= 0 ? keep : 0);
}

function renderInstructorDetail(copy = words()) {
  const person = activeInstructor?.instructor || instructorRecord(selectedInstructor) || { name: selectedInstructor };
  const entries = activeInstructor?.history ?? [];
  const groups = new Map();
  for (const meeting of entries) {
    const key = `${meeting.course_code}\0${meeting.term}`;
    if (!groups.has(key)) groups.set(key, { ...meeting, meetings: [] });
    groups.get(key).meetings.push(meeting);
  }
  const ordered = [...groups.values()].sort((a, b) => termOrdinal(b.term) - termOrdinal(a.term)
    || a.course_code.localeCompare(b.course_code));
  for (const block of ordered) block.classes = sectionGroups(block);
  const aliases = [...new Set([person.name_en, person.name_zh, ...(person.aliases ?? [])])]
    .filter((name) => name && name !== instructorLabel(person));
  detail.innerHTML = `<div class="detail-top instructor-top">
    <div class="detail-label"><span class="course-code">${e(copy.instructorHistory)}</span>${selected ? `<button class="back-course" type="button" data-instructor-back>${e(copy.backToCourse)}</button>` : ''}</div>
    <h2 id="detail-title" tabindex="-1">${e(instructorLabel(person))}</h2>
    ${aliases.length ? `<p class="detail-subtitle">${aliases.map(e).join(' · ')}</p>` : ''}
    ${person.limited_history ? `<p class="detail-note">${language === 'zh' ? '仅列出没有其他已核实主讲人的班次。署名来自 SIS，具体授课角色待核实。' : 'Only sections without another identified instructor are shown. The teaching role of this SIS participant is unconfirmed.'}</p>` : ''}
    ${renderInstructorIssues(person)}
    <p class="term-caption">${e(copy.instructorSummary(Number(person.course_count ?? new Set(entries.map((entry) => entry.course_code)).size), Number(person.term_count ?? groups.size), ordered.reduce((sum, block) => sum + block.classes.length, 0)))}</p>
  </div>
  <div class="detail-body instructor-history">
    ${!activeInstructor ? `<p class="state-message" role="status">${e(instructorError ? copy.unavailable : copy.loading)}</p>` : ordered.length ? ordered.map((block, index) => `<section class="instructor-term-block">
      <h3 id="teaching-${index}"><button type="button" class="instructor-course-link" data-course-link="${e(block.course_code)}" data-course-term="${e(block.term)}"><span>${e(block.course_code)}</span> ${e(localField(block, 'title'))}</button></h3>
      <p class="term-caption">${e(displayTerm(block.term))}</p>
      ${sectionTable(block.classes, copy, 'teaching-' + index, false)}
    </section>`).join('') : `<p class="state-message">${e(copy.noInstructorHistory)}</p>`}
  </div>`;
  updateTeachingMatches();
}

function takenButton(code, copy) {
  return `<button type="button" class="taken-toggle" data-completed="${e(code)}" aria-describedby="completion-tip" aria-pressed="${completed.has(code)}">${e(completed.has(code) ? copy.takenAction : copy.notTaken)}</button>`;
}

function courseActions(course, copy) {
  return `<span class="action-pair">
        ${quickCartButton(course)}
        ${takenButton(course.code, copy)}
    </span>`;
}

function quickCartButton(course) {
  const copy = words();
  return course.plannerSections?.length ? `<button type="button" data-quick-cart="${e(course.code)}" aria-pressed="${inCart(course.code)}">${e(inCart(course.code) ? copy.cartRemove : copy.cartAction)}</button>` : '';
}

function syncCartButtons() {
  for (const button of document.querySelectorAll('[data-quick-cart]')) {
    const active = inCart(button.dataset.quickCart);
    button.setAttribute('aria-pressed', String(active));
    button.textContent = active ? words().cartRemove : words().cartAction;
  }

}

document.addEventListener('planner-change', syncCartButtons);

function renderDetail() {
  if (!selectedInstructor) teachingMatches = [];
  const copy = words();
  if (selectedInstructor) { renderInstructorDetail(copy); return; }
  const course = courses.find(({ code }) => code === selected);
  if (!course) {
    const message = selected ? (catalogError ? copy.unavailable : copy.loading) : copy.selectCoursePrompt;
    detail.innerHTML = `<p id="detail-title" class="detail-placeholder">${e(message)}</p>`;
    return;
  }
  const header = `<div class="detail-top">
    <div class="detail-label"><span class="course-code">${e(course.code)}</span>${(course.credits_display ?? course.credits) == null ? '' : `<span class="credit-label">${e(course.credits_display ?? course.credits)} ${e(copy.credits)}</span>`}${starButton(course.code)}</div>
    <div class="detail-name"><h2 id="detail-title" tabindex="-1">${e(localField(course, 'title'))}</h2>
      <div class="catalogue-actions">${courseActions(course, copy)}</div>
    </div>
    <div class="detail-bottom-line"><div class="course-tags">${renderGroupTags(course)}</div></div>
    ${course.code === 'ICS5924' && course.plannerSections?.some(section => section.id === '1433') ? `<p class="time-correction">${e(copy.timeCorrection)}</p>` : ''}
  </div>`;
  let content;
  if (view === 'reviews') content = renderReviews(course.code, copy);
  else if ((!course.has_details && !course.has_enrollment) || !activeDetails) {
    const message = course.has_details || course.has_enrollment ? (detailError ? copy.unavailable : copy.loading) : copy.awaiting;
    content = `<p class="state-message" role="status">${e(message)}</p>`;
  } else content = view === 'history' ? renderHistory(activeDetails, copy) : renderOverview(activeDetails, copy);
  const tabButton = (name) => `<button id="tab-${name}" type="button" role="tab" aria-controls="course-content" aria-selected="${view === name}" tabindex="${view === name ? 0 : -1}" data-tab="${name}">${e(copy[name])}</button>`;
  detail.innerHTML = `${header}
    <div class="view-tabs three-way" role="tablist" aria-label="${e(copy.overview)}" style="--position:${['overview','history','reviews'].indexOf(view)}"><span class="segment-thumb" aria-hidden="true"></span>${tabButton('overview')}${tabButton('history')}${tabButton('reviews')}</div>
    <div id="course-content" class="detail-body" role="tabpanel" aria-labelledby="tab-${view}" tabindex="0">${content}</div>`;
  const reviewList = detail.querySelector('.visitor-list');
  if (reviewList) void loadVisitorMessages(reviewList);
}

async function readJson(url) {
  const response = await fetch('./v/' + archiveVersion + url + '.json');
  if (!response.ok) throw new Error('Archive request failed');
  return response.json();
}

async function loadInstructor(identity) {
  instructorError = false;
  activeInstructor = instructorCache.get(identity) ?? null;
  renderDetail();
  if (activeInstructor) return;
  try {
    const data = await readJson('/api/instructors/' + encodeURIComponent(identity));
    instructorCache.set(identity, data);
    if (selectedInstructor === identity) { activeInstructor = data; renderDetail(); }
  } catch {
    if (selectedInstructor === identity) { instructorError = true; renderDetail(); }
  }
}

async function openInstructor(identity) {
  teachingMatches = [];
  teachingIndex = 0;
  const person = instructorRecord(identity);
  selectedInstructor = person?.id || person?.name || identity;
  updateAddress();
  setMobilePane('explore', 'detail');
  detail.scrollTop = 0;
  recordAction();
  await loadInstructor(selectedInstructor);
  $('#detail-title')?.focus({ preventScroll: true });
}

async function selectCourse(code, options = {}) {
  const course = resolveReferencedCourse(code);
  if (!course) return;
  selectedInstructor = '';
  activeInstructor = null;
  selected = course.code;
  filterHistory = Boolean(options.filterByInstructor);
  view = options.history ? 'history' : 'overview';
  selectedTerm = options.term ?? (options.history ? 'all' : '');
  updateAddress();
  setMobilePane('explore', 'detail');
  const listScroll = list.scrollTop;
  renderList();
  list.scrollTop = listScroll;
  detail.scrollTop = 0;
  if (options.record !== false) recordAction();
  await loadCourse();
  $('#detail-title')?.focus({ preventScroll: true });
}

function captureFeatureState() {
  return { selectedInstructor, eligibility: [...filters.eligibility] };
}

function restoreFeatureState(snapshot = {}) {
  selectedInstructor = instructorRecord(snapshot.selectedInstructor)?.id || '';
  filters.eligibility = [...(snapshot.eligibility ?? [])];
  document.querySelectorAll('[data-eligibility]').forEach((button) => {
    button.setAttribute('aria-pressed', String(filters.eligibility.includes(button.dataset.eligibility)));
  });
  activeInstructor = instructorCache.get(selectedInstructor) ?? null;
  if (selectedInstructor && !activeInstructor) loadInstructor(selectedInstructor);
}

async function loadCourse() {
  detailError = false;
  const code = selected;
  const course = courses.find((entry) => entry.code === code);
  activeDetails = courseCache.get(code) ?? null;
  renderDetail();
  if ((!course?.has_details && !course?.has_enrollment) || activeDetails) return;
  try {
    const data = await readJson('/api/courses/' + encodeURIComponent(code));
    courseCache.set(code, data);
    if (selected === code) { activeDetails = data; renderDetail(); }
  } catch {
    if (selected === code) { detailError = true; renderDetail(); }
  }
}

function selectTab(tab) {
  if (tab === view) return;
  const previous = detail.querySelector('.segment-thumb')?.getBoundingClientRect().left;
  view = tab;
  renderDetail();
  const thumb = detail.querySelector('.segment-thumb');
  if (thumb && previous != null && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const delta = previous - thumb.getBoundingClientRect().left;
    thumb.animate([{translate: delta + 'px'}, {translate: '0px'}], {duration: 300, easing: 'cubic-bezier(.22,.8,.24,1)'});
  }
  updateAddress();
  $('#tab-' + tab)?.focus({ preventScroll: true });
}

function refreshFilters() {
  list.scrollTop = 0;
  visibleLimit = pageSize;
  renderList();
  if (selectedInstructor) { teachingIndex = 0; updateTeachingMatches(); }
  else if (view === 'history' && filterHistory) renderDetail();
}

function changeCompleted(event) {
  const input = event.target.closest('[data-completed]');
  if (!input) return;
  const code = input.dataset.completed;
  const root = input.closest('#completed-list') || (detail.contains(input) ? detail : list);
  const taken = input.matches('button') ? !completed.has(code) : input.checked;
  setCompleted(code, taken);
  const replacement = root.querySelector(`[data-completed="${CSS.escape(code)}"]`);
  (replacement ?? root).focus({ preventScroll: true });
}

function setCompleted(code, taken) {
  if (taken) completed.add(code);
  else completed.delete(code);
  writeLocal(completedKey, [...completed]);
  const listScroll = list.scrollTop;
  renderList();
  list.scrollTop = listScroll;
  renderDetail();
  renderMyCourses();
}

function showMatchPanel(open) {
  searchMatch.hidden = !open;
  matchTrigger.setAttribute('aria-expanded', String(open));
  if (!open) matchPanelPinned = false;
}

matchSettings.addEventListener('pointerenter', (event) => {
  if (event.pointerType === 'mouse') showMatchPanel(true);
});
matchSettings.addEventListener('pointerleave', (event) => {
  if (event.pointerType === 'mouse' && !matchPanelPinned && !searchMatch.contains(document.activeElement)) showMatchPanel(false);
});
matchTrigger.addEventListener('click', () => {
  matchPanelPinned = !matchPanelPinned;
  showMatchPanel(matchPanelPinned);
});
matchSettings.addEventListener('focusout', (event) => {
  if (!matchSettings.contains(event.relatedTarget) && !matchSettings.matches(':hover')) showMatchPanel(false);
});
document.addEventListener('pointerdown', (event) => {
  if (!searchMatch.hidden && !matchSettings.contains(event.target)) showMatchPanel(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || searchMatch.hidden) return;
  if (searchMatch.contains(document.activeElement)) matchTrigger.focus();
  showMatchPanel(false);
});

document.querySelectorAll('[data-lang]').forEach((button) => button.addEventListener('click', () => {
  language = button.dataset.lang;
  applyLanguage();
  updateAddress();
}));
search.addEventListener('input', refreshFilters);
$('#search-display').addEventListener('click', event => {
  const button = event.target.closest('[data-display]');
  if (!button || searchDisplay === button.dataset.display) return;
  searchDisplay = button.dataset.display;
  refreshFilters();
});
searchFields.addEventListener('click', event => {
  const option = event.target.closest('[data-field]');
  if (!option || option.dataset.field === searchField) return;
  searchField = option.dataset.field;
  refreshFilters();
});
[searchMatch, sort, teacherSort].forEach((control) => control.addEventListener('change', refreshFilters));
[codeMin, codeMax].forEach((control) => control.addEventListener('input', refreshFilters));
filterCards.addEventListener('click', (event) => {
  const eligibility = event.target.closest('[data-eligibility]');
  if (eligibility) {
    const value = eligibility.dataset.eligibility;
    filters.eligibility = filters.eligibility.includes(value)
      ? filters.eligibility.filter((item) => item !== value) : [...filters.eligibility, value];
    eligibility.setAttribute('aria-pressed', String(filters.eligibility.includes(value)));
    refreshFilters();
    recordAction();
    return;
  }
  const button = event.target.closest('[data-filter-group]');
  if (!button) return;
  const {filterGroup: group, filterValue: value} = button.dataset;
  filters[group] = filters[group] === value ? '' : value;
  filterCards.querySelectorAll(`[data-filter-group="${group}"]`).forEach((option) => {
    option.setAttribute('aria-pressed', String(option.dataset.filterValue === filters[group]));
  });
  refreshFilters();
});

function handleCourseAction(event) {
  const cart = event.target.closest('[data-quick-cart]');
  if (cart) {
    const code = cart.dataset.quickCart;
    toggleCart(code);
    return true;
  }
  if (event.target.closest('.taken-toggle')) {
    hideCompletionTip();
    changeCompleted(event);
    recordAction();
    return true;
  }
  return false;
}

list.addEventListener('click', async (event) => {
  if (event.target.closest('[data-preview-program], .other-programs')) return;
  const star = event.target.closest('[data-star]');
  if (star) return toggleFavorite(star);
  if (handleCourseAction(event)) return;
  const instructor = event.target.closest('[data-instructor]');
  if (instructor) { await openInstructor(instructor.dataset.instructor); return; }
  if (event.target.closest('#load-more')) {
    const scrollTop = list.scrollTop;
    visibleLimit += pageSize;
    renderList();
    list.scrollTop = scrollTop;
    return;
  }
  const button = event.target.closest('.course-entry')?.querySelector('[data-course]');
  if (!button) return;
  const instructorSearch = searchField === 'instructor' && queryTokens().length > 0;
  const nextTerm = filters.offering === 'next';
  await selectCourse(button.dataset.course, {
    history: instructorSearch || nextTerm, filterByInstructor: instructorSearch,
    term: nextTerm ? planningTerm : undefined,
  });
});

detail.addEventListener('change', (event) => {
  const { id, value } = event.target;
  if (id === 'term-select') selectedTerm = value;
  else if (id === 'term-order') termOrder = value;
  else return;
  renderDetail();
  updateAddress();
  $('#' + id)?.focus({ preventScroll: true });
});
detail.addEventListener('click', (event) => {
  const star = event.target.closest('[data-star]');
  if (star) return toggleFavorite(star);
  const instructor = event.target.closest('[data-instructor]');
  if (instructor) { openInstructor(instructor.dataset.instructor); return; }
  const courseLink = event.target.closest('[data-course-link]');
  if (courseLink) {
    event.preventDefault();
    selectCourse(courseLink.dataset.courseLink, { history: Boolean(courseLink.dataset.courseTerm), term: courseLink.dataset.courseTerm ?? '' });
    return;
  }
  if (event.target.closest('[data-instructor-back]')) {
    selectedInstructor = '';
    activeInstructor = null;
    updateAddress();
    void loadCourse();
    recordAction();
    return;
  }
  if (handleCourseAction(event)) return;
  const tab = event.target.closest('[data-tab]');
  if (tab) selectTab(tab.dataset.tab);
  if (event.target.id === 'all-instructors') { filterHistory = false; renderDetail(); $('#term-select')?.focus({ preventScroll: true }); }
});
detail.addEventListener('keydown', (event) => {
  if (!event.target.matches('[data-tab]') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const tabs = ['overview', 'history', 'reviews'];
  const index = tabs.indexOf(view);
  const next = { Home: 0, End: tabs.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1 }[event.key];
  selectTab(tabs[(next + tabs.length) % tabs.length]);
});

function setMobilePane(workspace, pane) {
  const main = document.getElementById(workspace);
  main.dataset.mobilePane = pane;
  for (const button of main.querySelectorAll('[data-pane]')) {
    button.setAttribute('aria-pressed', String(button.dataset.pane === pane));
  }
}

function showWorkspace(next) {
  workspaceMode = next;
  $('#explore').hidden = next !== 'explore';
  $('#mine').hidden = next !== 'mine';
  $('.workspace-switch').dataset.current = next;
  for (const button of document.querySelectorAll('[data-workspace]')) {
    button.setAttribute('aria-pressed', String(button.dataset.workspace === next));
  }
  $('.skip').href = next === 'mine' ? '#completed-title' : '#catalogue';
  if (next === 'mine') renderMyCourses();
  else syncCartButtons();
  updateAddress();
}

function starButton(code) {
  const active = favorites.has(code);
  const label = (active ? words().unstar : words().star) + ' ' + code;
  return `<button type="button" class="favorite-star" data-star="${e(code)}" aria-pressed="${active}" aria-label="${e(label)}" title="${e(label)}">★</button>`;
}

function renderFavorites() {
  const rows = [...favorites].reverse().map(resolveReferencedCourse).filter(Boolean);
  $('#favorites-count').textContent = words().results(rows.length);
  $('#favorites-list').innerHTML = rows.map(course => `<li class="course-entry">
    <button type="button" class="course-button" data-course="${e(course.code)}">
      <span class="course-code">${e(course.code)}</span><span class="course-title">${e(localField(course, 'title'))}</span>
    </button>${starButton(course.code)}</li>`).join('') || `<li class="course-empty">${e(words().noFavorites)}</li>`;
}

function toggleFavorite(button) {
  const code = button.dataset.star;
  if (favorites.has(code)) favorites.delete(code);
  else favorites.add(code);
  writeLocal(favoritesKey, [...favorites]);
  for (const container of [list,detail]) {
    const star = container.querySelector(`[data-star="${CSS.escape(code)}"]`);
    if (!star) continue;
    const active = favorites.has(code);
    const label = (active ? words().unstar : words().star) + ' ' + code;
    star.setAttribute('aria-pressed',String(active));
    star.setAttribute('aria-label',label);
    star.title = label;
  }
  renderFavorites();
  recordAction();
}

$('#favorites-list').addEventListener('click', event => {
  const star = event.target.closest('[data-star]');
  if (star) return toggleFavorite(star);
  const course = event.target.closest('[data-course]');
  if (course) {
    showWorkspace('explore');
    void selectCourse(course.dataset.course);
  }
});

function renderMyCourses() {
  renderFavorites();
  if (courses.length) renderPlanner();
  const rows = courses.filter(course => completed.has(course.code));
  if (courses.length) {
    for (const code of completed) {
      if (!resolveReferencedCourse(code)) rows.push({code, unlisted: true});
    }
  }
  const copy = words();
  $('#completed-count').textContent = copy.results(rows.length);
  $('#completed-list').innerHTML = rows.length ? rows.map(course =>
    `<li class="course-entry"><button type="button" class="course-button" data-course="${e(course.code)}" ${course.unlisted ? 'disabled' : ''}>
      <span class="course-code">${e(course.code)}</span><span class="course-title">${e(course.unlisted ? copy.schemeMissing : localField(course,'title'))}</span></button>
      <button type="button" class="remove-taken" data-remove-taken="${e(course.code)}">${e(copy.removeTaken)}</button></li>`
  ).join('') : `<li class="course-empty">${e(copy.noCompleted)}</li>`;
}

const heightGrip = $('#height-grip');
const overview = $('#my-overview');
const overviewKey = 'cuhksz-sis-overview-height';
let overviewScale = 1;
let heightDrag;

function setOverviewScale(value) {
  overviewScale = Math.min(1.8, Math.max(1, Number(value) || 1));
  overview.style.setProperty('--overview-height',overviewScale);
  heightGrip.setAttribute('aria-valuenow', Math.round(overviewScale*100));
}

function commitHeight() {
  writeLocal(overviewKey,overviewScale);
  recordAction();
}
setOverviewScale(readLocal(overviewKey,1));
heightGrip.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !event.isPrimary) return;
  heightGrip.setPointerCapture(event.pointerId);
  heightDrag = {y:event.clientY, scale:overviewScale, base:overview.querySelector('section').getBoundingClientRect().height/overviewScale, rows:innerWidth <= 1120 ? 2 : 1};
});
heightGrip.addEventListener('pointermove', event => {
  if (!heightDrag || !heightGrip.hasPointerCapture(event.pointerId)) return;
  setOverviewScale(heightDrag.scale + (event.clientY-heightDrag.y)/(heightDrag.base*heightDrag.rows));
});
heightGrip.addEventListener('lostpointercapture', () => { heightDrag = null; commitHeight(); });
heightGrip.addEventListener('dblclick', () => { setOverviewScale(1); commitHeight(); });
heightGrip.addEventListener('keydown', event => {
  const choices = {Home:1, End:1.8, ArrowUp:overviewScale-.05, ArrowDown:overviewScale+.05};
  if (!Object.hasOwn(choices,event.key)) return;
  event.preventDefault();
  setOverviewScale(choices[event.key]);
  commitHeight();
});

function captureAppState() {
  return {
    language, themeColour, overviewScale, workspaceMode, explorePane: $('#explore').dataset.mobilePane,
    selected, view, selectedTerm, termOrder, filterHistory, visibleLimit,
    search: search.value, field: searchField, match: fragmentMatch.checked ? 'fragment' : 'whole',
    sort: sort.value, searchDisplay, teacherSort: teacherSort.value, minimum: codeMin.value, maximum: codeMax.value,
    generalKind: generalKind.value, excludedSubjects: [...excludedSubjects],
    filters: Object.fromEntries(['completion','requirement','offering','conflicts'].map(key => [key,filters[key]])),
    profile: profile && {...profile}, completed: [...completed], favorites: [...favorites], feature: captureFeatureState(), planner: capturePlanner(),
  };
}

const undoStates = [];
const redoStates = [];
let lastState;
let editGroup = '';
let lastEditAt = 0;

function updateHistoryButtons() {
  const dialog = topDialog();
  const local = dialogHistories.get(dialog);
  $('#undo').disabled = dialog ? !local?.undo.length : !undoStates.length;
  $('#redo').disabled = dialog ? !local?.redo.length : !redoStates.length;
}

function recordAction(group = '') {
  if (!lastState) return;
  const dialog = topDialog();
  if (dialog) {
    rememberDialog(dialog,group);
    return;
  }
  const next = captureAppState();
  if (JSON.stringify(lastState) === JSON.stringify(next)) return;
  const now = performance.now();
  if (!group || group !== editGroup || now - lastEditAt > 900) {
    undoStates.push(lastState);
    if (undoStates.length > 180) undoStates.shift();
  }
  editGroup = group;
  lastEditAt = now;
  lastState = next;
  redoStates.length = 0;
  updateHistoryButtons();
}

function restoreAppState(state) {
  language = state.language;
  setOverviewScale(state.overviewScale);
  writeLocal(overviewKey,overviewScale);
  applyColour(state.themeColour);
  writeLocal(themeKey, themeColour);
  selected = state.selected;
  view = state.view;
  selectedTerm = state.selectedTerm;
  termOrder = state.termOrder;
  filterHistory = state.filterHistory;
  visibleLimit = state.visibleLimit;
  search.value = state.search;
  searchField = state.field;
  searchMatch.querySelector(`[value="${state.match}"]`).checked = true;
  sort.value = state.sort;
  searchDisplay = state.searchDisplay;
  teacherSort.value = state.teacherSort;
  codeMin.value = state.minimum;
  codeMax.value = state.maximum;
  generalKind.value = state.generalKind;
  excludedSubjects = new Set(state.excludedSubjects);
  syncSubjects();
  Object.assign(filters,state.filters);
  for (const button of filterCards.querySelectorAll('[data-filter-group]')) {
    if (Object.hasOwn(state.filters, button.dataset.filterGroup)) {
      button.setAttribute('aria-pressed',String(filters[button.dataset.filterGroup] === button.dataset.filterValue));
    }
  }
  profile = state.profile && {...state.profile};
  favorites.clear();
  for (const code of state.favorites) favorites.add(code);
  writeLocal(favoritesKey, [...favorites]);
  completed.clear();
  for (const code of state.completed) completed.add(code);
  writeLocal(completedKey,[...completed]);
  writeLocal(profileKey,profile);
  membershipCache.clear();
  activeDetails = courseCache.get(selected) ?? null;
  detailError = false;
  setMobilePane('explore',state.explorePane);
  restorePlanner(state.planner);
  restoreFeatureState(state.feature);
  showWorkspace(state.workspaceMode);
  applyLanguage();
  void loadCourse();
}

function stepHistory(direction) {
  const dialog = topDialog();
  if (dialog) return stepDialog(dialog,direction);
  const source = direction === 'undo' ? undoStates : redoStates;
  const destination = direction === 'undo' ? redoStates : undoStates;
  if (!source.length) return;
  destination.push(captureAppState());
  const target = source.pop();
  editGroup = '';
  restoreAppState(target);
  lastState = captureAppState();
  updateHistoryButtons();
}

for (const action of ['undo','redo']) {
  $('#' + action).addEventListener('click',() => stepHistory(action));
}
document.addEventListener('keydown', event => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.target.closest('input,textarea,[contenteditable=true]')) return;
  const key = event.key.toLowerCase();
  if (key !== 'z' && !(key === 'y' && event.ctrlKey)) return;
  const direction = event.shiftKey || key === 'y' ? 'redo' : 'undo';
  if ($('#' + direction).disabled) return;
  event.preventDefault();
  stepHistory(direction);
});
document.addEventListener('input', event => {
  if ([search,codeMin,codeMax].includes(event.target)) recordAction(event.target.id);
});
document.addEventListener('change', event => {
  if (!event.target.closest('dialog') && ![search,codeMin,codeMax].includes(event.target)) recordAction();
});
document.addEventListener('click', event => {
  const target = event.target.closest('button, a');
  if (!target || target.closest('dialog,.history-actions')) return;
  if (target.matches('[data-workspace]')) showWorkspace(target.dataset.workspace);
  if (target.matches('[data-pane]')) setMobilePane(workspaceMode,target.dataset.pane);
  if (target.matches('.brand')) {
    event.preventDefault();
    showWorkspace('explore');
    setMobilePane('explore','catalogue');
  }
  recordAction();
});
document.addEventListener('keydown', event => {
  if (event.target.matches('[data-tab]')) recordAction();
});
$('#completed-list').addEventListener('click', event => {
  const remove = event.target.closest('[data-remove-taken]');
  if (remove) {
    setCompleted(remove.dataset.removeTaken, false);
    recordAction();
    return;
  }
  const button = event.target.closest('[data-course]');
  if (!button) return;
  showWorkspace('explore');
  void selectCourse(button.dataset.course, {history:false});
});

const completionTip = $('#completion-tip');
let completionTipTimer;

function hideCompletionTip() {
  clearTimeout(completionTipTimer);
  completionTip.hidePopover();
}

function scheduleCompletionTip(label) {
  hideCompletionTip();
  completionTipTimer = setTimeout(() => {
    if (!label.isConnected || !label.getClientRects().length) return;
    const anchor = label.getBoundingClientRect();
    completionTip.showPopover();
    const box = completionTip.getBoundingClientRect();
    const x = Math.max(8, Math.min(anchor.right - box.width, innerWidth - box.width - 8));
    const y = anchor.bottom + box.height + 14 <= innerHeight
      ? anchor.bottom + 6 : Math.max(8, anchor.top - box.height - 6);
    completionTip.style.left = x + 'px';
    completionTip.style.top = y + 'px';
  }, 500);
}

const completionLabel = '.completion-check, .detail-completion, .taken-toggle';
document.addEventListener('pointerover', event => {
  const label = event.target.closest(completionLabel);
  if (label && event.pointerType !== 'touch' && !label.contains(event.relatedTarget)) scheduleCompletionTip(label);
});
document.addEventListener('pointerout', event => {
  const label = event.target.closest(completionLabel);
  if (label && !label.contains(event.relatedTarget)) hideCompletionTip();
});
document.addEventListener('focusin', event => {
  if (event.target.matches('[data-completed]:focus-visible')) scheduleCompletionTip(event.target.closest(completionLabel));
});
document.addEventListener('focusout', event => {
  if (event.target.matches('[data-completed]')) hideCompletionTip();
});
document.addEventListener('pointerdown', hideCompletionTip);
document.addEventListener('scroll', hideCompletionTip, true);
window.addEventListener('resize', hideCompletionTip);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') hideCompletionTip();
});

const feedbackDialog = $('#feedback-dialog');
const feedbackForm = $('#feedback-form');
const inbox = $('#feedback-inbox');
const ownerLink = $('#feedback-sign-in');
const inboxButton = $('#feedback-inbox-open');
const online = location.protocol !== 'file:';
const manageOnReturn = online && locationState.searchParams.get('manage') === 'feedback';
const reviewDrafts = new Map();
let ownerRequest;

function renderReviews(code, copy) {
  if (!online) return `<p class="visitor-note">${e(copy.visitorOffline)}</p>`;
  const draft = reviewDrafts.get(code) || '';
  return `<form class="visitor-form" data-review-course="${e(code)}">
    <label for="review-body">${e(copy.reviewBody)}</label>
    <textarea id="review-body" name="body" maxlength="800" rows="3" required aria-describedby="review-note review-count">${e(draft)}</textarea>
    <p class="visitor-note" id="review-note">${e(copy.reviewPublic)}</p>
    <output class="visitor-count" id="review-count" for="review-body">${draft.length} / 800</output>
    <input name="website" tabindex="-1" autocomplete="off" hidden>
    <div class="visitor-actions"><button type="submit" class="primary-button">${e(copy.reviewSend)}</button><span role="status" class="visitor-status"></span></div>
  </form>
  <div class="visitor-list" data-kind="review" data-course="${e(code)}" aria-live="polite"></div>`;
}

function visitorUrl(resource, params = {}) {
  const url = new URL('/api/visitor/' + resource, 'https://cuhksz-sis.shockshore.workers.dev');
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return url;
}

let guestKey='';
try { guestKey=localStorage.getItem('sis-pages-guest')||''; } catch {}
async function visitorRequest(resource, {params, body, retry = true} = {}) {
  const options = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  };
  if (body !== undefined) await viewerIsOwner();
  options.headers ||= {};
  if(guestKey) options.headers['X-SIS-Visitor']=guestKey;
  options.credentials='omit';
  const response = await fetch(visitorUrl(resource, params), {...options, signal:AbortSignal.timeout(5500)});
  if (response.status === 428 && retry) {
    ownerRequest = null;
    return visitorRequest(resource,{params,body,retry:false});
  }
  if (!response.ok) {
    const messages = { 400: 'visitorInvalid', 422: 'visitorSpam', 428: 'visitorCookies', 429: 'visitorLimited' };
    throw new Error(words()[messages[response.status] ?? 'visitorUnavailable']);
  }
  return response.json();
}

function viewerIsOwner() {
  ownerRequest ??= visitorRequest('session').then(result => {
    if(result.visitor){guestKey=result.visitor;try{localStorage.setItem('sis-pages-guest',guestKey)}catch{}}
    return false;
  }).catch(() => {
    ownerRequest = null;
    return false;
  });
  return ownerRequest;
}

async function loadVisitorMessages(node, before) {
  const { kind, course } = node.dataset;
  const reviews = kind === 'review';
  const more = node.querySelector('[data-visitor-more]');
  if (more) more.disabled = true;
  if (!before) node.innerHTML = `<p class="visitor-note" role="status">${e(words().loading)}</p>`;
  try {
    const [result, owner] = await Promise.all([visitorRequest(reviews ? 'reviews' : 'feedback', {params: {course, before}}), viewerIsOwner()]);
    if (!node.isConnected) return;
    const copy = words();
    const markup = result.items.map(item => `<article class="visitor-entry">
      <div class="visitor-entry-header">
        <span>${e(reviews ? copy.visitorAnonymous : item.course_code || copy.feedback)} · ${e(new Date(item.created_at).toLocaleString(locale()))}</span>
        ${owner ? `<button type="button" class="visitor-link" data-visitor-hide="${e(item.id)}">${e(reviews ? copy.visitorRemove : copy.feedbackArchive)}</button>` : ''}
      </div>
      <p>${e(item.body)}</p>
      ${!reviews && item.contact ? `<p class="visitor-note">${e(item.contact)}</p>` : ''}
    </article>`).join('');
    if (!before) node.replaceChildren();
    more?.remove();
    node.insertAdjacentHTML('beforeend', markup || `<p class="visitor-note">${e(reviews ? copy.reviewEmpty : copy.feedbackEmpty)}</p>`);
    if (result.next) node.insertAdjacentHTML('beforeend', `<button type="button" class="plain-button" data-visitor-more="${e(result.next)}">${e(copy.visitorMore)}</button>`);
  } catch {
    if (!before) node.replaceChildren();
    if (more) more.disabled = false;
    node.querySelector('.visitor-load-error')?.remove();
    node.insertAdjacentHTML('beforeend', `<p class="visitor-note visitor-load-error" role="status">${e(words().visitorUnavailable)}</p>`);
  }
}

function updateVisitorCount(form) {
  form.querySelector('.visitor-count').value = form.elements.body.value.length + ' / 800';
}

document.addEventListener('input', event => {
  if (event.target.name !== 'body') return;
  const form = event.target.closest('.visitor-form');
  if (!form) return;
  if (form.dataset.reviewCourse) reviewDrafts.set(form.dataset.reviewCourse, form.elements.body.value);
  updateVisitorCount(form);
});

document.addEventListener('submit', async event => {
  const form = event.target.closest('.visitor-form');
  if (!form) return;
  event.preventDefault();
  const reviewCourse = form.dataset.reviewCourse;
  const body = Object.fromEntries(new FormData(form));
  body.course = reviewCourse || form.dataset.contextCourse || '';
  const submit = form.querySelector('[type=submit]');
  const status = form.querySelector('.visitor-status');
  if (submit.disabled) return;
  submit.disabled = true;
  status.textContent = '';
  try {
    await visitorRequest(reviewCourse ? 'reviews' : 'feedback', {body});
    if (reviewCourse && reviewDrafts.get(reviewCourse) === body.body) reviewDrafts.delete(reviewCourse);
    if (form.elements.body.value === body.body) form.reset();
    if (!reviewCourse) resetDialogHistory(feedbackDialog);
    updateVisitorCount(form);
    status.textContent = words()[reviewCourse ? 'reviewPosted' : 'feedbackSent'];
    const list = reviewCourse ? detail.querySelector('.visitor-list') : inbox.hidden ? null : inbox.querySelector('.visitor-list');
    if (list && (!reviewCourse || list.dataset.course === reviewCourse)) void loadVisitorMessages(list);
  } catch (error) {
    status.textContent = error instanceof TypeError || error.name === 'TimeoutError' ? words().visitorUnavailable : error.message;
  } finally {
    submit.disabled = false;
  }
});

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-visitor-more], [data-visitor-hide]');
  if (!button) return;
  const list = button.closest('.visitor-list');
  if (button.dataset.visitorMore) {
    await loadVisitorMessages(list, button.dataset.visitorMore);
    return;
  }
  button.disabled = true;
  try {
    await visitorRequest('hide/' + list.dataset.kind + '/' + button.dataset.visitorHide, {body: {}});
    await loadVisitorMessages(list);
  } catch {
    button.disabled = false;
    list.querySelector('.visitor-load-error')?.remove();
    list.insertAdjacentHTML('beforeend', `<p class="visitor-note visitor-load-error" role="status">${e(words().visitorUnavailable)}</p>`);
  }
});

async function openFeedback(showInbox = false) {
  const code = workspaceMode === 'explore' && courses.some(course => course.code === selected) ? selected : '';
  feedbackForm.dataset.contextCourse = code;
  const context = $('#feedback-context');
  context.hidden = !code;
  context.textContent = code;
  const returnUrl = new URL(location.href);
  returnUrl.searchParams.set('manage', 'feedback');
  ownerLink.href = 'https://cuhksz-sis.shockshore.workers.dev/admin/login?return_to=' + encodeURIComponent(returnUrl.pathname + returnUrl.search);
  if (!feedbackDialog.open) feedbackDialog.showModal();
  const owner = await viewerIsOwner();
  inboxButton.hidden = !owner;
  ownerLink.hidden = owner;
  if (owner && showInbox) openInbox();
}

function openInbox() {
  inbox.hidden = false;
  void loadVisitorMessages(inbox.querySelector('.visitor-list'));
}

$('#feedback-open').hidden = !online;
$('#feedback-open').addEventListener('click', () => void openFeedback());
$('#feedback-close').addEventListener('click', () => feedbackDialog.close());
inboxButton.addEventListener('click', openInbox);
feedbackDialog.addEventListener('close', () => {
  inbox.hidden = true;
  inbox.querySelector('.visitor-list').replaceChildren();
  if (new URL(location.href).searchParams.get('manage')) {
    const url = new URL(location.href);
    url.searchParams.delete('manage');
    history.replaceState(null, '', url);
  }
});

const mapDialog = $('#map-dialog');
const mapContainer = $('#embedded-map');
let activeMap;
let mapRequest = 0;
async function openSchemeMap(program, rule) {
  const request = ++mapRequest;
  $('#map-heading').textContent = programName(program) + ' · ' + rule.entry_year;
  mapContainer.textContent = words().loading;
  mapDialog.showModal();
  try {
    const graph = await readJson('/api/graphs/' + rule.graphId);
    if (request !== mapRequest || !mapDialog.open) return;
    mapContainer.replaceChildren();
    activeMap = renderSchemeGraph(mapContainer,graph,language,themeColour);
    requestAnimationFrame(() => resetDialogHistory(mapDialog));
  } catch {
    if (request === mapRequest) mapContainer.textContent = words().unavailable;
  }
}
mapDialog.addEventListener('close', () => {
  mapRequest++;
  activeMap?.destroy();
  activeMap = null;
  mapContainer.replaceChildren();
});
mapContainer.addEventListener('scheme-graph-course', event => {
  const course = resolveReferencedCourse(event.detail.code);
  if (!course) return;
  mapDialog.close();
  schemeDialog.close();
  showWorkspace('explore');
  void selectCourse(course.code);
});
$('#settings-open').addEventListener('click', () => $('#theme-settings').showModal());
document.querySelectorAll('[data-close]').forEach(button => {
  button.addEventListener('click', () => button.closest('dialog').close());
});
$('#clear-local').addEventListener('click', () => $('#clear-dialog').showModal());
$('#clear-confirm').addEventListener('click', () => {
  const state = captureAppState();
  collapsedCourses.clear();
  reviewDrafts.clear();
  feedbackForm.reset();
  restoreAppState({...state, planner:cleanPlannerState(null), completed:[], favorites:[], profile:{program_ids:[],entry_year:null},
    search:'', field:'code', match:'fragment', minimum:'', maximum:'', generalKind:'', excludedSubjects:[],
    sort:'codeAsc', teacherSort:'surname', searchDisplay:'courses', visibleLimit:pageSize,
    filters:{conflicts:'hide',completion:'', requirement:'', offering:'offered'},
    feature:{...state.feature, eligibility:[]}, filterHistory:false, selectedTerm:'', termOrder:'newest'});
  try {
    for (const key of [profileKey,completedKey,favoritesKey,plannerStorageKey,welcomeKey]) localStorage.removeItem(key);
  } catch { /* Storage is disabled in this browser. */ }
  $('#clear-dialog').close();
  $('#theme-settings').close();
  recordAction();
});

// A native modal makes its siblings inert. Keep the actual history controls
// inside the top dialog, promoted above its scroll area with a manual popover.
const historyControls = $('.footer-tools .history-actions');
const modalStack = [];
// Each open dialog owns its undo stack. Drafts are discarded on close.
const dialogHistories = new WeakMap();
function topDialog() {
  return modalStack.findLast(dialog => dialog.open);
}

function dialogSnapshot(dialog) {
  switch (dialog.id) {
    case 'scheme-dialog':
      return {programs: [...(profile?.program_ids || [])], plans: profile?.streams||{}, stream: dialog.querySelector('.scheme-stream select')?.value || '', completed: [...completed]};
    case 'profile-dialog':
      return profileDraft();
    case 'year-dialog': return cohortSelect.value;
    case 'theme-settings': return themeColour;
    case 'map-dialog': return activeMap?.snapshot() ?? null;
    case 'zoom-dialog':
      return {language, fields: [...currentPlannerState().fields], pictureZoom, pictureX, pictureY};
    case 'feedback-dialog':
      return {body:feedbackForm.elements.body.value, contact:feedbackForm.elements.contact.value, inbox:!inbox.hidden};
    case 'transcript-dialog':
      return [...dialog.querySelectorAll('[data-import-code]')].map(button => button.getAttribute('aria-pressed') === 'true');
    default: return null;
  }
}

function resetDialogHistory(dialog) {
  if (dialog.open) dialogHistories.set(dialog, {undo:[], redo:[], current:dialogSnapshot(dialog)});
  updateHistoryButtons();
}

function rememberDialog(dialog, group = '') {
  const stack = dialogHistories.get(dialog);
  if (!stack || stack.restoring || !dialog.open) return;
  const next = dialogSnapshot(dialog);
  if (JSON.stringify(next) === JSON.stringify(stack.current)) return;
  if (!group || stack.group !== group || performance.now() - stack.time > 450) {
    stack.undo.push(stack.current);
    if (stack.undo.length > 100) stack.undo.shift();
  }
  stack.time = performance.now();
  stack.group = group;
  stack.current = next;
  stack.redo.length = 0;
  updateHistoryButtons();
}

function restoreDialog(dialog, state) {
  switch (dialog.id) {
    case 'scheme-dialog': {
      if (JSON.stringify(state.programs) !== JSON.stringify(profile?.program_ids || [])) {
        saveProfile({program_ids:[...state.programs],streams:state.plans});
        syncProgramAction();
      }
      const select = dialog.querySelector('.scheme-stream select');
      if (select && select.value !== state.stream) {
        select.value = state.stream;
        select.dispatchEvent(new Event('change'));
      }
      completed.clear();
      for (const code of state.completed) completed.add(code);
      writeLocal(completedKey, state.completed);
      syncSchemeCompletion();
      renderMyCourses();
      renderList();
      renderDetail();
      break;
    }
    case 'profile-dialog':
      for (const input of programSelect.querySelectorAll('input')) input.checked = state.ids.includes(input.value);
      programSelect.querySelectorAll('select').forEach((select,i)=>{select.value=state.choices[i]||'';});
      syncChoices(programSelect);
      break;
    case 'year-dialog': cohortSelect.value = state; break;
    case 'theme-settings':
      applyColour(state);
      writeLocal(themeKey, state);
      break;
    case 'map-dialog': activeMap?.restore(state); break;
    case 'zoom-dialog':
      language = state.language;
      currentPlannerState().fields = [...state.fields];
      writeLocal(plannerStorageKey, currentPlannerState());
      pictureZoom = state.pictureZoom;
      pictureX = state.pictureX;
      pictureY = state.pictureY;
      applyLanguage();
      break;
    case 'feedback-dialog':
      feedbackForm.elements.body.value = state.body;
      feedbackForm.elements.contact.value = state.contact;
      updateVisitorCount(feedbackForm);
      inbox.hidden = !state.inbox;
      break;
    case 'transcript-dialog':
      dialog.querySelectorAll('[data-import-code]').forEach((button,index) => {
        button.setAttribute('aria-pressed',String(state[index]));
        button.textContent = state[index] ? words().pdfExclude : words().pdfInclude;
      });
      updateTranscriptCount();
      break;
  }
}

function stepDialog(dialog, direction) {
  const stack = dialogHistories.get(dialog);
  if (!stack?.[direction].length) return;
  stack[direction === 'undo' ? 'redo' : 'undo'].push(stack.current);
  stack.current = stack[direction].pop();
  stack.group = '';
  stack.restoring = true;
  try { restoreDialog(dialog,stack.current); }
  finally { stack.restoring = false; }
  updateHistoryButtons();
}

function trackDialogEvent(event) {
  const dialog = topDialog();
  if (!dialog || !dialog.contains(event.target) || historyControls.contains(event.target)) return;
  const group = event.type === 'wheel' ? 'wheel' : event.target.matches('textarea,input:not([type=checkbox])') ? event.target.id || 'typing' : '';
  setTimeout(() => rememberDialog(dialog, group), 0);
}
for (const type of ['input','change','click','pointerup','wheel','keyup','toggle']) {
  document.addEventListener(type,trackDialogEvent,{capture:true,passive:true});
}

function placeHistory() {
  const parent = modalStack.at(-1) || $('.footer-tools');
  if (historyControls.parentElement === parent) return;
  if (historyControls.matches(':popover-open')) historyControls.hidePopover();
  historyControls.removeAttribute('popover');
  parent.append(historyControls);
  if (modalStack.length) {
    historyControls.setAttribute('popover','manual');
    historyControls.showPopover();
  }
}
const modalObserver = new MutationObserver(records => {
  for (const {target} of records) {
    const index = modalStack.indexOf(target);
    if (index !== -1) modalStack.splice(index,1);
    if (target.open) {
      modalStack.push(target);
      resetDialogHistory(target);
    } else {
      dialogHistories.delete(target);
    }
  }
  placeHistory();
  if (!topDialog()) recordAction();
  updateHistoryButtons();
});
for (const dialog of document.querySelectorAll('dialog')) {
  modalObserver.observe(dialog,{attributes:true,attributeFilter:['open']});
  if (dialog.open) modalStack.push(dialog);
}
placeHistory();

setMobilePane('explore',selected || selectedInstructor ? 'detail' : 'catalogue');
showWorkspace(workspaceMode);
applyLanguage();
if (manageOnReturn) void openFeedback(true);
else if (!profile && !readLocal(welcomeKey, false) && !completed.size && !favorites.size) showWelcomeStep(0);
const catalogRequest = readJson(online ? '/api/search' : '/api/catalog').then(async (archive) => {
  courses = archive.courses;
  indexCourses();
  buildSubjects();
  membershipCache.clear();
  instructors = archive.instructors ?? [];
  indexInstructors();
  selectedInstructor = instructorRecord(selectedInstructor)?.id || '';
  renderMyCourses();
  selected = resolveReferencedCourse(selected)?.code ?? '';
  updateAddress();
  search.disabled = false;
  sort.disabled = false;
  renderList();
  if (selectedInstructor) await loadInstructor(selectedInstructor);
  else await loadCourse();
}).catch(() => { catalogError = true; renderList(); renderDetail(); });
const programsRequest = readJson(online ? '/api/program-index' : '/api/programs').then((data) => {
  programs = (data.programs ?? []).filter(program => program.id !== 'registry-263');
  programError = false;
  membershipCache.clear();
  renderPrograms();
  resetDialogHistory(profileDialog);
  renderProfile();
  renderList();
  renderDetail();
}).catch(() => { programError = true; renderProfile(); renderPrograms(); });
lastState = captureAppState();
Promise.all([catalogRequest, programsRequest]).then(() => {
  if (!undoStates.length && !redoStates.length) lastState = captureAppState();
});

const transcriptDialog = $('#transcript-dialog');
const transcriptFile = $('#transcript-file');
const transcriptList = $('#transcript-list');
const transcriptStatus = $('#transcript-status');
const transcriptConfirm = $('#transcript-confirm');
let stopReading = null;

function resetTranscript() {
  stopReading?.();
  transcriptList.replaceChildren();
  transcriptStatus.textContent = '';
  transcriptFile.value = '';
  transcriptConfirm.disabled = true;
  resetDialogHistory(transcriptDialog);
}

function updateTranscriptCount() {
  const count = transcriptList.querySelectorAll('[aria-pressed=true]').length;
  transcriptStatus.textContent = words().pdfCheck(count, transcriptList.childElementCount);
  transcriptConfirm.disabled = count === 0;
}

function showRecognizedCourses(rows) {
  const copy = words();
  const seen = new Set();
  for (const [rawCode, title] of rows) {
    const code = resolveReferencedCourse(rawCode)?.code || rawCode;
    if (seen.has(code)) continue;
    seen.add(code);
    const row = document.createElement('div');
    row.className = 'transcript-row';
    row.innerHTML = `<div><strong>${e(rawCode)}${rawCode !== code ? ' → ' + e(code) : ''}</strong>
      ${completed.has(code) ? `<small>${e(copy.pdfExisting)}</small>` : ''}
      <div>${e(title)}</div></div>
      <button type="button" data-import-code="${e(code)}" aria-pressed="true">${e(copy.pdfExclude)}</button>`;
    transcriptList.append(row);
  }
  transcriptList.scrollTop = 0;
  resetDialogHistory(transcriptDialog);
  updateTranscriptCount();
}

function transcriptError(reason) {
  const messages = {
    size:['文件超过 30 MB，请选择较小的 PDF。','Choose a PDF up to 30 MB.'],
    pages:['PDF 超过 100 页。','The PDF exceeds 100 pages.'],
    password:['PDF 需要密码，请选择无需密码的原件。','Choose a PDF that does not need a password.'],
    invalid:['文件不是有效的 PDF，请重新下载。','Invalid PDF. Download it again.'],
    text:['未读到文字层，暂不支持图片扫描件。请使用教务系统下载的原始 PDF。','No readable text. Use the original PDF, not an image scan.'],
    excluded:['识别出的课程均为 F 或 W，无可导入课程。','All recognized courses have F or W grades.'],
    layout:['已读到文字，但未匹配课程行。请使用教务系统原始 PDF，避免打印转存。','Text found but no course rows matched. Use the original SIS PDF.'],
    worker:['本机解析器未能启动，请检查网络并刷新页面后重试。','Could not start the local reader. Check the connection and reload.'],
    browser:['本机 PDF 解析器遇到兼容性错误，请更新浏览器后重试。','PDF compatibility error. Update your browser and retry.'],
    timeout:['本机解析超过 45 秒，请重试。','Local parsing timed out after 45 seconds. Please retry.'],
    read:['本机读取 PDF 失败，请重新下载原件后重试。','Could not read this PDF locally. Download the original again.']
  };
  return (messages[reason] || messages.read)[language === 'zh' ? 0 : 1];
}

function readTranscript(file) {
  resetTranscript();
  const copy = words();
  if (!file || file.size > 30 * 1024 * 1024) {
    transcriptStatus.textContent = transcriptError('size');
    return;
  }
  transcriptStatus.textContent = copy.pdfBusy;
  let parserUrl;
  let worker;
  let timer;
  const cancel = stopReading = () => {
    clearTimeout(timer);
    worker?.terminate();
    if (parserUrl) URL.revokeObjectURL(parserUrl);
    stopReading = null;
  };
  const finish = (rows, reason) => {
    if (stopReading !== cancel) return;
    cancel();
    if (rows?.length) showRecognizedCourses(rows);
    else transcriptStatus.textContent = transcriptError(reason);
  };
  try {
    if (typeof transcriptParser !== 'undefined') {
      const script = Uint8Array.from(atob(transcriptParser), ch => ch.charCodeAt(0));
      parserUrl = URL.createObjectURL(new Blob([script], {type:'text/javascript'}));
    }
    worker = new Worker(parserUrl || './v/' + archiveVersion + '/transcript-worker.js');
    worker.onmessage = event => {
      if (Object.prototype.hasOwnProperty.call(event.data, 'courses')) finish(event.data.courses, event.data.reason);
    };
    worker.onerror = () => finish(null, "worker");
    timer = setTimeout(() => finish(null, "timeout"), 45000);
    worker.postMessage({file});
  } catch {
    finish(null, "worker");
  }
}

$('#transcript-open').addEventListener('click', () => {
  resetTranscript();
  transcriptDialog.showModal();
});
$('#transcript-select').addEventListener('click', () => transcriptFile.click());
transcriptFile.addEventListener('change', () => {
  if (transcriptFile.files.length) readTranscript(transcriptFile.files[0]);
});
for (const button of [$('#transcript-close'), $('#transcript-cancel')]) {
  button.addEventListener('click', () => transcriptDialog.close());
}
transcriptDialog.addEventListener('close', resetTranscript);
window.addEventListener('pagehide', resetTranscript);
transcriptList.addEventListener('click', event => {
  const button = event.target.closest('[data-import-code]');
  if (!button) return;
  const selected = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(selected));
  button.textContent = selected ? words().pdfExclude : words().pdfInclude;
  updateTranscriptCount();
});
transcriptConfirm.addEventListener('click', () => {
  const additions = new Set();
  for (const button of transcriptList.querySelectorAll('[aria-pressed=true]')) {
    if (!completed.has(button.dataset.importCode)) additions.add(button.dataset.importCode);
  }
  try {
    localStorage.setItem(completedKey, JSON.stringify([...completed, ...additions]));
  } catch {
    transcriptStatus.textContent = words().pdfSaveError;
    return;
  }
  for (const code of additions) completed.add(code);
  renderList();
  renderDetail();
  renderMyCourses();
  recordAction();
  transcriptDialog.close();
  const trigger = $('#transcript-open');
  trigger.textContent = words().pdfDone(additions.size);
  setTimeout(() => { trigger.textContent = words().importPdf; }, 3000);
});
