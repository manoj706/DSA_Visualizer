/* ================================================================
   Dijkstra's Shortest Path — scripts/dijkstra.js
   Self-contained IIFE; reads/writes only elements inside
   #sectionDijkstra so it never conflicts with other visualizers.
   ================================================================ */

(function () {

    // ── Graph definition ─────────────────────────────────────────
    const NODES = [
        { id: 0, x: 270, y: 60  },
        { id: 1, x: 100, y: 175 },
        { id: 2, x: 430, y: 175 },
        { id: 3, x: 40,  y: 320 },
        { id: 4, x: 195, y: 320 },
        { id: 5, x: 345, y: 320 },
        { id: 6, x: 490, y: 320 },
        { id: 7, x: 115, y: 455 },
        { id: 8, x: 315, y: 455 },
        { id: 9, x: 205, y: 200 },
    ];

    // [nodeA, nodeB, weight]
    const EDGES = [
        [0, 1, 4], [0, 2, 2], [0, 9, 7],
        [1, 3, 5], [1, 4, 1], [1, 9, 3],
        [2, 5, 8], [2, 6, 6],
        [3, 7, 2],
        [4, 7, 3], [4, 8, 6],
        [5, 8, 1], [5, 6, 2],
        [9, 4, 4],
    ];

    // Build adjacency list  {nodeId: [{n, w}, …]}
    const adj = {};
    NODES.forEach(n => (adj[n.id] = []));
    EDGES.forEach(([a, b, w]) => {
        adj[a].push({ n: b, w });
        adj[b].push({ n: a, w });
    });

    const INF = Infinity;

    // ── Node-state enum ──────────────────────────────────────────
    const S = { UNVISITED: 'unvisited', QUEUED: 'queued', CURRENT: 'current', VISITED: 'visited', PATH: 'path' };

    // ── DOM refs (all scoped to #sectionDijkstra) ────────────────
    const section   = document.getElementById('sectionDijkstra');
    if (!section) return;                       // guard: section not in DOM yet

    const svg       = section.querySelector('#dijkSvg');
    const logEl     = section.querySelector('#dijkLog');
    const pqEl      = section.querySelector('#dijkPQ');
    const visEl     = section.querySelector('#dijkVisited');
    const runBtn    = section.querySelector('#dijkRunBtn');
    const stepBtn   = section.querySelector('#dijkStepBtn');
    const resetBtn  = section.querySelector('#dijkResetBtn');
    const pathBtn   = section.querySelector('#dijkPathBtn');
    const srcInput  = section.querySelector('#dijkSrc');
    const speedSel  = section.querySelector('#dijkSpeed');

    // Pseudocode line spans  dkLine1 … dkLine12
    const codeLines = {};
    for (let i = 1; i <= 12; i++) codeLines[i] = section.querySelector(`#dkLine${i}`);

    // ── Runtime state ────────────────────────────────────────────
    let nodeStates  = {};       // {id → S.*}
    let dist        = {};       // {id → number}
    let prev        = {};       // {id → id | null}
    let pq          = [];       // [{node, d}] — kept sorted by d
    let visited     = [];       // ordered visit list
    let relaxEdge   = null;     // [u, v] | null  — edge being tested right now
    let showPath    = false;    // whether to paint the shortest-path tree
    let isDone      = false;

    let gen         = null;     // generator
    let timer       = null;
    let running     = false;

    // ── Priority queue helpers ───────────────────────────────────
    function pqPush(node, d) {
        pq.push({ node, d });
        pq.sort((a, b) => a.d - b.d);
    }
    function pqPop() { return pq.shift(); }

    // ── Pseudocode highlight ─────────────────────────────────────
    function hl(n) {
        for (let i = 1; i <= 12; i++) {
            const el = codeLines[i];
            if (!el) continue;
            const on = i === n;
            el.style.background      = on ? 'rgba(88,166,255,0.18)' : 'transparent';
            el.style.borderLeft      = on ? '3px solid var(--accent-blue, #58a6ff)' : '3px solid transparent';
            el.style.color           = on ? 'var(--text-primary)' : '';
            el.style.display         = 'block';
            el.style.paddingLeft     = '6px';
            el.style.borderRadius    = '3px';
            el.style.transition      = 'background 0.15s';
        }
    }

    // ── Logging ──────────────────────────────────────────────────
    function log(msg, type = 'info') {
        const classMap = {
            info:  'log-info',
            hit:   'log-hit',
            relax: 'log-relax',
            done:  'log-done',
            warn:  'log-warn',
            error: 'log-error',
        };
        const div = document.createElement('div');
        div.className = classMap[type] ?? 'log-info';
        div.textContent = `[${visited.length}] ${msg}`;
        logEl.prepend(div);
        if (logEl.children.length > 120) logEl.removeChild(logEl.lastChild);
    }

    // ── Info-panel update ────────────────────────────────────────
    function updatePanels() {
        // Priority queue
        pqEl.innerHTML = '';
        if (pq.length === 0) {
            pqEl.innerHTML = '<span class="bfs-empty-info">empty</span>';
        } else {
            pq.forEach((item, i) => {
                const chip = document.createElement('span');
                chip.className = 'bfs-queue-chip' + (i === 0 ? ' bfs-queue-front' : '');
                const dStr = item.d === INF ? '∞' : item.d;
                chip.textContent = `${dStr}→n${item.node}`;
                pqEl.appendChild(chip);
            });
        }

        // Visited order
        visEl.innerHTML = visited.length
            ? visited.map(id => `<span class="bfs-queue-chip bfs-visited-chip">${id}</span>`).join('')
            : '<span class="bfs-empty-info">none yet</span>';
    }

    // ── SVG rendering ────────────────────────────────────────────
    function render() {
        svg.innerHTML = '';
        const NS = 'http://www.w3.org/2000/svg';

        // Build path-tree edge set when "Show Path" is active
        const pathEdges = new Set();
        if (showPath) {
            NODES.forEach(({ id }) => {
                let cur = id;
                while (prev[cur] !== undefined && prev[cur] !== null) {
                    const p = prev[cur];
                    pathEdges.add(`${Math.min(p, cur)}-${Math.max(p, cur)}`);
                    cur = p;
                }
            });
        }

        // CSS custom-prop colours (resolved at render time so light/dark themes work)
        const cs = getComputedStyle(document.documentElement);
        function cssVar(v, fallback) { return cs.getPropertyValue(v).trim() || fallback; }

        // ── Edges ──
        EDGES.forEach(([a, b, w]) => {
            const na = NODES[a], nb = NODES[b];
            const key = `${Math.min(a, b)}-${Math.max(a, b)}`;

            const isRelax = relaxEdge &&
                ((relaxEdge[0] === a && relaxEdge[1] === b) || (relaxEdge[0] === b && relaxEdge[1] === a));
            const isPath = pathEdges.has(key);
            const stA = nodeStates[a], stB = nodeStates[b];
            const isActive = [S.VISITED, S.CURRENT, S.PATH].includes(stA) &&
                             [S.VISITED, S.CURRENT, S.PATH].includes(stB);

            const line = document.createElementNS(NS, 'line');
            line.setAttribute('x1', na.x); line.setAttribute('y1', na.y);
            line.setAttribute('x2', nb.x); line.setAttribute('y2', nb.y);

            if (isRelax) {
                line.setAttribute('stroke', cssVar('--accent-blue',  '#58a6ff'));
                line.setAttribute('stroke-width', '3');
                line.setAttribute('opacity', '0.9');
            } else if (isPath) {
                line.setAttribute('stroke', cssVar('--accent-purple', '#bc8cff'));
                line.setAttribute('stroke-width', '2.5');
                line.setAttribute('opacity', '0.85');
            } else if (isActive) {
                line.setAttribute('stroke', cssVar('--accent-green',  '#3fb950'));
                line.setAttribute('stroke-width', '2');
                line.setAttribute('opacity', '0.6');
            } else {
                line.setAttribute('stroke', cssVar('--border-default', '#444c56'));
                line.setAttribute('stroke-width', '1.5');
            }
            line.setAttribute('class', 'dijk-edge');
            svg.insertBefore(line, svg.firstChild);

            // Edge-weight label (offset perpendicular to edge)
            const mx = (na.x + nb.x) / 2;
            const my = (na.y + nb.y) / 2;
            const dx = nb.x - na.x, dy = nb.y - na.y;
            const len = Math.hypot(dx, dy) || 1;
            const ox = (-dy / len) * 11, oy = (dx / len) * 11;

            const wt = document.createElementNS(NS, 'text');
            wt.setAttribute('x', mx + ox);
            wt.setAttribute('y', my + oy + 4);
            wt.setAttribute('text-anchor', 'middle');
            wt.setAttribute('class', 'dijk-weight-label');
            wt.setAttribute('font-size', '10');
            wt.setAttribute('font-family', "'JetBrains Mono', monospace");
            wt.setAttribute('fill', isRelax
                ? cssVar('--accent-blue', '#58a6ff')
                : isPath
                    ? cssVar('--accent-purple', '#bc8cff')
                    : cssVar('--text-muted', '#768390'));
            wt.textContent = w;
            svg.appendChild(wt);
        });

        // ── Nodes ──
        NODES.forEach(node => {
            const st = nodeStates[node.id] ?? S.UNVISITED;
            const g  = document.createElementNS(NS, 'g');
            g.setAttribute('class', `dijk-node-group bfs-node-group`);
            g.setAttribute('data-id', node.id);
            g.setAttribute('tabindex', '0');
            g.setAttribute('aria-label', `Node ${node.id}`);
            g.style.cursor = 'pointer';

            // State colours — fall back to hard-coded values when CSS vars absent
            const stColours = {
                [S.UNVISITED]: { fill: cssVar('--bg-2', '#21262d'), stroke: cssVar('--border-default', '#444c56') },
                [S.QUEUED]:    { fill: '#0d2137',                    stroke: cssVar('--accent-blue',   '#58a6ff') },
                [S.CURRENT]:   { fill: '#2d1c00',                    stroke: cssVar('--accent-yellow', '#e3b341') },
                [S.VISITED]:   { fill: '#0d2318',                    stroke: cssVar('--accent-green',  '#3fb950') },
                [S.PATH]:      { fill: '#1e0d38',                    stroke: cssVar('--accent-purple', '#bc8cff') },
            };
            const { fill, stroke } = stColours[st] ?? stColours[S.UNVISITED];

            // Outer ring (state glow)
            const ring = document.createElementNS(NS, 'circle');
            ring.setAttribute('cx', node.x); ring.setAttribute('cy', node.y); ring.setAttribute('r', '26');
            ring.setAttribute('fill', 'none');
            ring.setAttribute('stroke', stroke);
            ring.setAttribute('stroke-width', '2.5');
            ring.setAttribute('opacity', st === S.UNVISITED ? '0' : st === S.CURRENT ? '0.55' : '0.35');
            g.appendChild(ring);

            // Main circle
            const circ = document.createElementNS(NS, 'circle');
            circ.setAttribute('cx', node.x); circ.setAttribute('cy', node.y); circ.setAttribute('r', '18');
            circ.setAttribute('fill', fill);
            circ.setAttribute('stroke', stroke);
            circ.setAttribute('stroke-width', '2');
            g.appendChild(circ);

            // Node ID label
            const label = document.createElementNS(NS, 'text');
            label.setAttribute('x', node.x); label.setAttribute('y', node.y + 5);
            label.setAttribute('text-anchor', 'middle');
            label.setAttribute('class', 'bfs-label');
            label.setAttribute('font-size', '13');
            label.setAttribute('font-weight', '600');
            label.setAttribute('font-family', "'JetBrains Mono', monospace");
            label.setAttribute('fill', cssVar('--text-primary', '#e6edf3'));
            label.setAttribute('pointer-events', 'none');
            label.textContent = node.id;
            g.appendChild(label);

            // Distance label (below node)
            const d = dist[node.id];
            const dStr = (d === undefined || d === INF) ? '∞' : d;
            const distColour = {
                [S.VISITED]: cssVar('--accent-green',  '#3fb950'),
                [S.CURRENT]: cssVar('--accent-yellow', '#e3b341'),
                [S.QUEUED]:  cssVar('--accent-blue',   '#58a6ff'),
                [S.PATH]:    cssVar('--accent-purple',  '#bc8cff'),
            }[st] ?? cssVar('--text-muted', '#768390');

            const dLabel = document.createElementNS(NS, 'text');
            dLabel.setAttribute('x', node.x); dLabel.setAttribute('y', node.y + 33);
            dLabel.setAttribute('text-anchor', 'middle');
            dLabel.setAttribute('font-size', '9.5');
            dLabel.setAttribute('font-family', "'JetBrains Mono', monospace");
            dLabel.setAttribute('fill', distColour);
            dLabel.setAttribute('pointer-events', 'none');
            dLabel.textContent = dStr;
            g.appendChild(dLabel);

            // Click → set as source
            g.addEventListener('click', () => {
                if (!running) {
                    srcInput.value = node.id;
                    previewSource(node.id);
                }
            });

            svg.appendChild(g);
        });

        updatePanels();
    }

    // Visually highlight which node is the chosen source before running
    function previewSource(id) {
        svg.querySelectorAll('.dijk-node-group').forEach(g => {
            g.classList.toggle('bfs-start-preview', Number(g.dataset.id) === id);
        });
    }

    // ── Dijkstra generator ───────────────────────────────────────
    function* dijkstraGen(src) {
        // ① Initialise
        hl(1); yield;

        NODES.forEach(({ id }) => {
            nodeStates[id] = S.UNVISITED;
            dist[id]       = INF;
            prev[id]       = null;
        });
        dist[src] = 0;
        pq       = [];
        visited  = [];
        relaxEdge = null;

        hl(2); render(); log(`dist[all] = ∞,  dist[${src}] = 0`, 'info'); yield;
        hl(3); log('prev[all] = null', 'info'); yield;

        // ② Push source
        hl(4);
        pqPush(src, 0);
        nodeStates[src] = S.QUEUED;
        render();
        log(`Pushed source node ${src} with dist = 0`, 'info');
        yield;

        // ③ Main loop
        while (pq.length > 0) {
            hl(5); yield;

            // Pop minimum
            hl(6);
            const { node: u, d } = pqPop();
            nodeStates[u] = S.CURRENT;
            render();
            log(`Pop min → node ${u}  (d = ${d})`, 'info');
            yield;

            // Skip if already visited
            hl(7);
            if (visited.includes(u)) {
                log(`Node ${u} already settled — skip`, 'warn');
                nodeStates[u] = S.VISITED;
                render(); yield;
                continue;
            }
            yield;

            // Mark visited
            hl(8);
            nodeStates[u] = S.VISITED;
            visited.push(u);
            render();
            log(`Settled node ${u}  (shortest dist = ${dist[u]})`, 'hit');
            yield;

            // Iterate neighbours
            hl(9);
            const neighbours = [...adj[u]].sort((a, b) => a.n - b.n);
            for (const { n: v, w } of neighbours) {

                // Highlight the edge being tested
                hl(10);
                relaxEdge = [u, v];
                render();
                yield;

                const newDist = dist[u] + w;
                if (newDist < dist[v]) {
                    hl(11);
                    dist[v] = newDist;
                    prev[v] = u;
                    render();
                    log(`Relax edge ${u}→${v}: dist[${v}] = ${dist[u]} + ${w} = ${newDist}`, 'relax');
                    yield;

                    hl(12);
                    if (nodeStates[v] === S.UNVISITED) nodeStates[v] = S.QUEUED;
                    pqPush(v, newDist);
                    render();
                    log(`Pushed node ${v} with dist = ${newDist}`, 'relax');
                    yield;
                } else {
                    log(`No relax for edge ${u}→${v}: ${newDist} ≥ dist[${v}] (${dist[v]})`, 'info');
                }
            }
            relaxEdge = null;
        }

        // ④ Done
        hl(0);
        relaxEdge = null;
        isDone    = true;
        render();

        log(`━━ Dijkstra complete! Source: ${src} ━━`, 'done');
        NODES.forEach(({ id }) => {
            const dStr = dist[id] === INF ? '∞' : dist[id];
            const pStr = prev[id] === null ? '—' : prev[id];
            log(`  node ${id}: dist = ${dStr},  via = ${pStr}`, 'done');
        });
    }

    // ── Control helpers ──────────────────────────────────────────
    function stop() {
        if (timer) { clearInterval(timer); timer = null; }
        running = false;
        runBtn.innerHTML = '<span class="btn-icon">▶</span> Run';
        runBtn.classList.remove('btn-danger');
        runBtn.classList.add('btn-primary');
    }

    function initGen() {
        const src = parseInt(srcInput.value, 10);
        if (isNaN(src) || src < 0 || src >= NODES.length) {
            log('Invalid source node.', 'error');
            return false;
        }
        stop();
        // Clear state
        NODES.forEach(({ id }) => {
            nodeStates[id] = S.UNVISITED;
            dist[id]       = INF;
            prev[id]       = null;
        });
        pq        = [];
        visited   = [];
        relaxEdge = null;
        isDone    = false;
        showPath  = false;
        logEl.innerHTML = '';
        hl(0);
        gen = dijkstraGen(src);
        render();
        return true;
    }

    function stepOnce() {
        if (!gen && !initGen()) return;
        const result = gen.next();
        if (result.done) { gen = null; stop(); }
    }

    // ── Button wiring ────────────────────────────────────────────
    runBtn.addEventListener('click', () => {
        if (running) { stop(); return; }
        if (!gen && !initGen()) return;

        running = true;
        runBtn.innerHTML = '<span class="btn-icon">⏸</span> Pause';
        runBtn.classList.remove('btn-primary');
        runBtn.classList.add('btn-danger');

        const speed = parseInt(speedSel.value, 10) || 450;
        timer = setInterval(() => {
            const result = gen.next();
            if (result.done) { stop(); gen = null; }
        }, speed);
    });

    stepBtn.addEventListener('click', () => { stop(); stepOnce(); });

    resetBtn.addEventListener('click', () => {
        stop();
        gen = null;
        NODES.forEach(({ id }) => {
            nodeStates[id] = S.UNVISITED;
            dist[id]       = INF;
            prev[id]       = null;
        });
        pq        = [];
        visited   = [];
        relaxEdge = null;
        isDone    = false;
        showPath  = false;
        logEl.innerHTML = '';
        hl(0);
        render();
    });

    pathBtn.addEventListener('click', () => {
        if (!isDone) {
            log('Run the algorithm first to reveal the shortest-path tree.', 'warn');
            return;
        }
        showPath = !showPath;
        if (showPath) {
            NODES.forEach(({ id }) => {
                if (nodeStates[id] === S.VISITED) nodeStates[id] = S.PATH;
            });
            pathBtn.textContent = '✕ Hide Path Tree';
            log('Shortest-path tree highlighted in purple.', 'done');
        } else {
            NODES.forEach(({ id }) => {
                if (nodeStates[id] === S.PATH) nodeStates[id] = S.VISITED;
            });
            pathBtn.innerHTML = '<span class="btn-icon">🗺️</span> Show Shortest Path Tree';
            log('Path tree hidden.', 'info');
        }
        render();
    });

    srcInput.addEventListener('change', () => {
        const id = parseInt(srcInput.value, 10);
        if (!isNaN(id)) previewSource(id);
    });

    // ── Bootstrap ────────────────────────────────────────────────
    NODES.forEach(({ id }) => {
        nodeStates[id] = S.UNVISITED;
        dist[id]       = INF;
        prev[id]       = null;
    });
    render();

})();