// Sincronização ao vivo do dashboard Manekineko — cliente novo, criado em 30/11/2026, já no
// formato de planilha alimentado pela IA do iFood/Toqan (igual ao do Garami/Kimura/Ipoke e do
// Bubbeleh). 2 lojas (Barra da Tijuca e Zona Sul) + uma aba "Consolidado" já somada — não
// precisa ser buscada aqui porque a soma Barra+Zona Sul bate exatamente com ela (conferido
// manualmente), e o motor do dashboard já soma as lojas sozinho pra computar "Rede Toda".
//
// A aba "Cancelamentos" mistura dois formatos na mesma planilha (igual à da Bubbeleh): uma
// tabela única "HISTÓRICO MENSAL" (1 linha por loja + 1 "TOTAL GRUPO" por mês, sem motivos)
// cobrindo os meses mais antigos, e blocos recentes no formato do Garami ("SET 2026 — ...",
// "MOTIVOS — SET 2026", ...) para os últimos meses. A tabela histórica aparece duplicada na
// planilha — por isso o guard `historicoSeen` abaixo.
//
// Requer assets/sheets-sync.js e assets/live-status-ui.js já carregados, e que este script
// rode DEPOIS do bloco principal do dashboard (initDashboard/startDashboardSafely já definidos).
(function () {
  const SHEET_ID = '1WQ-QEuo1D5WMy6Qq839QdGQM6CamOdISSMumh2kFjT8';
  const GID_BARRA = '396198406';
  const GID_ZONASUL = '1394273777';
  const GID_CANCELAMENTOS = '1761727921';
  const GID_ITENS_CANCELADOS = '604945516';

  const MONTH_ABBR_PT = { JAN: 'janeiro', FEV: 'fevereiro', MAR: 'marco', ABR: 'abril', MAI: 'maio', JUN: 'junho', JUL: 'julho', AGO: 'agosto', SET: 'setembro', OUT: 'outubro', NOV: 'novembro', DEZ: 'dezembro' };
  const MONTH_LABEL_PT_UP = { janeiro: 'Janeiro', fevereiro: 'Fevereiro', marco: 'Março', abril: 'Abril', maio: 'Maio', junho: 'Junho', julho: 'Julho', agosto: 'Agosto', setembro: 'Setembro', outubro: 'Outubro', novembro: 'Novembro', dezembro: 'Dezembro' };
  const MONTH_ORDER_PT = {}; ['novembro25', 'dezembro25', 'janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro'].forEach((k, i) => { MONTH_ORDER_PT[k] = i; });

  // "SET 2026" -> setembro; "Nov 2025 (a partir de 06/11)" -> novembro25 (só Nov/Dez precisam do
  // sufixo de ano — são os únicos meses que esta planilha repete entre 2025 e 2026).
  function monthKeyFromLabel(s) {
    const raw = (s || '').trim();
    if (!raw) return null;
    const upper = raw.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const abbrMatch = /([A-Z]{3})/.exec(upper);
    if (!abbrMatch) return null;
    const base = MONTH_ABBR_PT[abbrMatch[1]];
    if (!base) return null;
    const is2025 = /\/25|2025/.test(raw);
    return is2025 ? base + '25' : base;
  }
  const MONTH_BY_NUM = ['', 'janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function monthKeyFromDDMMYYYY(s) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((s || '').trim());
    if (!m) return null;
    const base = MONTH_BY_NUM[parseInt(m[2], 10)];
    return m[3] === '2025' ? base + '25' : base;
  }
  function prettyMonthLabel(key) {
    const is25 = /25$/.test(key);
    const base = is25 ? key.slice(0, -2) : key;
    const label = MONTH_LABEL_PT_UP[base] || base;
    return is25 ? label.slice(0, 3) + '/25' : label;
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

  function metricKeyFor(name) {
    const n = (name || '').trim().toUpperCase();
    if (/^PEDIDOS/.test(n)) return 'vendas';
    if (/^GMV/.test(n)) return 'gmv';
    if (/^TICKET M/.test(n)) return 'tm';
    if (/^CLIENTES NOVOS/.test(n)) return 'novos';
    if (/^CLIENTES RECORRENTES/.test(n)) return 'recorrentes';
    if (/^CLIENTES RECUPERADOS/.test(n)) return 'recuperados';
    if (/^VISITAS/.test(n)) return 'visitas';
    if (/^CONVERS/.test(n)) return 'conversao';
    if (/^% INVEST/.test(n)) return 'budget';
    if (/^INVEST\. LOJA/.test(n)) return 'investLoja';
    if (/^ADS/.test(n)) return 'ads';
    if (/^TOTAL INVEST/.test(n)) return 'promo';
    if (/^SUBS[IÍ]DIO/.test(n)) return 'subifood';
    if (/^ROI\s*\(GMV/.test(n)) return 'roi';
    if (/^CPO/.test(n)) return 'cpo';
    if (/^AVALIA/.test(n)) return 'avaliacao';
    return null;
  }
  const PERCENT_KEYS = new Set(['conversao', 'budget']);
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
  // { '7d':{mes:flat}, '14d':{...}, '21d':{...}, '28d':{...}, closed:{mes:flat} }.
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
        for (let c = 1; c < row.length; c++) { const mk = monthKeyFromLabel(row[c]); if (mk) cols.push({ c: c, month: mk }); }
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
    function fixPromo(obj) {
      if (obj.investLoja == null && obj.ads == null) return;
      const soma = (obj.investLoja || 0) + (obj.ads || 0);
      if (soma > (obj.promo || 0)) obj.promo = soma;
    }
    Object.keys(out).forEach(function (bucket) { Object.keys(out[bucket]).forEach(function (m) { fixPromo(out[bucket][m]); }); });
    return out;
  }

  function storeIdForLabel(label) {
    const n = (label || '').trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (/^TOTAL/.test(n)) return 'total';
    if (/BARRA/.test(n)) return 'barra';
    if (/ZONA\s*SUL/.test(n)) return 'zonasul';
    return null;
  }

  function parseMotivosBlock(rows, headerIdx) {
    const header = rows[headerIdx] || [];
    const cols = [];
    for (let c = 1; c < header.length; c++) {
      const h = (header[c] || '').trim();
      if (!h) continue;
      if (/^total$/i.test(h)) { cols.push({ c: c, key: 'total' }); continue; }
      const sid = storeIdForLabel(h);
      if (sid && sid !== 'total') cols.push({ c: c, key: sid });
    }
    const list = [];
    let r = headerIdx + 1;
    while (r < rows.length && rows[r][0] && !/^total$/i.test(rows[r][0].trim())) {
      const entry = { motivo: rows[r][0], perStore: {}, total: 0 };
      cols.forEach(function (col) {
        const v = parseNum(rows[r][col.c]) || 0;
        if (col.key === 'total') entry.total = v; else entry.perStore[col.key] = v;
      });
      list.push(entry);
      r++;
    }
    return list;
  }

  // Lê a aba "Cancelamentos" (formato híbrido, ver comentário no topo do arquivo).
  function parseCancelamentos(rows) {
    const resumo = {}, detalhe = {}, periodos = {}, motivos = {};
    const historicoSeen = new Set();

    const resumoIdx = rows.findIndex(function (r) { return (r[0] || '').trim().toUpperCase() === 'RESUMO MENSAL POR LOJA'; });
    if (resumoIdx >= 0) {
      const header = rows[resumoIdx + 1] || [];
      const monthCols = [];
      for (let c = 1; c < header.length; c++) {
        const mm = /^(.+?)\s*Canc\.$/.exec((header[c] || '').trim());
        if (mm) { const mes = monthKeyFromLabel(mm[1]); if (mes) monthCols.push({ month: mes, cCanc: c, cTaxa: c + 1 }); }
      }
      let r = resumoIdx + 2;
      while (r < rows.length && rows[r][0]) {
        const loja = storeIdForLabel(rows[r][0]);
        if (!loja) break;
        monthCols.forEach(function (mc) {
          resumo[mc.month] = resumo[mc.month] || {};
          resumo[mc.month][loja] = { canc: parseNum(rows[r][mc.cCanc]), taxa: parsePercent(rows[r][mc.cTaxa]) };
        });
        r++;
      }
    }

    for (let r = 0; r < rows.length; r++) {
      const first = (rows[r][0] || '').trim();

      if (/^m[eê]s$/i.test(first) && /pedidos concl/i.test(rows[r].join(',') || '')) {
        let rr = r + 1;
        while (rr < rows.length && rows[rr][0] && !/^\*/.test(rows[rr][0].trim())) {
          const mes = monthKeyFromLabel(rows[rr][0]);
          const loja = storeIdForLabel(rows[rr][1]);
          if (mes && loja) {
            const seenKey = mes + '|' + loja;
            if (!historicoSeen.has(seenKey)) {
              historicoSeen.add(seenKey);
              detalhe[mes] = detalhe[mes] || {};
              detalhe[mes][loja] = {
                canc: parseNum(rows[rr][3]), taxa: parsePercent(rows[rr][4]), reembolso: parseNum(rows[rr][5]),
                origem: rows[rr][6] || '', estagio: rows[rr][7] || ''
              };
              if (loja !== 'total') {
                resumo[mes] = resumo[mes] || {};
                if (!resumo[mes][loja]) resumo[mes][loja] = { canc: parseNum(rows[rr][3]), taxa: parsePercent(rows[rr][4]) };
              }
              if (!periodos[mes]) periodos[mes] = { label: prettyMonthLabel(mes), parcial: false };
            }
          }
          rr++;
        }
        r = rr - 1;
        continue;
      }

      const motivosMatch = /^MOTIVOS\s*—\s*(.+)$/i.exec(first);
      if (motivosMatch) {
        const mesM = monthKeyFromLabel(motivosMatch[1]);
        if (mesM && rows[r + 1] && /^motivo$/i.test((rows[r + 1][0] || '').trim())) {
          motivos[mesM] = parseMotivosBlock(rows, r + 1);
        }
        continue;
      }

      const monthHeaderMatch = /^([A-ZÇ]{3}\s*\d{4})\s*—\s*(.+)$/i.exec(first);
      if (!monthHeaderMatch) continue;
      const mes = monthKeyFromLabel(monthHeaderMatch[1]);
      if (!mes) continue;
      const parcial = /\(parcial\)\s*$/i.test(monthHeaderMatch[2]);
      const label = monthHeaderMatch[2].replace(/\s*\(parcial\)\s*$/i, '').trim();
      periodos[mes] = { label: label, parcial: parcial };

      let rr = r + 1;
      if (!(rows[rr] && /^loja$/i.test((rows[rr][0] || '').trim()))) continue;
      rr++;
      detalhe[mes] = detalhe[mes] || {};
      while (rr < rows.length && rows[rr][0]) {
        const loja = storeIdForLabel(rows[rr][0]);
        if (!loja || loja === 'total') break;
        detalhe[mes][loja] = { canc: parseNum(rows[rr][1]), taxa: parsePercent(rows[rr][2]), reembolso: parseNum(rows[rr][3]), origem: rows[rr][4] || '', estagio: rows[rr][5] || '' };
        rr++;
      }
    }

    const meses = [...new Set(Object.keys(resumo))].sort(function (a, b) { return (MONTH_ORDER_PT[a] ?? 99) - (MONTH_ORDER_PT[b] ?? 99); });
    return { meses: meses, resumo: resumo, detalhe: detalhe, periodos: periodos, motivos: motivos };
  }

  // Lê a aba "Itens Cancelados" -> lista de registros. Mesmo formato usado pelo Delli, Spesso,
  // Garami/Kimura/Ipoke, Pato e Bubbeleh.
  function parseItensCancelados(rows) {
    const registros = [];
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const mes = monthKeyFromDDMMYYYY(row[0]);
      if (!mes) continue;
      const loja = storeIdForLabel(row[1]);
      if (!loja || loja === 'total') continue;
      const item = (row[2] || '').trim();
      if (!item) continue;
      let categoria = (row[3] || '').trim();
      if (!categoria || categoria.toUpperCase() === 'NONE') categoria = 'Outros';
      const tipo = /parcial/i.test(row[4] || '') ? 'Parcial' : 'Total';
      const motivo = (row[6] || '').trim() || 'Não informado';
      registros.push({
        mes: mes, loja: loja, item: item, categoria: categoria, tipo: tipo, motivo: motivo,
        qtde: parseNum(row[7]) || 0, pedidos: parseNum(row[8]) || 0, valor: parseNum(row[9]) || 0
      });
    }
    return registros;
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

  async function loadLive() {
    const [barraRows, zonasulRows] = await Promise.all([
      fetchCsvRowsExport(SHEET_ID, GID_BARRA),
      fetchCsvRowsExport(SHEET_ID, GID_ZONASUL)
    ]);
    const barraData = parseUnitTab(barraRows);
    const zonasulData = parseUnitTab(zonasulRows);
    if (!Object.keys(barraData.closed).length && !Object.keys(zonasulData.closed).length) {
      throw new Error('Nenhum mês fechado encontrado nas abas de loja');
    }
    const DATA = { barra: barraData, zonasul: zonasulData };
    const STORES = [
      { id: 'barra', brand: 'Manekineko', unit: 'Barra da Tijuca', color: '#093F49', closedMonths: Object.keys(barraData.closed) },
      { id: 'zonasul', brand: 'Manekineko', unit: 'Zona Sul', color: '#093F49', closedMonths: Object.keys(zonasulData.closed) }
    ];
    const METRICS = [
      { id: 'gmv', label: 'GMV', fmt: 'money' },
      { id: 'vendas', label: 'Pedidos', fmt: 'int' },
      { id: 'tm', label: 'Ticket Médio', fmt: 'money' },
      { id: 'novos', label: 'Clientes Novos', fmt: 'int' },
      { id: 'visitas', label: 'Visitas Cardápio', fmt: 'int' },
      { id: 'conversao', label: 'Conversão', fmt: 'pct' },
      { id: 'cpo', label: 'CPO', fmt: 'money' },
      { id: 'budget', label: '% Investimento', fmt: 'pct' },
      { id: 'promo', label: 'Promoções + Ads', fmt: 'money' },
      { id: 'subifood', label: 'Sub iFood', fmt: 'money' },
      { id: 'roi', label: 'ROI', fmt: 'money' }
    ];

    let CANCEL = { meses: [], resumo: {}, detalhe: {}, periodos: {}, motivos: {} };
    try {
      CANCEL = parseCancelamentos(await fetchCsvRowsExport(SHEET_ID, GID_CANCELAMENTOS));
    } catch (e) {
      console.warn('[live-sync] Aba "Cancelamentos" indisponível:', e);
    }
    let ITENS_CANCEL = [];
    try {
      ITENS_CANCEL = parseItensCancelados(await fetchCsvRowsExport(SHEET_ID, GID_ITENS_CANCELADOS));
    } catch (e) {
      console.warn('[live-sync] Aba "Itens Cancelados" indisponível:', e);
    }

    return { DATA: DATA, STORES: STORES, METRICS: METRICS, CANCEL: CANCEL, ITENS_CANCEL: ITENS_CANCEL };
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
