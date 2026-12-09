// Sincronização ao vivo do dashboard Cumbuca com a planilha "Cumbuca — Performance iFood
// Nov25-Nov26" (substituiu em 07/12/2026 a planilha antiga "[Cumbuca] Dashboard", que usava um
// formato diferente e alimentava um dashboard com 8 abas — Alavancas/Investimento/Diagnóstico
// Parcial/Ações/Projeção/Regressão foram todas descontinuadas a pedido do cliente; o dashboard
// atual só tem Mês Fechado e Parcial).
//
// 6 unidades (3 linhas de produto × 2 lojas) no mesmo formato multi-bloco usado por Delli/Garami/
// Manekineko ("── 01-07 ──"/"── 01-14 ──"/"── 01-21 ──"/"── Mês Fechado ──"). A planilha também
// tem uma aba "Consolidado" já somada, mas (como no Manekineko) não é buscada aqui: o motor do
// dashboard soma as 6 lojas sozinho pra computar "Rede Toda", e os números batem com o
// Consolidado (conferido manualmente), então uma 7ª requisição seria redundante.
//
// Essa planilha cobre Nov/2025 → Nov/2026 (13 meses, só um par de mesmo mês em anos diferentes:
// Nov/25 × Nov/26) — mesma convenção de chave de mês com sufixo de ano usada no Bubbeleh/
// Manekineko (ver MONTH_KEY_PT/monthKeyFromLabel).
//
// Requer assets/sheets-sync.js e assets/live-status-ui.js já carregados, e que este script rode
// DEPOIS do bloco principal do dashboard (startDashboardSafely/initDashboard já definidos).
(function () {
  const SHEET_ID = '1Q9b5tknrxlnu9EpH5Av9r3Tr8x8GX2Rp8N93FoRhk3c';

  const UNITS = [
    { id: 'saudavel-tijuca', brand: 'Cumbuca Saudável', unit: 'Tijuca', color: '#5e1255', gid: '519081708' },
    { id: 'saudavel-zonasul', brand: 'Cumbuca Saudável', unit: 'Zona Sul', color: '#8a4a82', gid: '1682324451' },
    { id: 'brasileira-tijuca', brand: 'Cumbuca Brasileira', unit: 'Tijuca', color: '#1c8a53', gid: '517509232' },
    { id: 'brasileira-zonasul', brand: 'Cumbuca Brasileira', unit: 'Zona Sul', color: '#5fb98a', gid: '1769732086' },
    { id: 'wraps-tijuca', brand: 'Wraps Cumbuca', unit: 'Tijuca', color: '#D98A2B', gid: '1127224878' },
    { id: 'wraps-zonasul', brand: 'Wraps Cumbuca', unit: 'Zona Sul', color: '#E8B573', gid: '1434377032' }
  ];

  // Aba "Top 20 Produtos" (adicionada 08/12/2026): ranking por unidade/mês desde Jul/26 (primeiro
  // mês com dado de catálogo de itens; Visualizações só passou a ser registrado a partir de Ago/26).
  const GID_TOP20 = '87162493';

  const MONTH_ABBR_PT = { JAN: 'janeiro', FEV: 'fevereiro', MAR: 'marco', ABR: 'abril', MAI: 'maio', JUN: 'junho', JUL: 'julho', AGO: 'agosto', SET: 'setembro', OUT: 'outubro', NOV: 'novembro', DEZ: 'dezembro' };

  // "Dez/25" -> dezembro25; "Nov" (sem ano) -> novembro (2026, implícito nesta planilha).
  function monthKeyFromLabel(s) {
    const raw = (s || '').trim();
    if (!raw) return null;
    const upper = raw.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const m = /([A-Z]{3})/.exec(upper);
    if (!m) return null;
    const base = MONTH_ABBR_PT[m[1]];
    if (!base) return null;
    const is25 = /\/25|2025/.test(raw);
    return is25 ? base + '25' : base;
  }

  function parseNum(v) {
    if (v === null || v === undefined || v === '') return null;
    let s = String(v).trim();
    if (/^[-–—]$/.test(s)) return null;
    s = s.replace(/R\$\s?/g, '').replace(/%/g, '').trim();
    if (s.indexOf(',') !== -1) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = parseFloat(s);
    return isFinite(n) ? n : null;
  }
  function parsePercent(raw) {
    const n = parseNum(raw);
    if (n === null) return null;
    const hasPct = typeof raw === 'string' && raw.indexOf('%') !== -1;
    return hasPct ? n : n * 100;
  }

  // Nomes de métrica deste dashboard — tem a segmentação de clientes retornantes/recorrentes/
  // únicos que o resto do portal não tem, e (desde 07/12/2026) discrimina o investimento nos
  // mesmos componentes da planilha (Hits/R$12/CI/Outras promo, Taxa grátis, ADS, Total, ROI,
  // CPO, Subsídio iFood, Avaliação média), em vez de só "Invest. Loja" agregado.
  function metricKeyFor(name) {
    // Algumas células da planilha quebram o rótulo em duas linhas (ex.: "Subsídio \niFood",
    // "Total Invest. (Loja + \nADS)") — normaliza qualquer run de espaço/quebra de linha pra um
    // espaço só antes de casar, senão os regexes com espaço literal (ex. "SUBSIDIO IFOOD") falham.
    const n = (name || '').replace(/\s+/g, ' ').trim().toUpperCase().replace(/^[·•]\s*/, '');
    if (/^PEDIDOS/.test(n)) return 'vendas';
    if (/^GMV/.test(n)) return 'gmv';
    if (/^TICKET M/.test(n)) return 'tm';
    if (/^CLIENTES NOVOS/.test(n)) return 'novos';
    if (/^CLIENTES RETORNANTES/.test(n)) return 'retornantesUnicos';
    if (/^CLIENTES RECORRENTES/.test(n)) return 'recorrentesPedidos';
    if (/^CLIENTES [UÚ]NICOS/.test(n)) return 'unicos';
    if (/^FREQU[EÊ]NCIA/.test(n)) return 'frequencia';
    if (/^% RETORNANTES/.test(n)) return 'pctRetornantes';
    if (/^VISITAS/.test(n)) return 'visitas';
    if (/^CONVERS/.test(n)) return 'conversao';
    if (/^INVEST\.?\s*HITS/.test(n)) return 'investHits';
    if (/^INVEST\.?\s*R\$?\s*12/.test(n)) return 'investR12';
    if (/^INVEST\.?\s*CI/.test(n)) return 'investCI';
    if (/^OUTRAS PROMO/.test(n)) return 'investOutras';
    if (/^INVEST\. LOJA/.test(n)) return 'investLoja';
    if (/^TAXA GR[AÁ]TIS/.test(n)) return 'taxaGratis';
    if (/^ADS$/.test(n)) return 'ads';
    if (/^TOTAL INVEST/.test(n)) return 'totalInvest';
    if (/^%\s*INVEST\.?\/GMV/.test(n)) return 'pctInvestGmv';
    if (/^SUBS[IÍ]DIO IFOOD/.test(n)) return 'subsidioIfood';
    if (/^ROI/.test(n)) return 'roi';
    if (/^CPO/.test(n)) return 'cpo';
    if (/^AVALIA[CÇ][AÃ]O M[EÉ]DIA/.test(n)) return 'avaliacaoMedia';
    return null;
  }
  const PERCENT_KEYS = new Set(['conversao', 'pctRetornantes', 'pctInvestGmv']);

  function parseBlockLabel(cell) {
    const s = (cell || '').trim();
    const m = /^[—–\-─]{1,2}\s*(.+?)\s*[—–\-─]{1,2}$/.exec(s);
    if (!m) return null;
    const label = m[1].trim();
    const plain = label.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (plain === 'MES FECHADO') return 'CLOSED';
    const wm = /^(\d{1,2})-(\d{1,2})$/.exec(label);
    if (wm) return 'w' + parseInt(wm[2], 10);
    return null;
  }
  const WINDOW_TO_PERIOD = { w7: '7d', w14: '14d', w21: '21d', w28: '28d' };

  // Lê uma aba de loja inteira (blocos "── 01-07 ──"/.../"── Mês Fechado ──" empilhados) ->
  // { '7d':{mes:flat}, '14d':{...}, '21d':{...}, '28d':{...}, closed:{mes:flat} }. As linhas
  // indentadas de sub-detalhe do investimento ("  · Invest. Hits" etc.) são lidas normalmente —
  // metricKeyFor já tira o "·"/"•" do início antes de casar o nome. Também descarta qualquer
  // coluna de mês marcada "(parcial)" no cabeçalho (nenhuma encontrada nesta planilha hoje, mas é
  // a mesma proteção adotada depois do caso do Garami/Ipoke em 30/11/2026, onde uma planilha irmã
  // tratou uma coluna parcial como se fosse "Mês Fechado" e distorceu os números).
  function parseUnitTab(rows) {
    const out = { '7d': {}, '14d': {}, '21d': {}, '28d': {}, closed: {} };
    let blockType = null, cols = null, seenInBlock = null;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const first = (row[0] || '').trim();
      const blockKind = parseBlockLabel(first);
      if (blockKind) { blockType = blockKind; cols = null; seenInBlock = new Set(); continue; }
      if (/m[eé]trica$/i.test(first)) {
        cols = [];
        for (let c = 1; c < row.length; c++) {
          const label = row[c] || '';
          if (/parcial/i.test(label)) continue;
          const mk = monthKeyFromLabel(label);
          if (mk) cols.push({ c: c, month: mk });
        }
        seenInBlock = new Set();
        continue;
      }
      if (!blockType || !cols || !cols.length) continue;
      const metricName = row[0];
      if (!metricName) continue;
      const key = metricKeyFor(metricName);
      if (!key) continue;
      if (seenInBlock.has(key)) continue;
      seenInBlock.add(key);
      const bucket = blockType === 'CLOSED' ? 'closed' : WINDOW_TO_PERIOD[blockType];
      if (!bucket) continue;
      cols.forEach(function (col) {
        const val = PERCENT_KEYS.has(key) ? parsePercent(row[col.c]) : parseNum(row[col.c]);
        out[bucket][col.month] = out[bucket][col.month] || {};
        out[bucket][col.month][key] = val;
      });
    }
    return out;
  }

  // O endpoint gviz/tq se confunde com a linha de rótulo de bloco ("── 01-07 ──", só a coluna A
  // preenchida) antes do cabeçalho real — usa o endpoint de exportação CSV direto.
  async function fetchCsvRowsExport(sheetId, gid, timeoutMs) {
    const controller = new AbortController();
    const t = setTimeout(function () { controller.abort(); }, timeoutMs || 10000);
    try {
      const url = 'https://docs.google.com/spreadsheets/d/' + sheetId + '/export?format=csv&gid=' + gid;
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      if (!text || !text.trim()) throw new Error('CSV vazio');
      return SheetsSync.parseCsv(text);
    } finally {
      clearTimeout(t);
    }
  }

  // A planilha nunca soma Taxa Grátis em "Total Invest." (ver nota 4 da aba), mas o cliente pediu
  // (07/12/2026) pra contar a Taxa Grátis como investimento só na Cumbuca Saudável — na Brasileira
  // (e na Wraps) ela continua de fora do total, como a planilha já faz. Recalcula aqui totalInvest
  // e as razões que dependem dele (% Invest./GMV, ROI, CPO), já que não dá pra só somar um valor a
  // mais no que a planilha mandou pronto.
  function applyTaxaGratisInvest(unitData, brand) {
    const countsTaxaGratis = brand === 'Cumbuca Saudável';
    Object.keys(unitData).forEach(function (period) {
      Object.keys(unitData[period]).forEach(function (month) {
        const obj = unitData[period][month];
        if (obj.investLoja == null && obj.ads == null) return;
        const total = (obj.investLoja || 0) + (obj.ads || 0) + (countsTaxaGratis ? (obj.taxaGratis || 0) : 0);
        obj.totalInvest = total;
        obj.pctInvestGmv = obj.gmv ? (total / obj.gmv * 100) : null;
        obj.roi = total ? (obj.gmv / total - 1) : null;
        obj.cpo = obj.vendas ? (total / obj.vendas) : null;
      });
    });
  }

  // "Cumbuca Saudável Tijuca" -> 'saudavel-tijuca' (mesmos ids de UNITS). Zona Sul é testado antes
  // de Tijuca porque "Tijuca" nunca aparece sozinho nesta coluna (sempre "<marca> <unidade>").
  function storeIdFromUnitLabel(label) {
    const s = (label || '').trim();
    let brandKey = null;
    if (/Saud[aá]vel/i.test(s)) brandKey = 'saudavel';
    else if (/Brasileira/i.test(s)) brandKey = 'brasileira';
    else if (/Wraps/i.test(s)) brandKey = 'wraps';
    if (!brandKey) return null;
    return brandKey + (/Zona Sul/i.test(s) ? '-zonasul' : '-tijuca');
  }

  // Normaliza o nome do produto pra agrupar variações de grafia/temporada/pontuação do mesmo item
  // entre meses e dentro do mesmo mês (ver nota da aba: "Cláudia"/"Claudia", "Frango Elegante"/
  // "Frango Elegante (Novidade)"). Tira marcações "(Novidade)"/"(Lançamento)", aspas e pontuação
  // solta no final ("Wrap Divino."/"Wrap Supremo!.") — mas não outros parênteses (ex.
  // "Classiquinha de Frango (Salada Caesar)"), que fazem parte do nome do prato.
  function normalizeProductKey(name) {
    let k = (name || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/["']/g, '')
      .replace(/\s*\((novidade|lancamento)\)\s*/g, ' ')
      .replace(/[!.]+\s*$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    return PRODUCT_KEY_ALIASES[k] || k;
  }
  // Grafias do mesmo prato que não seguem o padrão acima (erro de digitação, nome de cardápio
  // diferente pro mesmo item, ou variação de tamanho/rótulo que no catálogo é o mesmo produto) —
  // mapeadas uma a uma conforme identificadas (confirmado com o cliente).
  const PRODUCT_KEY_ALIASES = {
    'estrogonoffe sarado': 'estrogonofe sarado',
    'classiquinha': 'classiquinha de frango',
    'classiquinha de frango (salada caesar)': 'classiquinha de frango',
    'wrap capresito - solidario | instituto da crianca': 'wrap capresito',
    'refrigerante coca cola s/acucar lt 350ml': 'coca cola zero',
    'coca cola zero lata 350ml': 'coca cola zero',
    'refrigerante coca cola zero lata': 'coca cola zero',
    'refrigerante coca cola zero lata 310ml': 'coca cola zero'
  };
  // "Nome limpo" = não termina em "!"/"." solto (ex.: "Wrap Divino." vindo de uma linha com erro de
  // digitação na planilha) — usado só pra escolher qual grafia exibir quando duas linhas viram o
  // mesmo produto; "(Novidade)"/"(Lançamento)" no final contam como limpo (renomeação de verdade).
  function isCleanProductName(name) { return !/[!.]\s*$/.test((name || '').trim()); }

  // Junta linhas do Top 20 que caíram na mesma normalizeProductKey dentro do mesmo mês/loja (ex.:
  // "Estrogonofe Sarado", "Estrogonofe Sarado !" e "Estrogonoffe Sarado" apareciam como 3 itens
  // separados no ranking, sendo o mesmo prato). Soma qty/faturamento/pedidos/visitas/% mix (% mix
  // de linhas que são o mesmo item soma corretamente — mesmo denominador) e recalcula preço médio
  // e rank; sem duplicata, o resultado é idêntico ao original (grupo de 1 linha só).
  function mergeTop20MonthRows(rows) {
    const acc = {};
    rows.forEach(function (item) {
      const a = acc[item.key] = acc[item.key] || { key: item.key, name: item.name, nameIsClean: false, qty: 0, revenue: 0, pedidos: 0, visitas: 0, visitasKnown: false, pctMix: 0, promoQty: 0 };
      a.qty += item.qty || 0;
      a.revenue += item.revenue || 0;
      a.pedidos += item.pedidos || 0;
      if (item.visitas != null) { a.visitas += item.visitas; a.visitasKnown = true; }
      if (item.pctMix != null) a.pctMix += item.pctMix;
      if (item.pctPromo != null) a.promoQty += (item.pctPromo / 100) * (item.qty || 0);
      // Fica com o nome da última linha (mesmo critério de antes) — mas só troca por uma linha
      // "suja" (com "!"/"." solto no final, tipo "Wrap Divino.") se ainda não tiver achado nenhum
      // nome limpo: senão o nome exibido do item juntado virava a variante com erro de digitação.
      const clean = isCleanProductName(item.name);
      if (clean || !a.nameIsClean) { a.name = item.name; a.nameIsClean = clean; }
    });
    const merged = Object.keys(acc).map(function (k) {
      const a = acc[k];
      return {
        key: a.key, name: a.name, qty: a.qty, revenue: a.revenue, pedidos: a.pedidos,
        visitas: a.visitasKnown ? a.visitas : null,
        precoMedio: a.qty ? a.revenue / a.qty : null,
        pctMix: a.pctMix || null,
        pctPromo: a.qty ? (a.promoQty / a.qty * 100) : null
      };
    }).sort(function (x, y) { return y.qty - x.qty; });
    merged.forEach(function (m, i) { m.rank = i + 1; });
    return merged;
  }

  // Lê a aba "Top 20 Produtos" inteira (uma tabela só, sem blocos) -> { [storeId]: { byMonth:
  // {mes:[item,...]}, byProduct: {chave:{name, monthly:{mes:item}}} } }. Pula as 3 linhas de
  // título/nota antes do cabeçalho "Unidade,Mês,#,...".
  function parseTop20(rows) {
    const out = {};
    let headerSeen = false;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const first = (row[0] || '').trim();
      if (!headerSeen) {
        if (/^Unidade$/i.test(first)) headerSeen = true;
        continue;
      }
      if (!first) continue;
      const storeId = storeIdFromUnitLabel(first);
      if (!storeId) continue;
      const monthKey = monthKeyFromLabel(row[1]);
      if (!monthKey) continue;
      const name = (row[3] || '').trim();
      if (!name) continue;
      const entry = {
        name: name,
        key: normalizeProductKey(name),
        qty: parseNum(row[4]),
        revenue: parseNum(row[5]),
        pedidos: parseNum(row[6]),
        visitas: parseNum(row[7]),
        pctMix: parsePercent(row[9]),
        pctPromo: parsePercent(row[10])
      };
      out[storeId] = out[storeId] || { byMonth: {} };
      const st = out[storeId];
      st.byMonth[monthKey] = st.byMonth[monthKey] || [];
      st.byMonth[monthKey].push(entry);
    }
    Object.keys(out).forEach(function (storeId) {
      const st = out[storeId];
      const byProduct = {};
      Object.keys(st.byMonth).forEach(function (monthKey) {
        const merged = mergeTop20MonthRows(st.byMonth[monthKey]);
        st.byMonth[monthKey] = merged;
        merged.forEach(function (m) {
          byProduct[m.key] = byProduct[m.key] || { name: m.name, nameIsClean: false, monthly: {} };
          // Fica com o nome do mês mais recente (meses em ordem cronológica na planilha) — mas,
          // como no merge dentro do mês, só deixa um nome "sujo" (com "!"/"." solto no final)
          // substituir um nome limpo já visto, senão um produto que só apareceu com erro de
          // digitação num mês mais recente ficava com esse erro como nome exibido.
          const clean = isCleanProductName(m.name);
          if (clean || !byProduct[m.key].nameIsClean) { byProduct[m.key].name = m.name; byProduct[m.key].nameIsClean = clean; }
          byProduct[m.key].monthly[monthKey] = m;
        });
      });
      st.byProduct = byProduct;
    });
    return out;
  }

  async function loadLive() {
    const unitRows = await Promise.all(UNITS.map(function (u) { return fetchCsvRowsExport(SHEET_ID, u.gid); }));
    const DATA = {};
    UNITS.forEach(function (u, i) {
      DATA[u.id] = parseUnitTab(unitRows[i]);
      applyTaxaGratisInvest(DATA[u.id], u.brand);
    });
    if (!Object.keys(DATA).some(function (id) { return Object.keys(DATA[id].closed).length; })) {
      throw new Error('Nenhuma unidade com mês fechado encontrado nas 6 abas');
    }

    let TOP20 = {};
    try {
      TOP20 = parseTop20(await fetchCsvRowsExport(SHEET_ID, GID_TOP20));
    } catch (e) {
      console.warn('[live-sync] Falha ao buscar a aba "Top 20 Produtos", aba de Evolução de Produtos ficará vazia:', e);
    }

    const STORES = UNITS.map(function (u) {
      return { id: u.id, brand: u.brand, unit: u.unit, color: u.color, closedMonths: Object.keys(DATA[u.id].closed) };
    });

    const METRICS = [
      { id: 'gmv', label: 'GMV', fmt: 'money' },
      { id: 'vendas', label: 'Pedidos', fmt: 'int' },
      { id: 'tm', label: 'Ticket Médio', fmt: 'money' },
      { id: 'novos', label: 'Clientes Novos', fmt: 'int' },
      { id: 'unicos', label: 'Clientes Únicos', fmt: 'int' },
      { id: 'recorrentesPedidos', label: 'Pedidos Recorrentes', fmt: 'int' },
      { id: 'visitas', label: 'Visitas', fmt: 'int' },
      { id: 'conversao', label: 'Conversão', fmt: 'pct' },
      { id: 'pctRetornantes', label: '% Retornantes', fmt: 'pct' },
      { id: 'frequencia', label: 'Frequência', fmt: 'dec' },
      { id: 'investLoja', label: 'Invest. Loja (total)', fmt: 'money' }
    ];

    // Discriminação do investimento — vive numa lista separada (aba própria "Investimento" no
    // dashboard, não nos KPIs de Mês Fechado/Parcial/Ano x Ano) pra não poluir a primeira tela
    // com muitos quadrados; ver clientes/cumbuca.html.
    const INVEST_METRICS = [
      { id: 'investLoja', label: 'Invest. Loja (total)', fmt: 'money' },
      { id: 'investHits', label: 'Invest. Hits', fmt: 'money' },
      { id: 'investR12', label: 'Invest. R$12 (novos)', fmt: 'money' },
      { id: 'investCI', label: 'Invest. CI', fmt: 'money' },
      { id: 'investOutras', label: 'Outras Promoções', fmt: 'money' },
      { id: 'taxaGratis', label: 'Taxa Grátis (loja)', fmt: 'money' },
      { id: 'ads', label: 'ADS', fmt: 'money' },
      { id: 'totalInvest', label: 'Investimento Total', fmt: 'money' },
      { id: 'pctInvestGmv', label: '% Invest./GMV', fmt: 'pct' },
      { id: 'subsidioIfood', label: 'Subsídio iFood', fmt: 'money' },
      { id: 'roi', label: 'ROI (GMV/Total Invest. − 1)', fmt: 'dec' },
      { id: 'cpo', label: 'CPO (Total Invest./Pedidos)', fmt: 'money' },
      { id: 'avaliacaoMedia', label: 'Avaliação Média', fmt: 'dec' }
    ];

    return { DATA: DATA, STORES: STORES, METRICS: METRICS, INVEST_METRICS: INVEST_METRICS, TOP20: TOP20 };
  }

  function init() {
    const ui = createLiveStatusUI();
    async function refresh(isManual) {
      ui.setStatus('loading');
      ui.setBusy(true);
      try {
        const fresh = await loadLive();
        window.__LIVE_RAW = fresh;
        if (typeof startDashboardSafely === 'function') startDashboardSafely();
        else if (typeof initDashboard === 'function') initDashboard();
        ui.setStatus('live');
      } catch (e) {
        console.warn('[live-sync] Falha ao buscar dados da planilha, mantendo snapshot embutido:', e);
        ui.setStatus('snapshot', isManual ? 'falha ao atualizar' : 'sem conexão com a planilha');
      } finally {
        ui.setBusy(false);
      }
    }
    ui.onRefreshClick(function () { refresh(true); });
    refresh(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
