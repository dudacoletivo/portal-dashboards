// Sincronização ao vivo do dashboard Pura Pizza & Pura Burguer com a planilha "Pura Pizza &
// Pura Burguer — Performance iFood Nov25-Dez26".
//
// Formato desta planilha: cada aba de loja ("Pura Pizza Leblon/Barra/Botafogo", "Pura Burguer
// Leblon/Barra/Botafogo") traz VÁRIOS blocos empilhados na mesma aba, cada um com seu próprio
// cabeçalho "Métrica" e colunas Nov/25..Dez — um bloco por corte parcial ("── 01-07 ──",
// "── 01-14 ──", "── 01-21 ──") mais um bloco final "── Mês Fechado ──" — mesmo formato da
// planilha da Delli, por isso reaproveitamos aqui o parser de blocos empilhados.
// Há também abas "Consolidado"/"Consolidado Pizza"/"Consolidado Burguer" na planilha, mas elas
// só somam as 3 lojas de cada marca — não lemos essas abas: o próprio dashboard já agrega por
// marca/rede a partir das 6 lojas (seleção simultânea de loja), então ler as 3 abas extras seria
// redundante.
//
// A aba "Cancelamentos" mistura 3 formatos na mesma aba: um bloco "RESUMO MENSAL POR LOJA" e um
// "HISTÓRICO MENSAL NOV/25-AGO/26" (tabela corrida, sem detalhamento de motivo) cobrindo os
// meses mais antigos, seguidos por um bloco por mês mais recente ("SETEMBRO 2026 — 01/09 a
// 30/09", com sub-tabela "Loja" e depois "MOTIVOS — SETEMBRO 2026"). Como o bloco "RESUMO MENSAL
// POR LOJA" é só um resumo redundante dos blocos por mês (mesmos números), ignoramos ele aqui e
// lemos direto o histórico + os blocos por mês, que juntos já cobrem tudo.
//
// E "Pedidos Cancelados": 1 linha por pedido cancelado (não por item — esta planilha não separa
// por item, diferente da Delli), com data/hora/loja/origem/estágio/motivo/GMV/reembolso.
//
// Requer assets/sheets-sync.js e assets/live-status-ui.js já carregados, rodando depois
// do bloco principal do dashboard (STORES/CANCEL/PEDIDOS_CANCEL/renderAll já definidos).
(function () {
  const SHEET_ID = '1iFfdJ7CY_--U-ozvP-ICrPf77egoIo4ZADkRXTRcJFc';
  const GID_PIZZA_LEBLON = '177739888';
  const GID_PIZZA_BARRA = '2047687447';
  const GID_PIZZA_BOTAFOGO = '1760635538';
  const GID_BURGUER_LEBLON = '1904010695';
  const GID_BURGUER_BARRA = '1223421697';
  const GID_BURGUER_BOTAFOGO = '1322936490';
  const GID_CANCELAMENTOS = '2135824184';
  const GID_PEDIDOS_CANCELADOS = '1624043767';

  const MONTH_ABBR_PT = { JAN:'janeiro', FEV:'fevereiro', MAR:'marco', ABR:'abril', MAI:'maio', JUN:'junho', JUL:'julho', AGO:'agosto', SET:'setembro', OUT:'outubro', NOV:'novembro', DEZ:'dezembro' };
  const MONTH_FULL_PT = { JANEIRO:'janeiro', FEVEREIRO:'fevereiro', MARCO:'marco', ABRIL:'abril', MAIO:'maio', JUNHO:'junho', JULHO:'julho', AGOSTO:'agosto', SETEMBRO:'setembro', OUTUBRO:'outubro', NOVEMBRO:'novembro', DEZEMBRO:'dezembro' };

  function stripAccents(s) { return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  // Cabeçalhos de mês nesta planilha vêm abreviados ("Jan", "Fev", ... "Nov/25*"), não por
  // extenso — por isso casa pelas 3 primeiras letras (sem acento). Usado nas colunas dos blocos
  // "Métrica" de cada loja. "Nov/25"/"Dez/25" são o arranque do negócio (dados parciais por
  // natureza) e usam a mesma abreviação de "Nov"/"Dez" de 2026 — como o dashboard não distingue
  // ano dentro da chave de mês, aceitar essas colunas faria o valor de 2025 colidir com o de
  // 2026 (e, se a planilha um dia ganhar colunas "Jan/27".."Dez/27" como a do Sunomono, faria
  // esses placeholders vazios sobrescrever o fechamento real de 2026). Por isso são ignoradas.
  function monthKeyFor(header) {
    const h = stripAccents((header || '').trim().toUpperCase());
    if (/\/25\*?$/.test(h) || /\/27$/.test(h)) return null;
    const abbr = h.slice(0, 3);
    return MONTH_ABBR_PT[abbr] || null;
  }

  // Esta planilha usa 3 formatos diferentes pra mês em textos soltos: "SET 2026", "MAR/26" e
  // "SETEMBRO 2026" — esta função casa qualquer um dos 3.
  function monthKeyFromAny(s) {
    const up = stripAccents((s || '').toUpperCase());
    const m = /([A-Z]{3,9})[\s\/]*\d{2,4}/.exec(up);
    if (!m) return null;
    const word = m[1];
    return MONTH_ABBR_PT[word] || MONTH_FULL_PT[word] || MONTH_ABBR_PT[word.slice(0, 3)] || null;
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

  // Linhas reconhecidas nas abas de loja. A ordem dos testes não importa: cada padrão é
  // específico o bastante para não colidir com os outros.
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

  // Lê uma aba de loja inteira (vários blocos empilhados) -> { semanal, mensal }.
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
    // A planilha já traz a coluna do corte parcial em andamento (ex.: "── 01-21 ──" de
    // dezembro) mesmo quando esse corte ainda não aconteceu — as células ficam em branco, não
    // ausentes. Sem "Pedidos" (vendas) não há dado real pra esse mês/janela; removemos pra não
    // mostrar 0 pedidos/GMV como se fosse um resultado real.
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

  // Mapeia o texto de loja da planilha ("Pura Pizza Leblon", "Subtotal Pura Pizza", "TOTAL
  // GRUPO", ...) pros ids de loja usados no resto do dashboard. Subtotais de marca são
  // ignorados (retorna null) — o dashboard já agrega por marca via seleção simultânea de loja.
  function lojaKeyFor(cell) {
    const n = stripAccents((cell || '').trim().toUpperCase());
    if (/^TOTAL GRUPO/.test(n)) return 'total';
    if (/^SUBTOTAL/.test(n)) return null;
    if (/PIZZA/.test(n) && /LEBLON/.test(n)) return 'pizza-leblon';
    if (/PIZZA/.test(n) && /BARRA/.test(n)) return 'pizza-barra';
    if (/PIZZA/.test(n) && /BOTAFOGO/.test(n)) return 'pizza-botafogo';
    if (/BURGUER/.test(n) && /LEBLON/.test(n)) return 'burguer-leblon';
    if (/BURGUER/.test(n) && /BARRA/.test(n)) return 'burguer-barra';
    if (/BURGUER/.test(n) && /BOTAFOGO/.test(n)) return 'burguer-botafogo';
    return null;
  }

  // Lê a aba "Cancelamentos" -> { meses, resumo, detalhe, motivos, periodos }. Ignora o bloco
  // redundante "RESUMO MENSAL POR LOJA" (ver comentário no topo do arquivo) e lê direto:
  // 1) "HISTÓRICO MENSAL ..." — tabela corrida Mês/Loja/Pedidos concl./Cancelamentos/Taxa %/
  //    Reembolsado/Origem principal/Estágio principal, sem detalhamento de motivo;
  // 2) blocos por mês mais recente ("MÊS 2026 — intervalo" + sub-tabela "Loja", seguido por
  //    "MOTIVOS — MÊS 2026" com 1 coluna por loja + TOTAL, na mesma ordem de STORE_IDS).
  function parseCancelamentos(rows) {
    const resumo = {};
    const detalhe = {};
    const motivos = {};
    const periodos = {};

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const first = (row[0] || '').trim();

      // Bloco 1: tabela corrida "HISTÓRICO MENSAL ...".
      if (/^M[eê]s$/i.test(first) && /^loja$/i.test((row[1] || '').trim())) {
        let rr = r + 1;
        while (rr < rows.length && rows[rr][0]) {
          const row2 = rows[rr];
          const mes = monthKeyFromAny(row2[0]);
          const loja = lojaKeyFor(row2[1]);
          if (mes && loja) {
            resumo[mes] = resumo[mes] || {};
            resumo[mes][loja] = { canc: parseNum(row2[3]), taxa: parseNum(row2[4]) };
            detalhe[mes] = detalhe[mes] || {};
            detalhe[mes][loja] = { reembolso: parseNum(row2[5]), origem: row2[6] || '', estagio: row2[7] || '' };
          }
          rr++;
        }
        continue;
      }

      // Bloco 2: "MOTIVOS — MÊS 2026".
      const motivosMatch = /^MOTIVOS\s*—\s*(.+)$/i.exec(first);
      if (motivosMatch) {
        const mes = monthKeyFromAny(motivosMatch[1]);
        let rr = r + 1;
        if (mes && rows[rr] && /^motivo$/i.test((rows[rr][0] || '').trim())) {
          rr++;
          const list = [];
          while (rr < rows.length && rows[rr][0]) {
            const row2 = rows[rr];
            list.push({
              motivo: row2[0],
              'pizza-leblon': parseNum(row2[1]), 'pizza-barra': parseNum(row2[2]), 'pizza-botafogo': parseNum(row2[3]),
              'burguer-leblon': parseNum(row2[4]), 'burguer-barra': parseNum(row2[5]), 'burguer-botafogo': parseNum(row2[6]),
              total: parseNum(row2[7])
            });
            rr++;
          }
          motivos[mes] = list;
        }
        continue;
      }

      // Bloco 3: cabeçalho de mês "MÊS 2026 — intervalo" (fechado) ou "... (parcial)".
      const monthHeaderMatch = /^(.+?)\s*—\s*(.+)$/.exec(first);
      if (monthHeaderMatch && !/^MOTIVOS/i.test(first)) {
        const mes = monthKeyFromAny(monthHeaderMatch[1]);
        if (mes) {
          // O marcador "(parcial)" pode vir colado no mês ("DEZEMBRO 2026 (parcial) — 01/12 a
          // 10/12") ou no intervalo — por isso testamos a linha inteira, não só um dos lados.
          const parcial = /\(parcial\)/i.test(first);
          const label = monthHeaderMatch[2].replace(/\s*\(parcial\)\s*$/i, '').trim();
          periodos[mes] = { label: label, parcial: parcial };
          let rr = r + 1;
          if (rows[rr] && /^loja$/i.test((rows[rr][0] || '').trim())) {
            rr++;
            while (rr < rows.length && rows[rr][0]) {
              const row2 = rows[rr];
              const loja = lojaKeyFor(row2[0]);
              if (loja) {
                resumo[mes] = resumo[mes] || {};
                resumo[mes][loja] = { canc: parseNum(row2[1]), taxa: parseNum(row2[2]) };
                detalhe[mes] = detalhe[mes] || {};
                detalhe[mes][loja] = { reembolso: parseNum(row2[3]), origem: row2[4] || '', estagio: row2[5] || '' };
              }
              rr++;
            }
          }
        }
      }
    }

    const meses = Object.keys(resumo).sort(function (a, b) {
      return (MONTH_ORDER_INTERNAL[a] || 99) - (MONTH_ORDER_INTERNAL[b] || 99);
    });
    return { meses: meses, resumo: resumo, detalhe: detalhe, motivos: motivos, periodos: periodos };
  }
  const MONTH_ORDER_INTERNAL = { janeiro:1,fevereiro:2,marco:3,abril:4,maio:5,junho:6,julho:7,agosto:8,setembro:9,outubro:10,novembro:11,dezembro:12 };

  // Lê a aba "Pedidos Cancelados" -> lista de registros, 1 por pedido cancelado (não há
  // detalhamento por item nesta planilha). Acumula histórico inteiro; o filtro por loja/mês
  // é feito no próprio dashboard (ver renderCancelPedidos em pura.html).
  function parsePedidosCancelados(rows) {
    const out = [];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((row[0] || '').trim());
      if (!m) continue;
      const loja = lojaKeyFor(row[2]);
      if (!loja || loja === 'total') continue;
      out.push({
        data: m[3] + '-' + m[2] + '-' + m[1],
        dataLabel: row[0].trim(),
        hora: (row[1] || '').trim(),
        loja: loja,
        qtde: parseNum(row[3]) || 0,
        origem: (row[4] || '').trim(),
        estagio: (row[5] || '').trim(),
        motivo: (row[6] || '').trim(),
        gmv: parseNum(row[7]),
        reembolso: parseNum(row[8])
      });
    }
    return out;
  }

  // Esta planilha tem linhas de rótulo de bloco ("── 01-07 ──") com só a coluna A preenchida
  // antes do cabeçalho real ("Métrica") — o endpoint gviz/tq se confunde com isso (colapsa a
  // linha inteira numa única célula), por isso usamos o endpoint de exportação CSV direto, que
  // preserva as colunas corretamente (mesma solução usada no live-sync da Delli).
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
    const storeDefs = [
      { id: 'pizza-leblon', label: 'Pura Pizza — Leblon', brand: 'pizza', regiao: 'Leblon', gid: GID_PIZZA_LEBLON },
      { id: 'pizza-barra', label: 'Pura Pizza — Barra', brand: 'pizza', regiao: 'Barra', gid: GID_PIZZA_BARRA },
      { id: 'pizza-botafogo', label: 'Pura Pizza — Botafogo', brand: 'pizza', regiao: 'Botafogo', gid: GID_PIZZA_BOTAFOGO },
      { id: 'burguer-leblon', label: 'Pura Burguer — Leblon', brand: 'burguer', regiao: 'Leblon', gid: GID_BURGUER_LEBLON },
      { id: 'burguer-barra', label: 'Pura Burguer — Barra', brand: 'burguer', regiao: 'Barra', gid: GID_BURGUER_BARRA },
      { id: 'burguer-botafogo', label: 'Pura Burguer — Botafogo', brand: 'burguer', regiao: 'Botafogo', gid: GID_BURGUER_BOTAFOGO }
    ];

    const rowsByStore = await Promise.all(storeDefs.map(function (s) { return fetchCsvRowsExport(SHEET_ID, s.gid); }));
    const stores = {};
    let anyData = false;
    storeDefs.forEach(function (s, i) {
      const parsed = parseMultiBlockTab(rowsByStore[i]);
      if (Object.keys(parsed.mensal).length || Object.keys(parsed.semanal).length) anyData = true;
      stores[s.id] = { label: s.label, brand: s.brand, regiao: s.regiao, semanal: parsed.semanal, mensal: parsed.mensal };
    });
    if (!anyData) throw new Error('Nenhum mês encontrado nas abas de loja da Pura');

    // Abas de cancelamento são isoladas: se falharem, o resto do dashboard continua normalmente.
    let cancel = { meses: [], resumo: {}, detalhe: {}, motivos: {}, periodos: {} };
    try {
      cancel = parseCancelamentos(await fetchCsvRowsExport(SHEET_ID, GID_CANCELAMENTOS));
    } catch (e) {
      console.warn('[live-sync] Aba "Cancelamentos" indisponível:', e);
    }

    let pedidosCancel = [];
    try {
      pedidosCancel = parsePedidosCancelados(await fetchCsvRowsExport(SHEET_ID, GID_PEDIDOS_CANCELADOS));
    } catch (e) {
      console.warn('[live-sync] Aba "Pedidos Cancelados" indisponível:', e);
    }

    return { stores: stores, cancel: cancel, pedidosCancel: pedidosCancel };
  }

  function init() {
    const ui = createLiveStatusUI();

    async function refresh(isManual) {
      ui.setStatus('loading');
      ui.setBusy(true);
      try {
        const fresh = await loadLive();
        Object.keys(fresh.stores).forEach(function (id) {
          STORES[id] = STORES[id] || { label: fresh.stores[id].label, brand: fresh.stores[id].brand, regiao: fresh.stores[id].regiao, semanal: {}, mensal: {} };
          STORES[id].label = fresh.stores[id].label;
          STORES[id].semanal = STORES[id].semanal || {};
          STORES[id].mensal = STORES[id].mensal || {};
          SheetsSync.mutateObjectInPlace(STORES[id].semanal, fresh.stores[id].semanal);
          SheetsSync.mutateObjectInPlace(STORES[id].mensal, fresh.stores[id].mensal);
        });
        CANCEL.meses = fresh.cancel.meses;
        CANCEL.resumo = fresh.cancel.resumo;
        CANCEL.detalhe = fresh.cancel.detalhe;
        CANCEL.motivos = fresh.cancel.motivos;
        CANCEL.periodos = fresh.cancel.periodos;
        SheetsSync.mutateArrayInPlace(PEDIDOS_CANCEL, fresh.pedidosCancel);
        renderAll();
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
