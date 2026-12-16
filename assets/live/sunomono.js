// Sincronização ao vivo do painel Sunomono com a planilha única "Sunomono — Performance iFood
// Nov25-Dez26" (substitui as 20 planilhas por unidade usadas antes — a partir de agora só esta
// conta pro Sunomono).
//
// Formato desta planilha: cada aba de loja ("Sunomono <Unidade>") traz vários blocos empilhados
// na mesma aba, cada um com seu próprio cabeçalho "Métrica" e colunas Nov/25..Dez — um bloco por
// corte parcial ("── 01-07 ──", "── 01-14 ──", "── 01-21 ──") mais um bloco final "── Mês Fechado
// ──" — mesmo formato das planilhas da Delli/Pura, por isso reaproveitamos aqui o parser de
// blocos empilhados. Não há corte "01-28" nesta planilha (só existia nas planilhas antigas,
// por unidade) — por isso a janela 01-28 foi removida da interface.
// A aba "Consolidado" só soma as 20 lojas — não é lida: o próprio dashboard já agrega a rede
// a partir das 20 lojas (REDE).
// Esta planilha também tem abas "Cancelamentos", "Pedidos Cancelados" e "Itens Cancelados", mas
// o painel do Sunomono ainda não tem uma aba de Cancelamentos — por isso elas não são lidas aqui.
//
// Requer assets/sheets-sync.js e assets/live-status-ui.js já carregados, rodando depois
// do bloco principal do dashboard (DATA/STORE_NAMES/renderXxx já definidos como globais).
(function () {
  const SHEET_ID = '1a_KID1t2mYJI5J9naadgPmTTh5RNv_0--eZIPszJGIk';

  // label usado em DATA/STORE_NAMES no dashboard -> gid da aba correspondente na planilha.
  const UNITS = [
    { label: 'Bangu', gid: '1366902919' },
    { label: 'Barra da Tijuca', gid: '1744550088' },
    { label: 'Campo Grande', gid: '845354095' },
    { label: 'Caxias', gid: '1500724871' },
    { label: 'Centro', gid: '1101488609' },
    { label: 'Copacabana', gid: '136594904' },
    { label: 'Jacarepaguá', gid: '166906357' },
    { label: 'Jardim Oceânico', gid: '1625319295' },
    { label: 'Méier', gid: '820972162' },
    { label: 'Nilópolis', gid: '873945723' },
    { label: 'Niterói', gid: '1364954379' },
    { label: 'Nova Iguaçu', gid: '2144044014' },
    { label: 'Realengo', gid: '1708541675' },
    { label: 'Recreio', gid: '696773300' },
    { label: 'Rio 2', gid: '2050941749' },
    { label: 'São Gonçalo', gid: '1273109124' },
    { label: 'Tijuca', gid: '1841330676' },
    { label: 'Valqueire', gid: '1601439396' },
    { label: 'Vila da Penha', gid: '495119644' },
    { label: 'Zona Sul', gid: '163318489' }
  ];

  // Janela de bloco ("w7"/"w14"/"w21", ver parseBlockLabel) -> rótulo de janela usado em
  // DATA[loja].weekly (mesmo formato '01-07'/'01-14'/'01-21' já usado pelo dashboard).
  const BLOCK_TO_WINDOW = { w7: '01-07', w14: '01-14', w21: '01-21' };
  // Chave do parser de blocos (igual à da Delli/Pura) -> TARGET_KEY usado em DATA no dashboard.
  const METRIC_TO_TARGET = {
    vendas: 'VENDAS', gmv: 'GMV', tm: 'TM', novos: 'NOVOS', visitas: 'VISITAS',
    conversao: 'CONVERSAO', budget: 'BUDGET', promo: 'PROMOADS', subifood: 'SUBIFOOD',
    roi: 'ROI', cpo: 'CPO'
  };

  const MONTH_ABBR_PT = { JAN: 'janeiro', FEV: 'fevereiro', MAR: 'marco', ABR: 'abril', MAI: 'maio', JUN: 'junho', JUL: 'julho', AGO: 'agosto', SET: 'setembro', OUT: 'outubro', NOV: 'novembro', DEZ: 'dezembro' };

  function stripAccents(s) { return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  // Cabeçalhos de mês vêm abreviados ("Jan", "Fev", ... "Nov/25*"), não por extenso — casa pelas
  // 3 primeiras letras (sem acento). O dashboard não distingue ano dentro da chave de mês
  // (só "novembro", "dezembro" etc.), mas a planilha cobre Nov/25-Dez/26 — 14 meses, o que faz
  // novembro/dezembro aparecerem 2x (uma vez como arranque em 2025, outra como fechamento cheio
  // em 2026) e também reserva "Jan/27".."Dez/27" (sempre vazias, de 2027). As colunas "Nov/25"/
  // "Dez/25" (arranque, dados parciais por natureza — ver NOTAS da planilha) e "Jan/27".."Dez/27"
  // (ainda vazias) são ignoradas aqui para não colidir com a chave de 2026 do mesmo nome, que é o
  // fechamento completo que o dashboard deve mostrar.
  function monthKeyFor(header) {
    const h = stripAccents((header || '').trim().toUpperCase());
    if (/\/25\*?$/.test(h) || /\/27$/.test(h)) return null;
    const abbr = h.slice(0, 3);
    return MONTH_ABBR_PT[abbr] || null;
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

  // Linhas reconhecidas nas abas de loja — mesmos rótulos usados nas planilhas da Delli/Pura.
  function metricKeyFor(name) {
    const n = (name || '').trim().toUpperCase();
    if (/^PEDIDOS/.test(n)) return 'vendas';
    if (/^GMV/.test(n)) return 'gmv';
    if (/^TICKET M/.test(n)) return 'tm';
    if (/^CLIENTES NOVOS/.test(n)) return 'novos';
    if (/^CLIENTES RECORRENTES/.test(n)) return 'recorrentes';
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

  // Marca de início de bloco: "── 01-07 ──", "── 01-14 ──", "── 01-21 ──", "── Mês Fechado ──".
  function parseBlockLabel(cell) {
    const s = (cell || '').trim();
    const m = /^──\s*(.+?)\s*──$/.exec(s);
    if (!m) return null;
    const label = m[1].trim();
    const plain = stripAccents(label.toUpperCase());
    if (plain === 'MES FECHADO') return 'CLOSED';
    const wm = /^(\d{1,2})-(\d{1,2})$/.exec(label);
    if (wm) return 'w' + parseInt(wm[2], 10);
    return null;
  }

  // Lê uma aba de loja inteira (vários blocos empilhados) -> { semanal, mensal }, nas mesmas
  // chaves internas (vendas/gmv/tm/...) usadas pelas planilhas da Delli/Pura.
  function parseMultiBlockTab(rows) {
    const semanal = {};
    const mensal = {};
    let blockType = null;
    let cols = null;
    let seenInBlock = null;

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const first = (row[0] || '').trim();

      const blockKind = parseBlockLabel(first);
      if (blockKind) {
        blockType = blockKind;
        cols = null;
        seenInBlock = new Set();
        continue;
      }
      if (/m[eé]trica$/i.test(first)) {
        cols = [];
        for (let c = 1; c < row.length; c++) {
          const mk = monthKeyFor(row[c]);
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

      cols.forEach(function (col) {
        const val = parseNum(row[col.c]);
        if (blockType === 'CLOSED') {
          mensal[col.month] = mensal[col.month] || {};
          mensal[col.month][key] = val;
        } else {
          semanal[col.month] = semanal[col.month] || {};
          semanal[col.month][blockType] = semanal[col.month][blockType] || {};
          semanal[col.month][blockType][key] = val;
        }
      });
    }
    // A planilha já traz a coluna do corte parcial em andamento mesmo quando esse corte ainda
    // não aconteceu — as células ficam em branco, não ausentes. Sem "Pedidos" (vendas) não há
    // dado real pra esse mês/janela; removemos pra não contar 0 pedidos/GMV como resultado real.
    Object.keys(semanal).forEach(function (m) {
      Object.keys(semanal[m]).forEach(function (w) {
        if (semanal[m][w].vendas == null) delete semanal[m][w];
      });
      if (!Object.keys(semanal[m]).length) delete semanal[m];
    });
    Object.keys(mensal).forEach(function (m) {
      if (mensal[m].vendas == null) delete mensal[m];
    });
    return { semanal: semanal, mensal: mensal };
  }

  // Esta planilha tem linhas de rótulo de bloco ("── 01-07 ──") com só a coluna A preenchida
  // antes do cabeçalho real ("Métrica") — o endpoint gviz/tq se confunde com isso (colapsa a
  // linha inteira numa única célula), por isso usamos o endpoint de exportação CSV direto, que
  // preserva as colunas corretamente (mesma solução usada no live-sync da Delli/Pura).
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

  // Converte { semanal, mensal } (chaves internas vendas/gmv/...) no formato DATA[loja] =
  // { weekly, monthly } já esperado pelo resto do dashboard (TARGET_KEYS em maiúsculas).
  function toUnitShape(parsed) {
    const weekly = {};
    Object.keys(METRIC_TO_TARGET).forEach(k => { weekly[METRIC_TO_TARGET[k]] = {}; });
    Object.keys(parsed.semanal).forEach(function (month) {
      const windows = parsed.semanal[month];
      Object.keys(windows).forEach(function (blockType) {
        const windowLabel = BLOCK_TO_WINDOW[blockType];
        if (!windowLabel) return;
        const rec = windows[blockType];
        Object.keys(METRIC_TO_TARGET).forEach(function (srcKey) {
          if (rec[srcKey] == null) return;
          const targetKey = METRIC_TO_TARGET[srcKey];
          weekly[targetKey][windowLabel] = weekly[targetKey][windowLabel] || {};
          weekly[targetKey][windowLabel][month] = rec[srcKey];
        });
      });
    });

    const monthly = {};
    Object.keys(METRIC_TO_TARGET).forEach(k => { monthly[METRIC_TO_TARGET[k]] = {}; });
    Object.keys(parsed.mensal).forEach(function (month) {
      const rec = parsed.mensal[month];
      Object.keys(METRIC_TO_TARGET).forEach(function (srcKey) {
        if (rec[srcKey] == null) return;
        monthly[METRIC_TO_TARGET[srcKey]][month] = rec[srcKey];
      });
    });

    return { weekly: weekly, monthly: monthly };
  }

  async function buildUnit(unit) {
    const rows = await fetchCsvRowsExport(SHEET_ID, unit.gid);
    const parsed = parseMultiBlockTab(rows);
    if (!Object.keys(parsed.mensal).length && !Object.keys(parsed.semanal).length) {
      throw new Error('Nenhum mês encontrado na aba de ' + unit.label);
    }
    return toUnitShape(parsed);
  }

  async function loadLive() {
    const results = await Promise.allSettled(UNITS.map(u => buildUnit(u)));
    const DATA_FRESH = {};
    let okCount = 0;
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') { DATA_FRESH[UNITS[i].label] = r.value; okCount++; }
      else console.warn('[live-sync] Falha ao carregar unidade ' + UNITS[i].label + ':', r.reason);
    });
    // Exige uma maioria clara das 20 unidades OK — algumas falhas isoladas (rede/planilha)
    // não devem jogar o painel inteiro de volta pro snapshot.
    if (okCount < UNITS.length * 0.6) throw new Error(`Só ${okCount} de ${UNITS.length} unidades carregaram — abortando para manter o snapshot.`);
    return DATA_FRESH;
  }

  function rerenderAll() {
    // syncMonthSegs primeiro: redescobre os meses reais em DATA (que acabou de ser atualizado
    // via Object.assign) e reconstrói os 3 filtros de mês + o seletor de comparação antes de
    // qualquer renderXxx() rodar — senão os filtros ficam presos no tamanho antigo.
    ['syncMonthSegs', 'renderDashFechado', 'renderDashParcial', 'renderInvest', 'renderParcial', 'renderProjecao'].forEach(fn => {
      if (typeof window[fn] === 'function') { try { window[fn](); } catch (e) { console.error(fn + ' falhou:', e); } }
    });
  }

  function init() {
    const ui = createLiveStatusUI();

    async function refresh(isManual) {
      ui.setStatus('loading');
      ui.setBusy(true);
      try {
        const fresh = await loadLive();
        // Object.assign (não mutateObjectInPlace): unidade que falhou nesta rodada mantém
        // o valor anterior (snapshot ou última busca OK) em vez de sumir de DATA/STORE_NAMES.
        Object.assign(DATA, fresh);
        rerenderAll();
        ui.setStatus('live');
      } catch (e) {
        console.warn('[live-sync] Falha ao buscar dados da planilha, mantendo snapshot embutido:', e);
        ui.setStatus('snapshot', isManual ? 'falha ao atualizar' : 'sem conexão com a planilha');
      } finally {
        ui.setBusy(false);
      }
    }

    ui.onRefreshClick(() => refresh(true));
    refresh(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
