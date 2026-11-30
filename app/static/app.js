'use strict';
/* FSAE DB Manager - frontend (JavaScript puro, sem dependências externas) */

// ------------------------------------------------------------------ utilidades
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const q = s => '"' + String(s).replaceAll('"', '""') + '"';            // identificador
const lit = s => "'" + String(s).replaceAll("'", "''") + "'";           // literal
const qt = t => 'public.' + q(t);

const state = {
  tables: [], roles: [], roleRows: null, conn: 'A', history: [],
  base: localStorage.getItem('fsae_sid') || (() => {
    const v = Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('fsae_sid', v);
    return v;
  })(),
};
const sid = () => state.base + ':' + state.conn;
const tableInfo = n => state.tables.find(t => t.name === n);

async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: { 'X-Session': sid() } };
  if (opts.json !== undefined) {
    o.method = 'POST'; o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.json);
  }
  if (opts.form) { o.method = 'POST'; o.body = opts.form; }
  try {
    const r = await fetch(path, o);
    if ((r.headers.get('content-type') || '').includes('json')) return await r.json();
    return r.ok ? { ok: true, text: await r.text() } : { ok: false, error: 'HTTP ' + r.status };
  } catch (e) {
    return { ok: false, error: 'Falha de rede: ' + e.message };
  }
}

function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (isErr ? ' err' : ''); t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, isErr ? 7000 : 3200);
}

function setState(st) {
  if (!st) return;
  $('#userPill').textContent = st.user ? 'usuário: ' + st.user : '—';
  const labels = { idle: 'sem transação', in_transaction: 'em transação', failed: 'transação abortada: execute ROLLBACK', active: 'executando', unknown: '?' };
  const p = $('#txPill');
  p.textContent = labels[st.tx] || st.tx; p.className = 'pill tx-' + st.tx;
}

// ------------------------------------------------------------------ renderização de resultados
function cell(v) {
  if (v === null || v === undefined) return '<td class="null">NULL</td>';
  if (typeof v === 'object') return '<td>' + esc(JSON.stringify(v)) + '</td>';
  return '<td title="' + esc(v) + '">' + esc(v) + '</td>';
}
function tableHtml(columns, rows) {
  return '<div class="tablewrap"><table class="data"><thead><tr>' + columns.map(c => '<th>' + esc(c) + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(cell).join('') + '</tr>').join('') + '</tbody></table></div>';
}
function renderResults(host, results) {
  host._last = null;
  host.innerHTML = results.map(r => {
    const stmt = '<pre class="stmt">' + esc(r.sql.length > 220 ? r.sql.slice(0, 220) + '…' : r.sql) + '</pre>';
    if (!r.ok) return '<div class="res">' + stmt + '<div class="errmsg">' + esc(r.error) + (r.code ? '\n(SQLSTATE ' + esc(r.code) + ')' : '') + '</div></div>';
    if (r.columns.length) host._last = r;
    const meta = (r.columns.length ? r.rows.length + ' linha(s)' : (r.rowcount >= 0 ? r.rowcount + ' linha(s) afetada(s)' : '')) +
      ' · ' + esc(r.status || '') + ' · ' + r.ms + ' ms' + (r.truncated ? ' · resultado cortado nas primeiras linhas' : '');
    return '<div class="res">' + stmt + (r.columns.length ? tableHtml(r.columns, r.rows) : '') + '<div class="meta ok">' + meta + '</div></div>';
  }).join('');
}
function downloadCsv(columns, rows, name) {
  const f = v => v === null || v === undefined ? '' : '"' + String(typeof v === 'object' ? JSON.stringify(v) : v).replaceAll('"', '""') + '"';
  const text = [columns.map(f).join(',')].concat(rows.map(r => r.map(f).join(','))).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

// ------------------------------------------------------------------ execução de SQL
async function runSQL(text) {
  const r = await api('/api/sql', { json: { sql: text } });
  if (!r.ok) { toast(r.error || 'Erro ao executar', true); return []; }
  setState(r.state);
  for (const x of r.results) state.history.unshift({ conn: state.conn, sql: x.sql, ok: x.ok, tx: r.state.tx, err: x.error });
  state.history.length = Math.min(state.history.length, 150);
  renderHistory();
  if (r.results.some(x => x.ok && !x.columns.length)) refreshMeta();
  return r.results;
}
function renderHistory() {
  const h = $('#hist');
  if (!h) return;
  h.innerHTML = state.history.map(e => '<div class="' + (e.ok ? '' : 'bad') + '">[' + e.conn + ' · ' + esc(e.tx) + '] ' +
    esc(e.sql.replace(/\s+/g, ' ').slice(0, 160)) + (e.ok ? '' : '  → ' + esc(e.err)) + '</div>').join('') || '<span class="hint">Nenhum comando ainda.</span>';
}

function makeRunner(host, opts = {}) {
  host.innerHTML = '<div class="card">' +
    (opts.examples ? '<div class="field wide" style="margin-bottom:8px"><label>Exemplos prontos</label><select class="ex"><option value="">Escolha um exemplo…</option>' +
      opts.examples.map((e, i) => '<option value="' + i + '">' + esc(e.t) + '</option>').join('') + '</select></div>' : '') +
    '<textarea class="sql" spellcheck="false" placeholder="Escreva SQL aqui. Ctrl+Enter executa (somente o trecho selecionado, se houver)."></textarea>' +
    '<div class="btns"><button class="primary run">Executar</button><button class="explain">EXPLAIN</button><button class="analyze" title="Executa o comando de verdade">EXPLAIN ANALYZE</button>' +
    '<button class="csv">Baixar resultado (CSV)</button><button class="clear">Limpar</button>' +
    (opts.upload ? '<label class="hint">ou carregue um arquivo .sql: <input type="file" class="sqlfile" accept=".sql,.txt"></label>' : '') +
    '</div><div class="out"></div></div>';
  const ta = $('textarea', host), out = $('.out', host);
  const current = () => {
    const sel = ta.value.substring(ta.selectionStart, ta.selectionEnd).trim();
    return sel || ta.value.trim();
  };
  const api_ = {
    set(t) { ta.value = t; ta.focus(); },
    async run(textOverride) {
      const text = textOverride || current();
      if (!text) return;
      const btn = $('.run', host); btn.disabled = true;
      const results = await runSQL(text);
      btn.disabled = false;
      renderResults(out, results);
    },
  };
  $('.run', host).onclick = () => api_.run();
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); api_.run(); } });
  $('.explain', host).onclick = () => { const t = current().replace(/;\s*$/, ''); if (t) api_.run('EXPLAIN ' + t); };
  $('.analyze', host).onclick = () => {
    const t = current().replace(/;\s*$/, '');
    if (!t) return;
    if (/^\s*(insert|update|delete|merge)/i.test(t) && !confirm('EXPLAIN ANALYZE executa o comando de verdade. Continuar?')) return;
    api_.run('EXPLAIN ANALYZE ' + t);
  };
  $('.csv', host).onclick = () => {
    if (!out._last) return toast('Execute uma consulta que retorne linhas primeiro.', true);
    downloadCsv(out._last.columns, out._last.rows, 'resultado.csv');
  };
  $('.clear', host).onclick = () => { ta.value = ''; out.innerHTML = ''; };
  const ex = $('.ex', host);
  if (ex) ex.onchange = () => { if (ex.value !== '') api_.set(opts.examples[+ex.value].sql); };
  const file = $('.sqlfile', host);
  if (file) file.onchange = async () => { if (file.files[0]) { api_.set(await file.files[0].text()); toast('Arquivo carregado no editor. Clique em Executar.'); } };
  return api_;
}

