
(() => {
  const data = JSON.parse(document.getElementById('network-data').textContent);
  const sizeSelect = document.getElementById('size-select');
  const colorSelect = document.getElementById('color-select');
  const viewTitle = document.getElementById('view-title');
  const legendBox = document.getElementById('legend');
  const infoBox = document.getElementById('selected-info');

  const PALETTE = ['#4e79a7','#f28e2b','#e15759','#76b7b2','#59a14f','#edc948','#b07aa1','#ff9da7','#9c755f','#8cd17d'];
  const DEFAULT_COLOR = '#4d91c5', OTHER_COLOR = '#b8c2cc', MISSING_COLOR = '#e3e7ec';
  const GRADIENT = [[219, 233, 246], [8, 81, 156]];
  const OTHER = '其他', MISSING = '（無資料）';
  const MIN_SIZE = 14, MAX_SIZE = 48;
  const NODE_GAP = 6;

  const fmt = v => (v === null || v === undefined) ? '—'
    : (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : String(v));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  // ── 依資料產生選單 ──
  function fillSelect(select, options, selected) {
    select.replaceChildren(...options.map(([value, text]) => {
      const o = el('option', null, text); o.value = value; o.selected = value === selected; return o;
    }));
  }
  fillSelect(sizeSelect, [['', '（固定大小）'], ...data.numericColumns.map(c => [c, c])], data.defaultSize || '');
  // 預設選取第一個分群演算法（若無則不上色）
  const defaultColor = data.colorColumns.length ? data.colorColumns[0] : '';
  fillSelect(colorSelect, [['', '（不上色）'], ...data.colorColumns.map(c => [c, c === 'family' ? '家族勢力' : c])], defaultColor);

  // ── 大小與顏色的對應 ──
  function range(column) {
    const vs = data.nodes.map(n => n.values[column]).filter(v => v !== null);
    return vs.length ? [Math.min(...vs), Math.max(...vs)] : [0, 0];
  }
  const scale = (v, [low, high]) => v === null ? null : (high === low ? 0.5 : (v - low) / (high - low));
  const mix = t => 'rgb(' + GRADIENT[0].map((a, i) => Math.round(a + (GRADIENT[1][i] - a) * t)).join(',') + ')';

  function sizeFunction(column) {
    if (!column) return () => 20;
    const r = range(column);
    return node => { const t = scale(node.values[column], r); return t === null ? 8 : MIN_SIZE + t * (MAX_SIZE - MIN_SIZE); };
  }

  // ── 節點不重疊（支援分群感知：不同群之間的排斥間距更大） ──
  function spreadNodes(points, groups = null) {
    const sameGroupDist = MAX_SIZE * 1.4 + NODE_GAP;
    const diffGroupDist = MAX_SIZE * 2.8 + NODE_GAP * 4;
    for (let round = 0; round < 500; round++) {
      let moved = false;
      for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
          let dx = points[j].x - points[i].x, dy = points[j].y - points[i].y;
          let distance = Math.hypot(dx, dy);
          const minDistance = (groups && groups[i] !== groups[j]) ? diffGroupDist : sameGroupDist;
          if (distance >= minDistance) continue;
          if (distance < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); distance = 1; }
          const push = (minDistance - distance) / 2 + 0.5;
          const ux = dx / distance, uy = dy / distance;
          points[i].x -= ux * push; points[i].y -= uy * push;
          points[j].x += ux * push; points[j].y += uy * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return points;
  }

  // ── 【功能 3】依選擇的分群演算法自動計算各群重心並重新排版 ──
  function computeClusterPositions(colorColumn) {
    // 未選取分群（「不上色」）時，使用原始 Kamada-Kawai 座標並推開重疊
    if (!colorColumn || !data.categoryOrder[colorColumn]) {
      return spreadNodes(data.nodes.map(n => ({ x: n.x, y: n.y })));
    }

    const groups = data.nodes.map(n => n.values[colorColumn] || MISSING);
    const categories = data.categoryOrder[colorColumn];
    const k = categories.length;

    // 依群數動態調整群島大圓半徑，群數越多半徑越大，確保留白充足
    const ringRadius = k <= 1 ? 0 : Math.max(420, k * 115);

    // 1. 將各群目標中心均勻安排在圓周上（若只有 2 群則左右對稱排開）
    const targetCenters = {};
    categories.forEach((cat, idx) => {
      const angle = k === 2 ? (idx * Math.PI) : (-Math.PI / 2 + (2 * Math.PI * idx) / k);
      targetCenters[cat] = {
        x: Math.cos(angle) * ringRadius,
        y: Math.sin(angle) * ringRadius
      };
    });

    // 2. 計算各群節點在原始拓撲中的重心，保留群內相對位置並往目標群中心聚攏
    const rawSums = {};
    data.nodes.forEach((n, i) => {
      const g = groups[i];
      if (!rawSums[g]) rawSums[g] = { x: 0, y: 0, count: 0 };
      rawSums[g].x += n.x;
      rawSums[g].y += n.y;
      rawSums[g].count += 1;
    });

    const points = data.nodes.map((n, i) => {
      const g = groups[i];
      const tc = targetCenters[g] || { x: 0, y: 0 };
      const rc = rawSums[g];
      const avgX = rc.x / rc.count;
      const avgY = rc.y / rc.count;
      // 適度收斂群內散布半徑（0.45），讓同一群更緊密成團
      const localX = (n.x - avgX) * 0.45;
      const localY = (n.y - avgY) * 0.45;
      return { x: tc.x + localX, y: tc.y + localY };
    });

    // 3. 執行分群感知防重疊（同群緊湊、異群拉開間距）
    return spreadNodes(points, groups);
  }

  function categoryColors(column) {
    if (column === 'family') return {'岐山溫氏':'#ff9999','蘭陵金氏':'#e9d96b','姑蘇藍氏':'#a9c9ed','雲夢江氏':'#e4b0eb','清河聶氏':'#a4dfb0','清修散人':'#d5eab4','其他':'#c9cdd3'};
    const colors = {}; let i = 0;
    data.categoryOrder[column].forEach(c => {
      colors[c] = c === OTHER ? OTHER_COLOR : c === MISSING ? MISSING_COLOR : PALETTE[i++ % PALETTE.length];
    });
    return colors;
  }

  function colorFunction(column) {
    if (!column) return () => DEFAULT_COLOR;
    if (data.categoryOrder[column]) { const colors = categoryColors(column); return node => colors[node.values[column]] || MISSING_COLOR; }
    const r = range(column);
    return node => { const t = scale(node.values[column], r); return t === null ? MISSING_COLOR : mix(t); };
  }

  // ── 圖例 ──
  function renderLegend(sizeColumn, colorColumn) {
    const parts = [];
    if (sizeColumn) {
      const [low, high] = range(sizeColumn);
      const row = el('div', 'legend-row');
      row.append(el('span', 'dot-small'), el('span', null, fmt(low)), el('span', 'dot-large'), el('span', null, fmt(high)));
      parts.push(el('div', 'legend-title', '大小：' + sizeColumn), row);
    }
    if (colorColumn) {
      parts.push(el('div', 'legend-title', '顏色：' + colorColumn));
      if (data.categoryOrder[colorColumn]) {
        const colors = categoryColors(colorColumn);
        data.categoryOrder[colorColumn].forEach(c => {
          const row = el('div', 'legend-row'); const sw = el('span', 'swatch'); sw.style.background = colors[c];
          row.append(sw, el('span', null, c)); parts.push(row);
        });
      } else {
        const [low, high] = range(colorColumn); const r = el('div', 'range');
        r.append(el('span', null, fmt(low)), el('span', null, fmt(high)));
        parts.push(el('div', 'gradient'), r);
      }
    }
    legendBox.replaceChildren(...parts);
  }

  // ── 節點資訊：列出這個節點在結果表裡的所有欄位 ──
  function tooltip(node, sizeColumn, colorColumn) {
    const lines = [node.label];
    [sizeColumn, colorColumn].filter((c, i, a) => c && a.indexOf(c) === i).forEach(c => lines.push(c + '：' + fmt(node.values[c])));
    const div = el('div', null, lines.join('\n')); div.style.whiteSpace = 'pre-line'; return div;
  }

  function displaySelection(nodeId) {
    const node = data.nodes.find(n => n.id === nodeId);
    if (!node) { infoBox.textContent = '點選節點可以查看它的所有資料。'; return; }
    infoBox.replaceChildren(el('strong', null, node.label),
      ...Object.entries(node.values).map(([k, v]) => el('div', null, (k === 'family' ? '家族勢力' : k) + '：' + fmt(v))), el('strong', null, '人物關係'), ...data.edges.filter(e => e.from === nodeId || e.to === nodeId).map(e => el('div', null, (data.nodes.find(n => n.id === (e.from === nodeId ? e.to : e.from))?.label || '') + '：' + e.label)));
  }

  // ── 【功能 2】Ego-network 過濾：點擊節點時只保留自己、鄰居與相連的邊 ──
  function filterEgoNetwork(selectedId) {
    if (!selectedId) {
      // 未選取任何節點時，全部顯示
      nodes.update(data.nodes.map(n => ({ id: n.id, hidden: !visibleIds.has(n.id) })));
      edges.update(data.edges.map(e => ({ id: e.id, hidden: !visibleEdgeIds.has(e.id) })));
      return;
    }

    // 找出所有與 selectedId 直接相連的鄰居節點
    const egoNodeIds = new Set([selectedId]);
    data.edges.forEach(e => {
      if (e.from === selectedId) egoNodeIds.add(e.to);
      if (e.to === selectedId) egoNodeIds.add(e.from);
    });

    // 只顯示 Ego-network 內的節點，其餘隱藏
    nodes.update(data.nodes.map(n => ({
      id: n.id,
      hidden: !egoNodeIds.has(n.id) || !visibleIds.has(n.id)
    })));

    // 只顯示兩端都在 Ego-network 內的邊（包含中心點與鄰居之間、以及鄰居彼此之間的連線）
    edges.update(data.edges.map(e => ({
      id: e.id,
      hidden: !visibleEdgeIds.has(e.id) || !(egoNodeIds.has(e.from) && egoNodeIds.has(e.to))
    })));
  }

  let currentLayoutColor = undefined;
  const initialPositions = computeClusterPositions(defaultColor);
  currentLayoutColor = defaultColor;

  const nodes = new vis.DataSet(data.nodes.map((n, i) => ({
    id: n.id, label: n.label, x: initialPositions[i].x, y: initialPositions[i].y, hidden: false
  })));
  const edges = new vis.DataSet(data.edges.map(e => ({ ...e, hidden: false })));
  const network = new vis.Network(document.getElementById('network'), { nodes, edges }, {
    autoResize: true,
    physics: false,
    interaction: { dragNodes:true, dragView:true, zoomView:true, hover:true },
    nodes: { shape:'dot', borderWidth:1.5, font:{ size:15, color:'#263445' } },
    edges: { font:{size:13, align:'middle', color:'#333333', strokeWidth:3, strokeColor:'#ffffff'}, color:{color:'#b6c4d2',highlight:'#7297b7'}, width:1.4, smooth:false, arrows: { to: { enabled: data.directed } } }
  });

  function refresh() {
    const sizeColumn = sizeSelect.value, colorColumn = colorSelect.value;
    const sizeOf = sizeFunction(sizeColumn), colorOf = colorFunction(colorColumn);
    const layoutChanged = (colorColumn !== currentLayoutColor);
    const positions = layoutChanged ? computeClusterPositions(colorColumn) : null;

    nodes.update(data.nodes.map((n, i) => {
      const c = colorOf(n);
      const updateObj = {
        id: n.id,
        size: sizeOf(n),
        title: tooltip(n, sizeColumn, colorColumn),
        color: { background: c, border: '#5b6b7c', highlight: { background: '#dd9858', border: '#af6826' }, hover: { background: c, border: '#263445' } }
      };
      if (positions) {
        updateObj.x = positions[i].x;
        updateObj.y = positions[i].y;
      }
      return updateObj;
    }));

    if (layoutChanged) {
      currentLayoutColor = colorColumn;
      network.fit({ animation: { duration: 400, easingFunction: 'easeInOutQuad' } });
    }

    viewTitle.textContent = '大小：' + (sizeColumn || '固定') + '｜顏色：' + (colorColumn || '不上色');
    renderLegend(sizeColumn, colorColumn);
  }

  sizeSelect.addEventListener('change', refresh);
  colorSelect.addEventListener('change', refresh);

  network.on('selectNode', params => {
    const selectedId = params.nodes[0];
    displaySelection(selectedId);
    filterEgoNetwork(selectedId);
  });

  network.on('deselectNode', () => {
    displaySelection(null);
    filterEgoNetwork(null);
  });

  const search = document.getElementById('person-search');
  const list = document.getElementById('person-list');
  data.nodes.forEach(n => { const o = document.createElement('option'); o.value = n.label; list.append(o); });
  document.getElementById('find-person').onclick = () => {
    const n = data.nodes.find(n => n.label === search.value.trim()) || data.nodes.find(n => search.value.trim() && n.label.includes(search.value.trim()));
    if (!n) { infoBox.textContent = '找不到人物'; return; }
    if (nodes.get(n.id).hidden) { infoBox.textContent = '人物目前被隱藏，請先重設過濾或點擊空白處。'; return; }
    network.selectNodes([n.id]); displaySelection(n.id); filterEgoNetwork(n.id); network.focus(n.id,{scale:1,animation:true});
  };
  document.getElementById('show-relations').onchange = ev => edges.update(data.edges.map(e => ({id:e.id,label:ev.target.checked ? e.label : ''})));
  refresh();


  // 取得控制面板元件
  const $ = id => document.getElementById(id);

  const degreeInput = $('min-degree');
  const weightInput = $('min-weight');
  const isolateInput = $('remove-isolates');

  // 保存網站載入時的完整資料
  const allNodes = data.nodes.slice();
  const allEdges = data.edges.slice();

  let visibleEdgeIds = new Set(allEdges.map(e => e.id));
  let visibleIds = new Set(
      allNodes.map(n => n.id)
  );

  // =====================================
  // 即時過濾
  // =====================================

  function applyFilter() {

      const minDegree = Number(degreeInput.value);

      const minWeight =
          weightInput.value.trim() === ''
          ? -Infinity
          : Number(weightInput.value);

      if (!Number.isInteger(minDegree)
          || minDegree < 0
          || Number.isNaN(minWeight)) {

          $('filter-message').textContent =
              '請輸入有效的連接數及權重。';

          return;
      }

      // ① 先過濾節點
      let keptNodes = allNodes.filter(n =>
          n.originalDegree >= minDegree
      );

      let keptIds = new Set(
          keptNodes.map(n => n.id)
      );

      // ② 再過濾邊
      let keptEdges = allEdges.filter(e =>
          keptIds.has(e.from)
          && keptIds.has(e.to)
          && e.weight >= minWeight
      );

      // ③ 移除孤立節點
      if (isolateInput.checked) {

          const connectedIds = new Set();

          keptEdges.forEach(e => {
              connectedIds.add(e.from);
              connectedIds.add(e.to);
          });

          keptNodes = keptNodes.filter(n =>
              connectedIds.has(n.id)
          );

          keptIds = new Set(
              keptNodes.map(n => n.id)
          );
      }

      visibleIds = keptIds;

      const keptEdgeIds = new Set(
          keptEdges.map(e => e.id)
      );

      visibleEdgeIds = keptEdgeIds;

      // 隱藏不符合條件的節點
      nodes.update(allNodes.map(n => ({
          id: n.id,
          hidden: !keptIds.has(n.id)
      })));

      // 隱藏不符合條件的邊
      edges.update(allEdges.map(e => ({
          id: e.id,
          hidden: !keptEdgeIds.has(e.id)
      })));

      // 更新統計資料
      $('live-node-count').textContent =
          keptNodes.length;

      $('live-edge-count').textContent =
          keptEdges.length;

      $('filter-message').textContent =
          '已移除 '
          + (allNodes.length - keptNodes.length)
          + ' 個節點、'
          + (allEdges.length - keptEdges.length)
          + ' 條邊。';

      network.unselectAll();
      displaySelection(null);

      if (keptNodes.length > 0) {
          network.fit({
              nodes: keptNodes.map(n => n.id),
              animation: true
          });
      }
  }

  // 重設過濾
  function resetFilter() {

      degreeInput.value = 0;
      weightInput.value = '';
      isolateInput.checked = false;

      applyFilter();

      $('filter-message').textContent =
          '已恢復網站初始網絡。';
  }

  $('apply-filter').addEventListener(
      'click', applyFilter
  );

  $('reset-filter').addEventListener(
      'click', resetFilter
  );


  // =====================================
  // 自訂節點顏色
  // =====================================

  function updateNodeAppearance() {

      // 恢復原本的中心性或分群配色
      refresh();

      if ($('custom-node-color').checked) {

          const customColor =
              $('node-color').value;

          nodes.update(allNodes.map(n => ({
              id: n.id,
              color: {
                  background: customColor,
                  border: '#64748b',
                  highlight: {
                      background: '#fbbf24',
                      border: '#d97706'
                  },
                  hover: {
                      background: customColor,
                      border: '#334155'
                  }
              }
          })));

          legendBox.replaceChildren(
              el('div', 'legend-title',
                 '目前使用統一節點顏色')
          );
      }

      // 保留目前的過濾狀態
      nodes.update(allNodes.map(n => ({
          id: n.id,
          hidden: !visibleIds.has(n.id)
      })));
  }

  $('node-color').addEventListener(
      'input', () => {
          $('custom-node-color').checked = true;
          updateNodeAppearance();
      }
  );

  $('custom-node-color').addEventListener(
      'change', updateNodeAppearance
  );

  sizeSelect.addEventListener(
      'change', updateNodeAppearance
  );

  colorSelect.addEventListener(
      'change', () => {
          $('custom-node-color').checked = false;
          updateNodeAppearance();
      }
  );


  // =====================================
  // 自訂邊的顏色、粗細及透明度
  // =====================================

  function updateEdgeAppearance() {

      const edgeColor = $('edge-color').value;
      const edgeWidth = Number($('edge-width').value);
      const opacity = Number($('edge-opacity').value);

      network.setOptions({
          edges: {
              color: {
                  color: edgeColor,
                  highlight: edgeColor,
                  hover: edgeColor,
                  opacity: opacity,
                  inherit: false
              },
              width: edgeWidth
          }
      });

      $('width-value').textContent =
          edgeWidth.toFixed(1);

      $('opacity-value').textContent =
          Math.round(opacity * 100) + '%';
  }

  ['edge-color', 'edge-width', 'edge-opacity']
      .forEach(id => {
          $(id).addEventListener(
              'input', updateEdgeAppearance
          );
      });


  // =====================================
  // 網站主題切換
  // =====================================

  function updateTheme() {

      const theme = $('theme-select').value;

      document.body.dataset.theme = theme;

      network.setOptions({
          nodes: {
              font: {
                  color: theme === 'dark'
                      ? '#e5e7eb'
                      : '#263445'
              }
          }
      });
  }

  $('theme-select').addEventListener(
      'change', updateTheme
  );

  updateTheme();
  updateEdgeAppearance();

})();