// ------------------------------------------------------------------ assistente de formulários -> SQL
function fieldHtml(f, id) {
  const l = '<label for="' + id + '">' + esc(f.l) + '</label>';
  const k = 'data-k="' + f.k + '"';
  switch (f.t) {
    case 'table': {
      const ts = state.tables.filter(t => f.views || t.kind === 'table');
      return '<div class="field">' + l + '<select id="' + id + '" ' + k + '>' + (f.all ? '<option value="*">(todas as tabelas)</option>' : '') +
        ts.map(t => '<option>' + esc(t.name) + '</option>').join('') + '</select></div>';
    }
    case 'role':
      return '<div class="field">' + l + '<select id="' + id + '" ' + k + '>' + state.roles.map(r => '<option>' + esc(r) + '</option>').join('') + '</select></div>';
    case 'select':
      return '<div class="field">' + l + '<select id="' + id + '" ' + k + '>' + f.o.map(o => '<option>' + esc(o) + '</option>').join('') + '</select></div>';
    case 'area':
      return '<div class="field wide">' + l + '<textarea id="' + id + '" ' + k + ' rows="4" class="sql" placeholder="' + esc(f.ph || '') + '"></textarea></div>';
    case 'check':
      return '<div class="field check"><input type="checkbox" id="' + id + '" ' + k + '><label for="' + id + '">' + esc(f.l) + '</label></div>';
    case 'multi':
      return '<div class="field wide"><label>' + esc(f.l) + '</label><div class="checks">' +
        f.o.map(o => '<label><input type="checkbox" data-multi="' + f.k + '" value="' + esc(o) + '">' + esc(o) + '</label>').join('') + '</div></div>';
    default:
      return '<div class="field' + (f.wide ? ' wide' : '') + '">' + l + '<input id="' + id + '" ' + k + ' placeholder="' + esc(f.ph || '') + '" autocomplete="off"></div>';
  }
}
function makeAssistant(host, ops, runner) {
  host.className = 'card';
  host.innerHTML = '<div class="row"><div class="field wide"><label>Assistente: escolha a operação, preencha e gere o SQL</label><select class="op">' +
    ops.map((o, i) => '<option value="' + i + '">' + esc(o.label) + '</option>').join('') +
    '</select></div></div><div class="row fields" style="margin-top:8px"></div><div class="hint op-hint"></div>' +
    '<div class="btns"><button class="primary gen">Gerar SQL no editor</button><button class="genrun">Gerar e executar</button></div>';
  const sel = $('.op', host), box = $('.fields', host);
  let uid = 0;
  const collect = () => {
    const v = {};
    $$('[data-k]', box).forEach(el => { v[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value.trim(); });
    $$('[data-multi]', box).forEach(el => { (v[el.dataset.multi] = v[el.dataset.multi] || []); if (el.checked) v[el.dataset.multi].push(el.value); });
    return v;
  };
  const render = keep => {
    const op = ops[sel.value];
    box.innerHTML = op.f.map(f => fieldHtml(f, 'f' + (++uid))).join('');
    $('.op-hint', host).textContent = op.h || '';
    if (keep) {
      $$('[data-k]', box).forEach(el => {
        if (keep[el.dataset.k] === undefined) return;
        if (el.type === 'checkbox') el.checked = keep[el.dataset.k]; else el.value = keep[el.dataset.k];
      });
      $$('[data-multi]', box).forEach(el => { el.checked = (keep[el.dataset.multi] || []).includes(el.value); });
    }
  };
  const gen = run => { runner.set(ops[sel.value].b(collect())); if (run) runner.run(); };
  sel.onchange = () => render();
  $('.gen', host).onclick = () => gen(false);
  $('.genrun', host).onclick = () => gen(true);
  document.addEventListener('meta', () => render(collect()));
  render();
}

// ------------------------------------------------------------------ metadados
let metaBusy = false;
async function refreshMeta() {
  if (metaBusy) return;
  metaBusy = true;
  const [s, r] = await Promise.all([api('/api/schema'), api('/api/roles')]);
  metaBusy = false;
  if (!s.ok) { toast('Não foi possível ler o esquema: ' + (s.error || ''), true); return; }
  state.tables = s.tables;
  state.roleRows = r.ok ? r : null;
  state.roles = r.ok ? r.rows.map(x => x[0]) : [];
  document.dispatchEvent(new Event('meta'));
}

// ------------------------------------------------------------------ aba: Esquema
function buildSchema() {
  const h = $('#tab-schema');
  h.innerHTML = '<h2>Esquema do banco</h2><p class="lead">Tabelas, colunas, chaves e restrições do schema <code>public</code>, lidas direto do catálogo do PostgreSQL. Abra uma tabela para ver sua estrutura.</p>' +
    '<div class="btns"><button id="schRefresh">Atualizar</button><label class="hint"><input type="checkbox" id="schSeed" checked> com dados de exemplo</label>' +
    '<button id="schReset" class="danger">Recriar banco do zero</button></div><div class="tables" id="schList"></div>';
  $('#schRefresh').onclick = refreshMeta;
  $('#schReset').onclick = async () => {
    if (!confirm('Isto apaga TODAS as tabelas e dados do schema public e recria o esquema do plano. Continuar?')) return;
    const r = await api('/api/reset', { json: { seed: $('#schSeed').checked } });
    if (!r.ok) return toast(r.error, true);
    toast('Banco recriado.'); setState((await api('/api/state'))); refreshMeta();
  };
  document.addEventListener('meta', () => {
    $('#schList').innerHTML = state.tables.map(t => {
      const cols = t.columns.map(c => '<tr><td>' + esc(c.name) + (t.pk.includes(c.name) ? '<span class="tag pk">PK</span>' : '') +
        (c.identity ? '<span class="tag">identity</span>' : '') + '</td><td>' + esc(c.type) + (c.notnull ? ' <span class="tag">NOT NULL</span>' : '') +
        (c.default && !c.identity ? '<div class="hint">default ' + esc(c.default) + '</div>' : '') + '</td></tr>').join('');
      const cons = t.constraints.map(c => '<div class="cons">' + esc(c.name) + ': ' + esc(c.def) + '</div>').join('');
      const idx = t.indexes.map(i => '<div class="cons">' + esc(i.def) + '</div>').join('');
      return '<details class="tcard"><summary><span class="n">' + esc(t.name) + '</span><span class="c">' + (t.kind !== 'table' ? t.kind + ' · ' : '') +
        t.columns.length + ' col · ' + (t.rows ?? '?') + ' lin</span></summary><div class="body"><table>' + cols + '</table>' + cons + idx + '</div></details>';
    }).join('') || '<p class="hint">Nenhuma tabela. Use a aba DDL ou recrie o banco.</p>';
  });
}

// ------------------------------------------------------------------ aba: DDL
const ine = v => v.ine ? 'IF NOT EXISTS ' : '';
const ife = v => v.ie ? 'IF EXISTS ' : '';
const casc = v => v.cascade ? ' CASCADE' : '';
const DDL_OPS = [
  { label: 'CREATE TABLE', h: 'Escreva as colunas e restrições como dentro dos parênteses do CREATE TABLE.',
    f: [{ k: 'nome', l: 'Nome da tabela', ph: 'equipamento' }, { k: 'ine', l: 'IF NOT EXISTS', t: 'check' },
      { k: 'cols', l: 'Colunas e restrições', t: 'area', ph: 'id_equipamento INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,\nnome VARCHAR(80) NOT NULL,\nid_projeto INTEGER REFERENCES projeto (id_projeto)' }],
    b: v => 'CREATE TABLE ' + ine(v) + qt(v.nome) + ' (\n' + v.cols + '\n);' },
  { label: 'ALTER TABLE: adicionar coluna', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'coluna', l: 'Nova coluna' }, { k: 'tipo', l: 'Tipo', ph: 'VARCHAR(40)' }, { k: 'extra', l: 'Restrições', ph: "NOT NULL DEFAULT 'N/A'", wide: true }],
    b: v => 'ALTER TABLE ' + qt(v.tabela) + ' ADD COLUMN ' + q(v.coluna) + ' ' + v.tipo + (v.extra ? ' ' + v.extra : '') + ';' },
  { label: 'ALTER TABLE: remover coluna', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'coluna', l: 'Coluna' }, { k: 'cascade', l: 'CASCADE', t: 'check' }],
    b: v => 'ALTER TABLE ' + qt(v.tabela) + ' DROP COLUMN ' + q(v.coluna) + casc(v) + ';' },
  { label: 'ALTER TABLE: renomear coluna', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'coluna', l: 'Coluna atual' }, { k: 'novo', l: 'Novo nome' }],
    b: v => 'ALTER TABLE ' + qt(v.tabela) + ' RENAME COLUMN ' + q(v.coluna) + ' TO ' + q(v.novo) + ';' },
  { label: 'ALTER TABLE: alterar tipo da coluna', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'coluna', l: 'Coluna' }, { k: 'tipo', l: 'Novo tipo', ph: 'TEXT' }, { k: 'using', l: 'USING (opcional)', ph: 'coluna::integer', wide: true }],
    b: v => 'ALTER TABLE ' + qt(v.tabela) + ' ALTER COLUMN ' + q(v.coluna) + ' TYPE ' + v.tipo + (v.using ? ' USING ' + v.using : '') + ';' },
  { label: 'ALTER TABLE: NOT NULL / DEFAULT', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'coluna', l: 'Coluna' }, { k: 'acao', l: 'Ação', t: 'select', o: ['SET NOT NULL', 'DROP NOT NULL', 'SET DEFAULT', 'DROP DEFAULT'] }, { k: 'valor', l: 'Valor do DEFAULT', ph: "'ATIVO'" }],
    b: v => 'ALTER TABLE ' + qt(v.tabela) + ' ALTER COLUMN ' + q(v.coluna) + ' ' + v.acao + (v.acao === 'SET DEFAULT' ? ' ' + v.valor : '') + ';' },
  { label: 'ALTER TABLE: adicionar restrição', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'nome', l: 'Nome da restrição', ph: 'ck_massa_positiva' }, { k: 'def', l: 'Definição', ph: 'CHECK (massa > 0)', wide: true }],
    b: v => 'ALTER TABLE ' + qt(v.tabela) + ' ADD CONSTRAINT ' + q(v.nome) + ' ' + v.def + ';' },
  { label: 'ALTER TABLE: remover restrição', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'nome', l: 'Nome da restrição' }, { k: 'cascade', l: 'CASCADE', t: 'check' }],
    b: v => 'ALTER TABLE ' + qt(v.tabela) + ' DROP CONSTRAINT ' + q(v.nome) + casc(v) + ';' },
  { label: 'ALTER TABLE: renomear tabela', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'novo', l: 'Novo nome' }],
    b: v => 'ALTER TABLE ' + qt(v.tabela) + ' RENAME TO ' + q(v.novo) + ';' },
  { label: 'CREATE INDEX', f: [{ k: 'nome', l: 'Nome do índice', ph: 'idx_peca_status' }, { k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'cols', l: 'Colunas', ph: 'status, id_projeto' },
    { k: 'metodo', l: 'Método', t: 'select', o: ['btree', 'hash', 'gin', 'gist', 'brin'] }, { k: 'where', l: 'WHERE parcial (opcional)', ph: "status = 'ATIVO'" }, { k: 'uniq', l: 'UNIQUE', t: 'check' }],
    b: v => 'CREATE ' + (v.uniq ? 'UNIQUE ' : '') + 'INDEX ' + q(v.nome) + ' ON ' + qt(v.tabela) + ' USING ' + v.metodo + ' (' + v.cols + ')' + (v.where ? ' WHERE ' + v.where : '') + ';' },
  { label: 'CREATE VIEW / MATERIALIZED VIEW', f: [{ k: 'nome', l: 'Nome da view', ph: 'v_estoque_critico' }, { k: 'mat', l: 'MATERIALIZED', t: 'check' }, { k: 'sel', l: 'Consulta (SELECT)', t: 'area', ph: 'SELECT * FROM estoque_material WHERE quantidade_disponivel < quantidade_minima' }],
    b: v => 'CREATE ' + (v.mat ? 'MATERIALIZED ' : 'OR REPLACE ') + 'VIEW ' + qt(v.nome) + ' AS\n' + v.sel.replace(/;\s*$/, '') + ';' },
  { label: 'CREATE SEQUENCE', f: [{ k: 'nome', l: 'Nome' }, { k: 'inicio', l: 'START WITH', ph: '1' }, { k: 'inc', l: 'INCREMENT BY', ph: '1' }],
    b: v => 'CREATE SEQUENCE ' + qt(v.nome) + ' START WITH ' + (v.inicio || 1) + ' INCREMENT BY ' + (v.inc || 1) + ';' },
  { label: 'CREATE TYPE (ENUM)', f: [{ k: 'nome', l: 'Nome do tipo', ph: 'status_peca' }, { k: 'vals', l: 'Valores separados por vírgula', ph: 'EM_PROJETO, EM_FABRICACAO, APROVADA', wide: true }],
    b: v => 'CREATE TYPE ' + qt(v.nome) + ' AS ENUM (' + v.vals.split(',').map(x => lit(x.trim())).join(', ') + ');' },
  { label: 'COMMENT ON', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'coluna', l: 'Coluna (vazio = tabela)' }, { k: 'txt', l: 'Comentário', wide: true }],
    b: v => 'COMMENT ON ' + (v.coluna ? 'COLUMN ' + qt(v.tabela) + '.' + q(v.coluna) : 'TABLE ' + qt(v.tabela)) + ' IS ' + lit(v.txt) + ';' },
  { label: 'TRUNCATE', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'restart', l: 'RESTART IDENTITY', t: 'check' }, { k: 'cascade', l: 'CASCADE', t: 'check' }],
    b: v => 'TRUNCATE TABLE ' + qt(v.tabela) + (v.restart ? ' RESTART IDENTITY' : '') + casc(v) + ';' },
  { label: 'DROP (tabela, view, índice…)', h: 'Cuidado: DROP é permanente (a menos que esteja dentro de uma transação aberta).',
    f: [{ k: 'tipo', l: 'Objeto', t: 'select', o: ['TABLE', 'VIEW', 'MATERIALIZED VIEW', 'INDEX', 'SEQUENCE', 'TYPE', 'FUNCTION', 'TRIGGER'] }, { k: 'nome', l: 'Nome (com ON tabela para TRIGGER)' }, { k: 'ie', l: 'IF EXISTS', t: 'check' }, { k: 'cascade', l: 'CASCADE', t: 'check' }],
    b: v => 'DROP ' + v.tipo + ' ' + ife(v) + (v.tipo === 'TRIGGER' ? v.nome : qt(v.nome)) + casc(v) + ';' },
];
const DDL_EXAMPLES = [
  { t: 'Tabela + índice + view', sql: `CREATE TABLE equipamento (
  id_equipamento INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome VARCHAR(80) NOT NULL,
  id_projeto INTEGER REFERENCES projeto (id_projeto) ON DELETE SET NULL,
  data_aquisicao DATE DEFAULT CURRENT_DATE
);
CREATE INDEX idx_equipamento_projeto ON equipamento (id_projeto);
CREATE VIEW v_pecas_resumo AS
  SELECT pr.nome AS projeto, s.nome AS subsistema, count(*) AS pecas, sum(pe.massa) AS massa_kg
  FROM peca pe
  JOIN subsistema s ON s.id_subsistema = pe.id_subsistema
  JOIN projeto pr ON pr.id_projeto = pe.id_projeto
  GROUP BY pr.nome, s.nome;
SELECT * FROM v_pecas_resumo;` },
  { t: 'ALTER TABLE em sequência', sql: `ALTER TABLE equipamento ADD COLUMN numero_serie VARCHAR(40);
ALTER TABLE equipamento ADD CONSTRAINT uq_equipamento_serie UNIQUE (numero_serie);
ALTER TABLE equipamento ALTER COLUMN nome TYPE VARCHAR(120);
ALTER TABLE equipamento RENAME COLUMN data_aquisicao TO data_compra;` },
  { t: 'Função + trigger (data de atualização do estoque)', sql: `CREATE OR REPLACE FUNCTION trg_estoque_atualiza() RETURNS trigger AS $$
BEGIN
  NEW.ultima_atualizacao := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_estoque BEFORE UPDATE ON estoque_material
  FOR EACH ROW EXECUTE FUNCTION trg_estoque_atualiza();` },
  { t: 'Limpar os objetos de exemplo', sql: `DROP TRIGGER IF EXISTS trg_estoque ON estoque_material;
DROP FUNCTION IF EXISTS trg_estoque_atualiza();
DROP VIEW IF EXISTS v_pecas_resumo;
DROP TABLE IF EXISTS equipamento;` },
];
function buildDdl() {
  const h = $('#tab-ddl');
  h.innerHTML = '<h2>DDL: definição da estrutura</h2><p class="lead">CREATE, ALTER, DROP, TRUNCATE, índices, views, tipos e funções. Use o assistente para gerar o comando, revise no editor e execute. O esquema é atualizado automaticamente.</p><div id="ddlAssist"></div><div id="ddlRunner"></div>';
  const runner = makeRunner($('#ddlRunner'), { examples: DDL_EXAMPLES });
  makeAssistant($('#ddlAssist'), DDL_OPS, runner);
}

// ------------------------------------------------------------------ aba: DML
const DML_OPS = [
  { label: 'INSERT', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'cols', l: 'Colunas', ph: 'nome, descricao', wide: true }, { k: 'vals', l: 'Linhas (uma tupla por linha)', t: 'area', ph: "('Piloto', 'Pilota do carro'),\n('Treinador', 'Prepara a equipe')" }, { k: 'ret', l: 'RETURNING *', t: 'check' }],
    b: v => 'INSERT INTO ' + qt(v.tabela) + (v.cols ? ' (' + v.cols + ')' : '') + '\nVALUES\n' + v.vals.replace(/[,;]\s*$/, '') + (v.ret ? '\nRETURNING *' : '') + ';' },
  { label: 'UPDATE', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'set', l: 'SET', ph: "status = 'APROVADA', revisao = 'B'", wide: true }, { k: 'where', l: 'WHERE', ph: "id_peca = 'CH 20010'", wide: true }, { k: 'ret', l: 'RETURNING *', t: 'check' }],
    b: v => (v.where ? '' : '-- ATENÇÃO: sem WHERE todas as linhas serão atualizadas\n') + 'UPDATE ' + qt(v.tabela) + '\nSET ' + v.set + (v.where ? '\nWHERE ' + v.where : '') + (v.ret ? '\nRETURNING *' : '') + ';' },
  { label: 'DELETE', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'where', l: 'WHERE', ph: "status = 'CONCLUIDA'", wide: true }, { k: 'ret', l: 'RETURNING *', t: 'check' }],
    b: v => (v.where ? '' : '-- ATENÇÃO: sem WHERE todas as linhas serão excluídas\n') + 'DELETE FROM ' + qt(v.tabela) + (v.where ? '\nWHERE ' + v.where : '') + (v.ret ? '\nRETURNING *' : '') + ';' },
  { label: 'UPSERT (INSERT … ON CONFLICT)', f: [{ k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'cols', l: 'Colunas', ph: 'nome, descricao', wide: true }, { k: 'vals', l: 'Linhas', t: 'area', ph: "('Membro', 'Atualizado via upsert')" }, { k: 'conf', l: 'Colunas do conflito', ph: 'nome' }, { k: 'acao', l: 'Ação', t: 'select', o: ['DO UPDATE (todas as colunas não-chave)', 'DO NOTHING'] }],
    b: v => {
      const cols = v.cols.split(',').map(c => c.trim()).filter(Boolean), conf = v.conf.split(',').map(c => c.trim());
      const upd = cols.filter(c => !conf.includes(c)).map(c => q(c) + ' = EXCLUDED.' + q(c)).join(', ');
      return 'INSERT INTO ' + qt(v.tabela) + ' (' + v.cols + ')\nVALUES\n' + v.vals.replace(/[,;]\s*$/, '') + '\nON CONFLICT (' + v.conf + ') ' + (v.acao.startsWith('DO NOTHING') || !upd ? 'DO NOTHING' : 'DO UPDATE SET ' + upd) + '\nRETURNING *;';
    } },
];
const DML_EXAMPLES = [
  { t: 'INSERT de várias linhas', sql: "INSERT INTO cargo (nome, descricao) VALUES\n  ('Piloto', 'Pilota do carro nas provas dinâmicas'),\n  ('Treinador', 'Prepara a equipe')\nRETURNING *;" },
  { t: 'INSERT ... SELECT', sql: "INSERT INTO conta (nome, tipo)\nSELECT 'Reserva ' || ano, 'RESERVA' FROM projeto\nRETURNING *;" },
  { t: 'UPSERT (ON CONFLICT DO UPDATE)', sql: "INSERT INTO cargo (nome, descricao) VALUES ('Membro', 'Integrante de subsistema (atualizado)')\nON CONFLICT (nome) DO UPDATE SET descricao = EXCLUDED.descricao\nRETURNING *;" },
  { t: 'UPDATE com RETURNING', sql: "UPDATE estoque_material\nSET quantidade_disponivel = quantidade_minima, ultima_atualizacao = now()\nWHERE quantidade_disponivel < quantidade_minima\nRETURNING *;" },
  { t: 'UPDATE ... FROM', sql: "UPDATE peca p SET status = 'APROVADA'\nFROM peca_fabricada f\nWHERE f.id_peca = p.id_peca AND f.custo_fabricacao IS NOT NULL AND p.status = 'EM_FABRICACAO'\nRETURNING p.id_peca, p.status;" },
  { t: 'DELETE com RETURNING', sql: "DELETE FROM contrapartida WHERE status = 'CONCLUIDA' RETURNING *;" },
  { t: 'MERGE (PostgreSQL 15+)', sql: "MERGE INTO estoque_material e\nUSING (VALUES (1, 10.000), (2, 30.000)) AS n(id_material, qtd)\nON e.id_material = n.id_material\nWHEN MATCHED THEN\n  UPDATE SET quantidade_disponivel = e.quantidade_disponivel + n.qtd, ultima_atualizacao = now()\nWHEN NOT MATCHED THEN\n  INSERT (id_material, quantidade_disponivel) VALUES (n.id_material, n.qtd);" },
  { t: 'Violar uma restrição (CHECK)', sql: "-- Deve falhar: massa negativa viola ck da tabela peca\nUPDATE peca SET massa = -1 WHERE id_peca = 'CH 20010';" },
  { t: 'Violar uma chave estrangeira', sql: "-- Deve falhar: projeto 999 não existe\nINSERT INTO subsistema (id_projeto, nome) VALUES (999, 'Aerodinâmica');" },
];
const dml = { table: '', offset: 0, data: null };
function buildDml() {
  const h = $('#tab-dml');
  h.innerHTML = '<h2>DML: manipulação de dados</h2><p class="lead">Navegue pelas linhas, insira, edite e exclua com formulários. Abaixo, o assistente e o editor SQL cobrem INSERT, UPDATE, DELETE, UPSERT e MERGE.</p>' +
    '<div class="card"><div class="row"><div class="field"><label for="dmlTable">Tabela</label><select id="dmlTable"></select></div>' +
    '<div class="field wide"><label for="dmlWhere">Filtro (cláusula WHERE)</label><input id="dmlWhere" placeholder="status = \'ATIVO\'"></div>' +
    '<div class="field"><label for="dmlOrder">Ordenar por</label><select id="dmlOrder"></select></div>' +
    '<div class="field"><label for="dmlDir">Direção</label><select id="dmlDir"><option value="asc">crescente</option><option value="desc">decrescente</option></select></div>' +
    '<div class="field"><label for="dmlLimit">Linhas por página</label><select id="dmlLimit"><option>25</option><option selected>50</option><option>200</option></select></div>' +
    '<button id="dmlLoad" class="primary">Carregar</button><button id="dmlNew">+ Nova linha</button></div>' +
    '<div class="hint" id="dmlMeta" style="margin:8px 0"></div><div id="dmlGrid"></div>' +
    '<div class="btns"><button id="dmlPrev">‹ Anterior</button><button id="dmlNext">Próxima ›</button></div></div>' +
    '<div id="dmlAssist"></div><div id="dmlRunner"></div>';
  const runner = makeRunner($('#dmlRunner'), { examples: DML_EXAMPLES });
  makeAssistant($('#dmlAssist'), DML_OPS, runner);
  $('#dmlLoad').onclick = () => { dml.offset = 0; loadGrid(); };
  $('#dmlTable').onchange = () => { dml.table = $('#dmlTable').value; dml.offset = 0; fillOrder(); loadGrid(); };
  $('#dmlPrev').onclick = () => { dml.offset = Math.max(0, dml.offset - +$('#dmlLimit').value); loadGrid(); };
  $('#dmlNext').onclick = () => { dml.offset += +$('#dmlLimit').value; loadGrid(); };
  $('#dmlWhere').addEventListener('keydown', e => { if (e.key === 'Enter') $('#dmlLoad').click(); });
  $('#dmlNew').onclick = () => openRowDialog('insert');
  document.addEventListener('meta', () => {
    const sel = $('#dmlTable'), cur = dml.table || sel.value;
    sel.innerHTML = state.tables.map(t => '<option value="' + esc(t.name) + '">' + esc(t.name) + (t.kind !== 'table' ? ' (' + t.kind + ')' : '') + '</option>').join('');
    if (state.tables.some(t => t.name === cur)) sel.value = cur;
    dml.table = sel.value; fillOrder();
    if ($('#tab-dml').classList.contains('active') || !dml.data) loadGrid();
  });
}
function fillOrder() {
  const t = tableInfo(dml.table);
  $('#dmlOrder').innerHTML = '<option value="">(padrão)</option>' + (t ? t.columns.map(c => '<option>' + esc(c.name) + '</option>').join('') : '');
}
async function loadGrid() {
  if (!dml.table) { $('#dmlGrid').innerHTML = '<p class="hint">Sem tabelas.</p>'; return; }
  const p = new URLSearchParams({ limit: $('#dmlLimit').value, offset: dml.offset, where: $('#dmlWhere').value, order: $('#dmlOrder').value, dir: $('#dmlDir').value });
  const r = await api('/api/table/' + encodeURIComponent(dml.table) + '?' + p);
  setState(r.state);
  if (!r.ok) { $('#dmlGrid').innerHTML = '<div class="errmsg">' + esc(r.error) + '</div>'; $('#dmlMeta').textContent = ''; return; }
  dml.data = r;
  const t = tableInfo(dml.table), editable = t && t.kind === 'table' && t.pk.length > 0;
  $('#dmlNew').disabled = !(t && t.kind === 'table');
  $('#dmlMeta').textContent = r.total + ' linha(s) no total · mostrando ' + (r.rows.length ? dml.offset + 1 : 0) + '–' + (dml.offset + r.rows.length) +
    (editable ? '' : ' · somente leitura (sem chave primária)');
  $('#dmlPrev').disabled = dml.offset === 0;
  $('#dmlNext').disabled = dml.offset + r.rows.length >= r.total;
  $('#dmlGrid').innerHTML = '<div class="tablewrap"><table class="data"><thead><tr>' + (editable ? '<th>Ações</th>' : '') +
    r.columns.map(c => '<th>' + esc(c) + (t.pk.includes(c) ? ' 🔑' : '') + '</th>').join('') + '</tr></thead><tbody>' +
    r.rows.map((row, i) => '<tr>' + (editable ? '<td class="act"><button data-edit="' + i + '">Editar</button><button class="danger" data-del="' + i + '">Excluir</button></td>' : '') +
      row.map(cell).join('') + '</tr>').join('') + '</tbody></table></div>';
  $$('[data-edit]', $('#dmlGrid')).forEach(b => b.onclick = () => openRowDialog('update', r.rows[+b.dataset.edit]));
  $$('[data-del]', $('#dmlGrid')).forEach(b => b.onclick = async () => {
    const row = r.rows[+b.dataset.del], pk = {};
    t.pk.forEach(k => { pk[k] = row[r.columns.indexOf(k)]; });
    if (!confirm('Excluir a linha ' + JSON.stringify(pk) + '?')) return;
    const res = await api('/api/table/' + encodeURIComponent(dml.table) + '/delete', { json: { pk } });
    setState(res.state);
    if (!res.ok) return toast(res.error, true);
    toast('Linha excluída (' + res.status + ').'); loadGrid(); refreshMeta();
  });
}
function openRowDialog(mode, row) {
  const t = tableInfo(dml.table), dlg = $('#rowDialog'), form = $('#rowForm');
  const cols = dml.data.columns;
  const fields = t.columns.filter(c => c.identity !== 'a' || mode === 'update');
  form.innerHTML = '<h3 style="margin-top:0">' + (mode === 'insert' ? 'Nova linha' : 'Editar linha') + ': ' + esc(t.name) + '</h3>' +
    fields.map((c, i) => {
      const orig = row ? row[cols.indexOf(c.name)] : null;
      const val = orig === null || orig === undefined ? '' : (typeof orig === 'object' ? JSON.stringify(orig) : orig);
      const dis = c.identity === 'a' ? ' disabled' : '';
      const ph = mode === 'insert' ? (c.default ? 'padrão: ' + c.default : (c.notnull ? 'obrigatório' : 'NULL')) : 'NULL';
      const big = /^text/.test(c.type) ? '<textarea rows="2" data-col="' + esc(c.name) + '" data-orig="' + esc(val) + '"' + dis + ' placeholder="' + esc(ph) + '">' + esc(val) + '</textarea>'
        : '<input data-col="' + esc(c.name) + '" data-orig="' + esc(val) + '" value="' + esc(val) + '"' + dis + ' placeholder="' + esc(ph) + '" ' + (c.type === 'date' ? 'type="date"' : '') + '>';
      return '<div class="f"><label>' + esc(c.name) + ' · ' + esc(c.type) + (c.notnull ? ' · NOT NULL' : '') + (t.pk.includes(c.name) ? ' · PK' : '') + '</label>' + big + '</div>';
    }).join('') + '<div class="errmsg" id="rowErr" hidden></div><div class="actions"><button type="button" id="rowCancel">Cancelar</button><button type="button" class="primary" id="rowSave">Salvar</button></div>';
  $('#rowCancel').onclick = () => dlg.close();
  $('#rowSave').onclick = async () => {
    const values = {};
    $$('[data-col]', form).forEach(el => {
      if (el.disabled) return;
      if (mode === 'insert') values[el.dataset.col] = el.value;
      else if (el.value !== el.dataset.orig) values[el.dataset.col] = el.value;
    });
    let res;
    if (mode === 'insert') res = await api('/api/table/' + encodeURIComponent(t.name) + '/insert', { json: { values } });
    else {
      const pk = {}; t.pk.forEach(k => { pk[k] = row[cols.indexOf(k)]; });
      if (!Object.keys(values).length) return dlg.close();
      res = await api('/api/table/' + encodeURIComponent(t.name) + '/update', { json: { pk, values } });
    }
    setState(res.state);
    if (!res.ok) { const e = $('#rowErr'); e.textContent = res.error; e.hidden = false; return; }
    dlg.close(); toast((mode === 'insert' ? 'Inserido' : 'Atualizado') + ' (' + res.status + ').'); loadGrid(); refreshMeta();
  };
  dlg.showModal();
}

// ------------------------------------------------------------------ aba: DQL
const DQL_OPS = [
  { label: 'SELECT (filtros, agrupamento, ordem)', f: [{ k: 'tabela', l: 'Tabela / view', t: 'table', views: true }, { k: 'cols', l: 'Colunas', ph: '* ou status, count(*) AS total', wide: true },
    { k: 'where', l: 'WHERE', ph: "status = 'APROVADA'", wide: true }, { k: 'group', l: 'GROUP BY', ph: 'status' }, { k: 'having', l: 'HAVING', ph: 'count(*) > 1' },
    { k: 'order', l: 'ORDER BY', ph: 'total DESC' }, { k: 'limit', l: 'LIMIT', ph: '100' }, { k: 'distinct', l: 'DISTINCT', t: 'check' }],
    b: v => 'SELECT ' + (v.distinct ? 'DISTINCT ' : '') + (v.cols || '*') + '\nFROM ' + qt(v.tabela) + (v.where ? '\nWHERE ' + v.where : '') + (v.group ? '\nGROUP BY ' + v.group : '') +
      (v.having ? '\nHAVING ' + v.having : '') + (v.order ? '\nORDER BY ' + v.order : '') + (v.limit ? '\nLIMIT ' + (Number(v.limit) || 100) : '') + ';' },
  { label: 'JOIN entre duas tabelas', h: 'As tabelas recebem os apelidos a e b.', f: [{ k: 't1', l: 'Tabela a', t: 'table', views: true }, { k: 'tipo', l: 'Tipo de junção', t: 'select', o: ['INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'CROSS JOIN'] }, { k: 't2', l: 'Tabela b', t: 'table', views: true },
    { k: 'on', l: 'ON', ph: 'b.id_projeto = a.id_projeto', wide: true }, { k: 'cols', l: 'Colunas', ph: 'a.*, b.nome AS nome_b', wide: true }, { k: 'where', l: 'WHERE' }, { k: 'order', l: 'ORDER BY' }, { k: 'limit', l: 'LIMIT', ph: '100' }],
    b: v => 'SELECT ' + (v.cols || '*') + '\nFROM ' + qt(v.t1) + ' a\n' + v.tipo + ' ' + qt(v.t2) + ' b' + (v.tipo === 'CROSS JOIN' ? '' : ' ON ' + (v.on || 'TRUE')) +
      (v.where ? '\nWHERE ' + v.where : '') + (v.order ? '\nORDER BY ' + v.order : '') + (v.limit ? '\nLIMIT ' + (Number(v.limit) || 100) : '') + ';' },
];
const DQL_EXAMPLES = [
  { t: 'Pessoas e seus cargos (JOIN + string_agg)', sql: "SELECT p.nome, p.curso, string_agg(c.nome, ', ' ORDER BY c.nome) AS cargos\nFROM pessoa p\nLEFT JOIN pessoa_cargo pc ON pc.cpf = p.cpf\nLEFT JOIN cargo c ON c.id_cargo = pc.id_cargo\nGROUP BY p.cpf, p.nome, p.curso\nORDER BY p.nome;" },
  { t: 'Membros ativos e tempo de equipe', sql: "SELECT nome, curso, data_entrada, age(current_date, data_entrada) AS tempo_na_equipe\nFROM pessoa\nWHERE data_saida IS NULL\nORDER BY data_entrada;" },
  { t: 'Peças por projeto e subsistema', sql: "SELECT pr.nome AS projeto, s.nome AS subsistema, pe.id_peca, pe.nome, pe.tipo_peca, pe.massa, pe.status\nFROM peca pe\nJOIN subsistema s ON s.id_subsistema = pe.id_subsistema\nJOIN projeto pr ON pr.id_projeto = pe.id_projeto\nORDER BY pr.nome, s.nome, pe.id_peca;" },
  { t: 'BOM hierárquico (WITH RECURSIVE)', sql: "WITH RECURSIVE bom AS (\n  SELECT p.id_peca, p.nome, 0 AS nivel, 1::numeric AS qtd_total, p.id_peca::text AS caminho\n  FROM peca p\n  WHERE NOT EXISTS (SELECT 1 FROM composicao_peca c WHERE c.id_peca_filho = p.id_peca)\n    AND EXISTS (SELECT 1 FROM composicao_peca c WHERE c.id_peca_pai = p.id_peca)\n  UNION ALL\n  SELECT f.id_peca, f.nome, b.nivel + 1, b.qtd_total * c.quantidade, b.caminho || ' > ' || f.id_peca\n  FROM bom b\n  JOIN composicao_peca c ON c.id_peca_pai = b.id_peca\n  JOIN peca f ON f.id_peca = c.id_peca_filho\n)\nSELECT repeat('    ', nivel) || id_peca AS peca, nome, nivel, qtd_total, caminho\nFROM bom\nORDER BY caminho;" },
  { t: 'Massa por subsistema do projeto FRT-2026', sql: "SELECT s.nome AS subsistema, count(*) AS pecas, round(sum(pe.massa), 3) AS massa_kg\nFROM peca pe\nJOIN subsistema s ON s.id_subsistema = pe.id_subsistema\nWHERE pe.id_projeto = (SELECT id_projeto FROM projeto WHERE nome = 'FRT-2026')\nGROUP BY s.nome\nORDER BY massa_kg DESC;" },
  { t: 'Custo e horas de fabricação por subsistema', sql: "SELECT s.nome AS subsistema, count(*) AS pecas_fabricadas,\n       sum(f.custo_fabricacao) AS custo_total, sum(f.tempo_fabricacao) AS horas_total\nFROM peca_fabricada f\nJOIN peca pe USING (id_peca)\nJOIN subsistema s ON s.id_subsistema = pe.id_subsistema\nGROUP BY s.nome\nORDER BY custo_total DESC NULLS LAST;" },
  { t: 'Materiais abaixo do estoque mínimo', sql: "SELECT m.nome, e.quantidade_disponivel, e.quantidade_minima,\n       e.quantidade_minima - e.quantidade_disponivel AS faltante, e.localizacao\nFROM estoque_material e\nJOIN material m USING (id_material)\nWHERE e.quantidade_disponivel < e.quantidade_minima;" },
  { t: 'Materiais usados por peça e fornecedores', sql: "SELECT pe.id_peca, pe.nome AS peca, m.nome AS material, pm.quantidade_utilizada, f.nome_fantasia AS fornecedor\nFROM peca_fabricada_material pm\nJOIN peca pe ON pe.id_peca = pm.id_peca\nJOIN material m ON m.id_material = pm.id_material\nLEFT JOIN fornecedor_material fm ON fm.id_material = m.id_material\nLEFT JOIN fornecedor f ON f.id_fornecedor = fm.id_fornecedor\nORDER BY pe.id_peca;" },
  { t: 'Gasto por fornecedor (GROUP BY + HAVING)', sql: "SELECT f.nome_fantasia, count(DISTINCT c.id_compra) AS compras,\n       sum(ic.quantidade * ic.valor_unitario - ic.desconto) AS total\nFROM fornecedor f\nJOIN compra c ON c.id_fornecedor = f.id_fornecedor\nJOIN item_compra ic ON ic.id_compra = c.id_compra\nGROUP BY f.id_fornecedor, f.nome_fantasia\nHAVING sum(ic.quantidade * ic.valor_unitario - ic.desconto) > 1000\nORDER BY total DESC;" },
  { t: 'Ranking de fornecedores (window function)', sql: "SELECT f.nome_fantasia, sum(c.valor_total) AS total_comprado,\n       rank() OVER (ORDER BY sum(c.valor_total) DESC) AS posicao,\n       round(100 * sum(c.valor_total) / sum(sum(c.valor_total)) OVER (), 1) AS pct_do_total\nFROM fornecedor f\nJOIN compra c USING (id_fornecedor)\nGROUP BY f.id_fornecedor, f.nome_fantasia;" },
  { t: 'Compras cujo total difere da soma dos itens', sql: "SELECT c.id_compra, c.numero_nota_fiscal, c.valor_total,\n       sum(ic.quantidade * ic.valor_unitario - ic.desconto) AS soma_itens\nFROM compra c\nJOIN item_compra ic USING (id_compra)\nGROUP BY c.id_compra\nHAVING c.valor_total <> sum(ic.quantidade * ic.valor_unitario - ic.desconto);" },
  { t: 'Patrocínios e contrapartidas pendentes', sql: "SELECT pt.nome AS patrocinador, p.modalidade, p.valor_estimado, p.status,\n       count(c.id_contrapartida) FILTER (WHERE c.status = 'PENDENTE') AS contrapartidas_pendentes\nFROM patrocinio p\nJOIN patrocinador pt USING (id_patrocinador)\nLEFT JOIN contrapartida c USING (id_patrocinio)\nGROUP BY pt.nome, p.id_patrocinio, p.modalidade, p.valor_estimado, p.status\nORDER BY p.status, pt.nome;" },
  { t: 'Fluxo de caixa mensal por conta', sql: "SELECT ct.nome AS conta, date_trunc('month', t.data_transacao)::date AS mes,\n       sum(t.valor) FILTER (WHERE t.tipo = 'ENTRADA') AS entradas,\n       sum(t.valor) FILTER (WHERE t.tipo = 'SAIDA') AS saidas\nFROM transacao_financeira t\nJOIN conta ct USING (id_conta)\nGROUP BY 1, 2\nORDER BY 1, 2;" },
  { t: 'Testes e peças ensaiadas', sql: "SELECT pe.id_peca, pe.nome, t.nome AS teste, t.data_teste, t.quebras, t.conclusoes\nFROM peca_teste pt\nJOIN peca pe USING (id_peca)\nJOIN teste t USING (id_teste)\nORDER BY t.data_teste;" },
  { t: 'Peças sem documentação (NOT EXISTS)', sql: "SELECT pe.id_peca, pe.nome\nFROM peca pe\nWHERE NOT EXISTS (SELECT 1 FROM documento d WHERE d.id_peca = pe.id_peca)\nORDER BY pe.id_peca;" },
  { t: 'Catálogo: colunas e tipos do schema public', sql: "SELECT table_name, ordinal_position, column_name, data_type, is_nullable\nFROM information_schema.columns\nWHERE table_schema = 'public'\nORDER BY table_name, ordinal_position;" },
];
function buildDql() {
  const h = $('#tab-dql');
  h.innerHTML = '<h2>DQL: consultas</h2><p class="lead">Consultas gerais e específicas. Escolha um exemplo pronto sobre o seu esquema, monte um SELECT ou JOIN no assistente, ou escreva o seu. EXPLAIN mostra o plano de execução; o resultado pode ser baixado em CSV.</p><div id="dqlAssist"></div><div id="dqlRunner"></div>';
  const runner = makeRunner($('#dqlRunner'), { examples: DQL_EXAMPLES });
  makeAssistant($('#dqlAssist'), DQL_OPS, runner);
}

// ------------------------------------------------------------------ aba: DTL
const DTL_EXAMPLES = [
  { t: 'Transação com ROLLBACK', sql: "BEGIN;\nUPDATE conta SET saldo = saldo - 1000 WHERE id_conta = 1;\nSELECT id_conta, nome, saldo FROM conta ORDER BY id_conta;\nROLLBACK;\nSELECT id_conta, nome, saldo FROM conta ORDER BY id_conta;" },
  { t: 'Transação com COMMIT (transferência entre contas)', sql: "BEGIN;\nUPDATE conta SET saldo = saldo - 500 WHERE id_conta = 1;\nUPDATE conta SET saldo = saldo + 500 WHERE id_conta = 2;\nCOMMIT;\nSELECT id_conta, nome, saldo FROM conta ORDER BY id_conta;" },
  { t: 'Savepoint 1/2: provocar um erro', sql: "-- O script para no erro e a transação fica abortada. Depois use o exemplo 2/2.\nBEGIN;\nINSERT INTO cargo (nome, descricao) VALUES ('Piloto', 'Pilota do carro');\nSAVEPOINT sp1;\nINSERT INTO cargo (nome, descricao) VALUES ('Piloto', 'duplicado: viola UNIQUE');" },
  { t: 'Savepoint 2/2: recuperar e confirmar', sql: "ROLLBACK TO SAVEPOINT sp1;\nINSERT INTO cargo (nome, descricao) VALUES ('Treinador', 'Prepara a equipe');\nCOMMIT;\nSELECT * FROM cargo ORDER BY id_cargo;" },
  { t: 'Nível de isolamento em uma transação', sql: "BEGIN ISOLATION LEVEL REPEATABLE READ;\nSHOW transaction_isolation;\nSELECT count(*) FROM pessoa;\n-- Faça um INSERT na conexão B e repita o SELECT aqui: a contagem não muda.\n-- Termine com COMMIT.", },
];
function buildDtl() {
  const h = $('#tab-dtl');
  h.innerHTML = '<h2>DTL: controle de transações</h2><p class="lead">A conexão escolhida no topo mantém a sessão PostgreSQL aberta entre os comandos, então BEGIN, SAVEPOINT, COMMIT e ROLLBACK funcionam de verdade. Use as conexões A e B ao mesmo tempo para observar isolamento e bloqueios.</p>' +
    '<div class="card"><div class="txbar"><div class="field"><label for="txIso">Isolamento</label><select id="txIso"><option>READ COMMITTED</option><option>REPEATABLE READ</option><option>SERIALIZABLE</option></select></div>' +
    '<div class="field check"><input type="checkbox" id="txRO"><label for="txRO">READ ONLY</label></div>' +
    '<button class="primary" data-act="begin">BEGIN</button><button data-act="commit">COMMIT</button><button class="danger" data-act="rollback">ROLLBACK</button>' +
    '<div class="field"><label for="txSp">Savepoint</label><input id="txSp" value="sp1" size="10"></div>' +
    '<button data-act="sp">SAVEPOINT</button><button data-act="rbsp">ROLLBACK TO</button><button data-act="rel">RELEASE</button></div>' +
    '<div class="txbar" style="margin-top:12px"><div class="field"><label for="txLockT">Tabela</label><select id="txLockT"></select></div>' +
    '<div class="field"><label for="txLockM">Modo de bloqueio</label><select id="txLockM"><option>ACCESS SHARE</option><option>ROW SHARE</option><option>ROW EXCLUSIVE</option><option>SHARE</option><option>SHARE ROW EXCLUSIVE</option><option>EXCLUSIVE</option><option selected>ACCESS EXCLUSIVE</option></select></div>' +
    '<button data-act="lock">LOCK TABLE</button></div>' +
    '<p class="hint">Comandos esperando bloqueio falham após 15 s (lock_timeout) e cada comando tem limite de 60 s. Se a transação for abortada por erro, só ROLLBACK ou ROLLBACK TO SAVEPOINT a recuperam.</p></div>' +
    '<div id="dtlRunner"></div>' +
    '<details class="card"><summary><b>Roteiro: ver o isolamento com duas conexões</b></summary><ol>' +
    '<li>Conexão A: <code>BEGIN ISOLATION LEVEL REPEATABLE READ;</code> e depois <code>SELECT saldo FROM conta WHERE id_conta = 1;</code></li>' +
    '<li>Troque para a conexão B (seletor no topo) e execute <code>UPDATE conta SET saldo = saldo + 100 WHERE id_conta = 1;</code> (autocommit: já confirmado).</li>' +
    '<li>Volte à A e repita o SELECT: o valor antigo continua. Em READ COMMITTED o novo valor apareceria.</li>' +
    '<li>Para ver bloqueio: na A, faça <code>BEGIN; UPDATE conta SET saldo = 0 WHERE id_conta = 2;</code> e, na B, tente atualizar a mesma linha. A B espera até a A fazer COMMIT/ROLLBACK (ou estoura o lock_timeout).</li></ol></details>' +
    '<div class="card"><h3 style="margin-top:0">Histórico da sessão</h3><div class="history" id="hist"></div></div>';
  const runner = makeRunner($('#dtlRunner'), { examples: DTL_EXAMPLES });
  $$('[data-act]', h).forEach(b => b.onclick = () => {
    const sp = $('#txSp').value.trim() || 'sp1', act = b.dataset.act;
    const sqlText = {
      begin: 'BEGIN ISOLATION LEVEL ' + $('#txIso').value + ($('#txRO').checked ? ' READ ONLY' : '') + ';',
      commit: 'COMMIT;', rollback: 'ROLLBACK;', sp: 'SAVEPOINT ' + q(sp) + ';', rbsp: 'ROLLBACK TO SAVEPOINT ' + q(sp) + ';', rel: 'RELEASE SAVEPOINT ' + q(sp) + ';',
      lock: 'LOCK TABLE ' + qt($('#txLockT').value) + ' IN ' + $('#txLockM').value + ' MODE;',
    }[act];
    runner.set(sqlText); runner.run();
  });
  document.addEventListener('meta', () => {
    $('#txLockT').innerHTML = state.tables.filter(t => t.kind === 'table').map(t => '<option>' + esc(t.name) + '</option>').join('');
  });
  renderHistory();
}

// ------------------------------------------------------------------ aba: DCL
const PRIVS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
const privList = v => (v.privs && v.privs.length ? v.privs.join(', ') : 'ALL PRIVILEGES');
const onTables = v => v.tabela === '*' ? 'ALL TABLES IN SCHEMA public' : 'TABLE ' + qt(v.tabela);
const DCL_OPS = [
  { label: 'CREATE ROLE (usuário ou grupo)', h: 'LOGIN transforma o papel em usuário; sem LOGIN ele serve como grupo de permissões.',
    f: [{ k: 'nome', l: 'Nome', ph: 'leitor_fsae' }, { k: 'senha', l: 'Senha (opcional)' }, { k: 'login', l: 'LOGIN', t: 'check' }, { k: 'su', l: 'SUPERUSER', t: 'check' }, { k: 'cdb', l: 'CREATEDB', t: 'check' }, { k: 'crole', l: 'CREATEROLE', t: 'check' }],
    b: v => 'CREATE ROLE ' + q(v.nome) + ' WITH ' + [v.login ? 'LOGIN' : 'NOLOGIN', v.su ? 'SUPERUSER' : 'NOSUPERUSER', v.cdb ? 'CREATEDB' : 'NOCREATEDB', v.crole ? 'CREATEROLE' : 'NOCREATEROLE'].join(' ') + (v.senha ? ' PASSWORD ' + lit(v.senha) : '') + ';' },
  { label: 'ALTER ROLE', f: [{ k: 'role', l: 'Papel', t: 'role' }, { k: 'opc', l: 'Opções', ph: "NOLOGIN  |  PASSWORD 'nova'  |  CONNECTION LIMIT 5", wide: true }],
    b: v => 'ALTER ROLE ' + q(v.role) + ' WITH ' + v.opc + ';' },
  { label: 'GRANT em tabela', f: [{ k: 'privs', l: 'Privilégios (nenhum marcado = ALL)', t: 'multi', o: PRIVS }, { k: 'tabela', l: 'Tabela', t: 'table', all: true, views: true }, { k: 'role', l: 'Para o papel', t: 'role' }, { k: 'wgo', l: 'WITH GRANT OPTION', t: 'check' }],
    b: v => 'GRANT ' + privList(v) + ' ON ' + onTables(v) + ' TO ' + q(v.role) + (v.wgo ? ' WITH GRANT OPTION' : '') + ';' },
  { label: 'GRANT por coluna', f: [{ k: 'privs', l: 'Privilégios', t: 'multi', o: ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] }, { k: 'cols', l: 'Colunas', ph: 'cpf, nome, curso' }, { k: 'tabela', l: 'Tabela', t: 'table' }, { k: 'role', l: 'Para o papel', t: 'role' }],
    b: v => 'GRANT ' + (v.privs.length ? v.privs : ['SELECT']).map(p => p + ' (' + v.cols + ')').join(', ') + ' ON TABLE ' + qt(v.tabela) + ' TO ' + q(v.role) + ';' },
  { label: 'REVOKE em tabela', f: [{ k: 'privs', l: 'Privilégios (nenhum marcado = ALL)', t: 'multi', o: PRIVS }, { k: 'tabela', l: 'Tabela', t: 'table', all: true, views: true }, { k: 'role', l: 'Do papel', t: 'role' }, { k: 'cascade', l: 'CASCADE', t: 'check' }],
    b: v => 'REVOKE ' + privList(v) + ' ON ' + onTables(v) + ' FROM ' + q(v.role) + casc(v) + ';' },
  { label: 'GRANT / REVOKE de papel (pertencimento a grupo)', f: [{ k: 'acao', l: 'Ação', t: 'select', o: ['GRANT', 'REVOKE'] }, { k: 'grupo', l: 'Papel/grupo', t: 'role' }, { k: 'membro', l: 'Membro', t: 'role' }],
    b: v => v.acao === 'GRANT' ? 'GRANT ' + q(v.grupo) + ' TO ' + q(v.membro) + ';' : 'REVOKE ' + q(v.grupo) + ' FROM ' + q(v.membro) + ';' },
  { label: 'GRANT em schema', f: [{ k: 'privs', l: 'Privilégios', t: 'multi', o: ['USAGE', 'CREATE'] }, { k: 'role', l: 'Para o papel', t: 'role' }],
    b: v => 'GRANT ' + (v.privs.length ? v.privs.join(', ') : 'USAGE') + ' ON SCHEMA public TO ' + q(v.role) + ';' },
  { label: 'ALTER DEFAULT PRIVILEGES (tabelas futuras)', f: [{ k: 'privs', l: 'Privilégios', t: 'multi', o: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] }, { k: 'role', l: 'Para o papel', t: 'role' }],
    b: v => 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ' + (v.privs.length ? v.privs.join(', ') : 'SELECT') + ' ON TABLES TO ' + q(v.role) + ';' },
  { label: 'DROP ROLE', h: 'Se o papel tiver privilégios, use antes DROP OWNED BY (inclusa neste comando).', f: [{ k: 'role', l: 'Papel', t: 'role' }],
    b: v => 'DROP OWNED BY ' + q(v.role) + ';\nDROP ROLE ' + q(v.role) + ';' },
];
const DCL_EXAMPLES = [
  { t: '1. Criar papel somente leitura', sql: "CREATE ROLE leitor_fsae WITH LOGIN PASSWORD 'troque_esta_senha';\nGRANT USAGE ON SCHEMA public TO leitor_fsae;\nGRANT SELECT ON ALL TABLES IN SCHEMA public TO leitor_fsae;" },
  { t: '2. Testar leitura como esse papel', sql: "SET ROLE leitor_fsae;\nSELECT current_user;\nSELECT count(*) FROM pessoa;\nRESET ROLE;" },
  { t: '3. Tentar escrever como leitor (deve falhar)', sql: "SET ROLE leitor_fsae;\nINSERT INTO cargo (nome) VALUES ('Teste');\n-- depois execute: RESET ROLE;" },
  { t: '4. Restringir por coluna', sql: "REVOKE SELECT ON pessoa FROM leitor_fsae;\nGRANT SELECT (cpf, nome, curso) ON pessoa TO leitor_fsae;\nSET ROLE leitor_fsae;\nSELECT cpf, nome, curso FROM pessoa;\nRESET ROLE;" },
  { t: '5. Row-Level Security', sql: "ALTER TABLE projeto ENABLE ROW LEVEL SECURITY;\nCREATE POLICY so_em_andamento ON projeto FOR SELECT TO leitor_fsae USING (status = 'EM_ANDAMENTO');\nSET ROLE leitor_fsae;\nSELECT * FROM projeto;\nRESET ROLE;" },
  { t: '6. Desfazer RLS', sql: "DROP POLICY IF EXISTS so_em_andamento ON projeto;\nALTER TABLE projeto DISABLE ROW LEVEL SECURITY;" },
  { t: '7. Limpar o papel de exemplo', sql: "RESET ROLE;\nDROP OWNED BY leitor_fsae;\nDROP ROLE leitor_fsae;" },
];
function buildDcl() {
  const h = $('#tab-dcl');
  h.innerHTML = '<h2>DCL: controle de acesso</h2><p class="lead">Crie papéis, conceda e revogue privilégios e teste o efeito: “Executar como” aplica <code>SET ROLE</code> na conexão atual e a matriz mostra o que cada papel pode fazer em cada tabela.</p>' +
    '<div class="card"><h3 style="margin-top:0">Papéis do servidor</h3><div id="dclRoles"></div></div>' +
    '<div class="card"><div class="row"><div class="field"><label for="dclAs">Executar como</label><select id="dclAs"></select></div><button id="dclSet">SET ROLE</button><button id="dclReset">RESET ROLE</button>' +
    '<div class="field"><label for="dclMat">Matriz de privilégios do papel</label><select id="dclMat"></select></div><button id="dclMatBtn" class="primary">Ver matriz</button></div><div id="dclMatrix" style="margin-top:10px"></div></div>' +
    '<div id="dclAssist"></div><div id="dclRunner"></div>';
  const runner = makeRunner($('#dclRunner'), { examples: DCL_EXAMPLES });
  makeAssistant($('#dclAssist'), DCL_OPS, runner);
  $('#dclSet').onclick = () => { runner.set('SET ROLE ' + q($('#dclAs').value) + ';'); runner.run(); };
  $('#dclReset').onclick = () => { runner.set('RESET ROLE;'); runner.run(); };
  $('#dclMatBtn').onclick = async () => {
    const r = await api('/api/privileges?role=' + encodeURIComponent($('#dclMat').value));
    if (!r.ok) return ($('#dclMatrix').innerHTML = '<div class="errmsg">' + esc(r.error) + '</div>');
    $('#dclMatrix').innerHTML = '<div class="tablewrap"><table class="data"><thead><tr><th>tabela</th>' + r.privileges.map(p => '<th>' + p + '</th>').join('') + '</tr></thead><tbody>' +
      r.rows.map(row => '<tr><td>' + esc(row[0]) + '</td>' + row.slice(1).map(x => '<td class="' + (x ? 'yes' : 'no') + '">' + (x ? '✔' : '·') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  };
  document.addEventListener('meta', () => {
    const opts = state.roles.map(r => '<option>' + esc(r) + '</option>').join('');
    const a = $('#dclAs').value, m = $('#dclMat').value;
    $('#dclAs').innerHTML = opts; $('#dclMat').innerHTML = opts;
    if (state.roles.includes(a)) $('#dclAs').value = a;
    if (state.roles.includes(m)) $('#dclMat').value = m;
    const rr = state.roleRows;
    $('#dclRoles').innerHTML = rr ? tableHtml(['papel', 'superuser', 'login', 'createdb', 'createrole', 'inherit', 'limite conexões', 'membro de'],
      rr.rows.map(x => x.map((v, i) => i === 7 ? (v || []).join(', ') : v))) : '<p class="hint">Não foi possível ler os papéis.</p>';
  });
}

// ------------------------------------------------------------------ aba: Bulk
function buildBulk() {
  const h = $('#tab-bulk');
  h.innerHTML = '<h2>Carga em bulk</h2><p class="lead">Envie um CSV ou JSON (lista de objetos) para uma tabela. Os dados vão para uma tabela temporária via <code>COPY</code> e depois para a tabela de destino com <code>INSERT … SELECT</code>, tudo em uma transação: se uma linha falhar, nada é gravado.</p>' +
    '<div class="card"><div class="row"><div class="field"><label for="bkTable">Tabela de destino</label><select id="bkTable"></select></div>' +
    '<div class="field"><label for="bkDelim">Separador (CSV)</label><select id="bkDelim"><option value=",">vírgula ,</option><option value=";">ponto e vírgula ;</option><option value="tab">tabulação</option><option value="|">barra |</option></select></div>' +
    '<div class="field"><label for="bkFmt">Formato (texto colado)</label><select id="bkFmt"><option value="csv">CSV</option><option value="json">JSON</option></select></div>' +
    '<div class="field check"><input type="checkbox" id="bkHeader" checked><label for="bkHeader">1ª linha é cabeçalho</label></div>' +
    '<div class="field check"><input type="checkbox" id="bkSkip"><label for="bkSkip">Ignorar duplicados (ON CONFLICT DO NOTHING)</label></div>' +
    '<div class="field check"><input type="checkbox" id="bkOverride"><label for="bkOverride">Permitir ids informados (OVERRIDING SYSTEM VALUE)</label></div></div>' +
    '<div class="field wide" style="margin-top:10px"><label for="bkCols">Colunas (somente se não houver cabeçalho)</label><input id="bkCols" placeholder="nome, descricao"></div>' +
    '<div class="row" style="margin-top:10px"><div class="field wide"><label for="bkFile">Arquivo .csv / .json</label><input type="file" id="bkFile" accept=".csv,.tsv,.txt,.json"></div></div>' +
    '<div class="field wide" style="margin-top:10px"><label for="bkText">…ou cole o conteúdo aqui</label><textarea id="bkText" class="sql" style="min-height:90px" spellcheck="false" placeholder="nome,descricao\nPiloto,Pilota do carro"></textarea></div>' +
    '<div class="btns"><button class="primary" id="bkGo">Carregar</button><button id="bkTpl">Baixar modelo CSV da tabela</button><button id="bkExp">Exportar tabela (CSV)</button></div>' +
    '<p class="hint">Colunas identity (GENERATED ALWAYS) ficam de fora do modelo: o banco gera os ids. Valores vazios viram NULL. A carga respeita a transação aberta na conexão atual (veja DTL).</p><div id="bkOut"></div></div>';
  const tbl = () => $('#bkTable').value;
  $('#bkTpl').onclick = () => { location.href = '/api/template/' + encodeURIComponent(tbl()); };
  $('#bkExp').onclick = async () => {
    const r = await fetch('/api/export/' + encodeURIComponent(tbl()), { headers: { 'X-Session': sid() } });
    if (!r.ok) return toast('Falha na exportação', true);
    const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = tbl() + '.csv'; a.click();
  };
  $('#bkGo').onclick = async () => {
    const fd = new FormData(), f = $('#bkFile').files[0];
    if (f) fd.append('file', f); else fd.append('text', $('#bkText').value);
    fd.append('format', $('#bkFmt').value); fd.append('delimiter', $('#bkDelim').value);
    fd.append('header', $('#bkHeader').checked); fd.append('skip_conflicts', $('#bkSkip').checked);
    fd.append('override_ids', $('#bkOverride').checked); fd.append('columns', $('#bkCols').value);
    $('#bkGo').disabled = true;
    const r = await api('/api/bulk/' + encodeURIComponent(tbl()), { form: fd });
    $('#bkGo').disabled = false;
    setState(r.state);
    $('#bkOut').innerHTML = r.ok
      ? '<div class="res"><div class="meta ok">' + r.read + ' linha(s) lida(s) · ' + r.inserted + ' inserida(s) · ' + r.skipped + ' ignorada(s) · ' + r.ms + ' ms · ' +
        (r.committed ? 'confirmado (COMMIT)' : 'dentro da sua transação aberta: faça COMMIT ou ROLLBACK') + '<br>Colunas: ' + esc(r.columns.join(', ')) + '</div></div>'
      : '<div class="res"><div class="errmsg">' + esc(r.error) + '</div></div>';
    if (r.ok) refreshMeta();
  };
  document.addEventListener('meta', () => {
    const cur = tbl();
    $('#bkTable').innerHTML = state.tables.filter(t => t.kind === 'table').map(t => '<option>' + esc(t.name) + '</option>').join('');
    if (state.tables.some(t => t.name === cur)) $('#bkTable').value = cur;
  });
}

// ------------------------------------------------------------------ aba: Console
const CONSOLE_EXAMPLES = [
  { t: 'Tamanho das tabelas', sql: "SELECT relname AS tabela, n_live_tup AS linhas_estimadas, pg_size_pretty(pg_total_relation_size(relid)) AS tamanho\nFROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC;" },
  { t: 'Conexões ativas', sql: "SELECT pid, usename, application_name, state, wait_event_type, left(query, 80) AS query\nFROM pg_stat_activity WHERE datname = current_database();" },
  { t: 'Bloqueios atuais', sql: "SELECT l.pid, l.locktype, l.mode, l.granted, c.relname\nFROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation\nWHERE l.pid <> pg_backend_pid() ORDER BY l.granted, l.pid;" },
  { t: 'Chaves estrangeiras', sql: "SELECT conrelid::regclass AS tabela, conname, pg_get_constraintdef(oid) AS definicao\nFROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace ORDER BY 1, 2;" },
  { t: 'Versão do PostgreSQL', sql: 'SELECT version();' },
];
function buildConsole() {
  const h = $('#tab-console');
  h.innerHTML = '<h2>Console SQL</h2><p class="lead">Qualquer comando de qualquer sublinguagem (DDL, DML, DQL, DTL, DCL), inclusive scripts com vários comandos separados por <code>;</code>. Carregue um arquivo .sql para executar um script inteiro. Cada comando mostra seu próprio resultado e a execução para no primeiro erro.</p><div id="conRunner"></div>';
  makeRunner($('#conRunner'), { examples: CONSOLE_EXAMPLES, upload: true });
}

// ------------------------------------------------------------------ inicialização
function initNav() {
  $$('#nav button').forEach(b => b.onclick = () => {
    $$('#nav button').forEach(x => x.classList.toggle('active', x === b));
    $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
    if (b.dataset.tab === 'dml' || b.dataset.tab === 'schema' || b.dataset.tab === 'dcl') refreshMeta();
  });
  $('#connSel').onchange = async () => {
    state.conn = $('#connSel').value;
    setState(await api('/api/state')); toast('Conexão ' + state.conn + ' selecionada.');
  };
  $('#resetConn').onclick = async () => {
    const r = await api('/api/session/reset', { json: {} });
    if (r.ok) { setState(r.state); toast('Conexão ' + state.conn + ' reiniciada.'); } else toast(r.error, true);
  };
}
(async function init() {
  buildSchema(); buildDdl(); buildDml(); buildDql(); buildDtl(); buildDcl(); buildBulk(); buildConsole(); initNav();
  const st = await api('/api/state');
  if (st.tx) setState(st); else toast(st.error || 'Não foi possível conectar ao PostgreSQL. Verifique DATABASE_URL.', true);
  refreshMeta();
})();
