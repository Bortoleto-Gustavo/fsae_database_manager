-- =====================================================
-- Banco de dados da equipe de Formula SAE (Formula Route UFSCar)
-- DDL conforme o "Plano de implementacao - banco de dados".
-- O banco `equipe_fsae` e criado antes (docker-compose ou createdb);
-- este script cria apenas as tabelas.
-- =====================================================

-- ---------- EQUIPE ----------
CREATE TABLE pessoa (
  cpf CHAR(11) PRIMARY KEY,
  nome VARCHAR(120) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  telefone VARCHAR(20),
  curso VARCHAR(80),
  data_entrada DATE NOT NULL,
  data_saida DATE,
  CONSTRAINT ck_pessoa_datas CHECK (data_saida IS NULL OR data_saida >= data_entrada)
);

CREATE TABLE cargo (
  id_cargo INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome VARCHAR(80) NOT NULL UNIQUE,
  descricao TEXT
);

-- N:N Pessoa - Cargo (Ocupa)
CREATE TABLE pessoa_cargo (
  cpf CHAR(11) NOT NULL,
  id_cargo INTEGER NOT NULL,
  PRIMARY KEY (cpf, id_cargo),
  FOREIGN KEY (cpf) REFERENCES pessoa (cpf) ON UPDATE CASCADE ON DELETE CASCADE,
  FOREIGN KEY (id_cargo) REFERENCES cargo (id_cargo) ON DELETE RESTRICT
);

-- ---------- PROJETO / SUBSISTEMA / PECA ----------
CREATE TABLE projeto (
  id_projeto INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome VARCHAR(80) NOT NULL UNIQUE,
  ano SMALLINT NOT NULL,
  descricao TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'EM_ANDAMENTO',
  numero_box SMALLINT
);

-- 1:N Projeto - Subsistema (Possui)
CREATE TABLE subsistema (
  id_subsistema INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_projeto INTEGER NOT NULL REFERENCES projeto (id_projeto) ON DELETE CASCADE,
  nome VARCHAR(80) NOT NULL,
  descricao TEXT,
  UNIQUE (id_projeto, nome),
  UNIQUE (id_subsistema, id_projeto) -- alvo da FK composta de peca
);

-- Superclasse da especializacao (disjunta e total)
CREATE TABLE peca (
  id_peca VARCHAR(20) PRIMARY KEY, -- codigo FSAE, ex.: EL 40410
  tipo_peca CHAR(1) NOT NULL CHECK (tipo_peca IN ('F', 'C')), -- F=fabricada, C=comprada
  nome VARCHAR(120) NOT NULL,
  descricao TEXT,
  massa NUMERIC(10,3) CHECK (massa IS NULL OR massa >= 0),
  unidade VARCHAR(10),
  revisao VARCHAR(10) NOT NULL DEFAULT 'A',
  status VARCHAR(20) NOT NULL,
  id_projeto INTEGER NOT NULL,
  id_subsistema INTEGER NOT NULL,
  UNIQUE (id_peca, tipo_peca), -- alvo das FKs das subclasses
  -- 1:N Subsistema - Peca; a FK composta garante que o subsistema pertence ao projeto da peca
  FOREIGN KEY (id_subsistema, id_projeto) REFERENCES subsistema (id_subsistema, id_projeto)
);

CREATE TABLE peca_fabricada (
  id_peca VARCHAR(20) PRIMARY KEY,
  tipo_peca CHAR(1) NOT NULL DEFAULT 'F' CHECK (tipo_peca = 'F'),
  processo_fabricacao VARCHAR(80),
  data_fabricacao DATE,
  tempo_fabricacao NUMERIC(8,2) CHECK (tempo_fabricacao IS NULL OR tempo_fabricacao >= 0), -- horas
  custo_fabricacao NUMERIC(12,2) CHECK (custo_fabricacao IS NULL OR custo_fabricacao >= 0),
  observacoes TEXT,
  FOREIGN KEY (id_peca, tipo_peca) REFERENCES peca (id_peca, tipo_peca)
    ON UPDATE CASCADE ON DELETE CASCADE
);

CREATE TABLE peca_comprada (
  id_peca VARCHAR(20) PRIMARY KEY,
  tipo_peca CHAR(1) NOT NULL DEFAULT 'C' CHECK (tipo_peca = 'C'),
  modelo VARCHAR(80),
  marca VARCHAR(60),
  codigo_fornecedor VARCHAR(60),
  preco_unitario NUMERIC(12,2) CHECK (preco_unitario IS NULL OR preco_unitario >= 0),
  data_compra DATE,
  garantia VARCHAR(40),
  observacoes TEXT,
  FOREIGN KEY (id_peca, tipo_peca) REFERENCES peca (id_peca, tipo_peca)
    ON UPDATE CASCADE ON DELETE CASCADE
);

-- N:N recursivo Peca - Peca (Composta_por): BOM hierarquico
CREATE TABLE composicao_peca (
  id_peca_pai VARCHAR(20) NOT NULL REFERENCES peca (id_peca) ON UPDATE CASCADE ON DELETE CASCADE,
  id_peca_filho VARCHAR(20) NOT NULL REFERENCES peca (id_peca) ON UPDATE CASCADE ON DELETE RESTRICT,
  quantidade INTEGER NOT NULL DEFAULT 1 CHECK (quantidade > 0),
  PRIMARY KEY (id_peca_pai, id_peca_filho),
  CONSTRAINT ck_bom_sem_autoreferencia CHECK (id_peca_pai <> id_peca_filho)
);

-- ---------- MATERIAL / ESTOQUE ----------
CREATE TABLE material (
  id_material INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome VARCHAR(120) NOT NULL,
  especificacao VARCHAR(200),
  categoria VARCHAR(60),
  link_dados VARCHAR(255),
  observacoes TEXT
);

-- 1:1 Material - Estoque_material: PK compartilhada (PK/FK)
CREATE TABLE estoque_material (
  id_material INTEGER PRIMARY KEY REFERENCES material (id_material) ON DELETE CASCADE,
  quantidade_disponivel NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (quantidade_disponivel >= 0),
  quantidade_minima NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (quantidade_minima >= 0),
  localizacao VARCHAR(80),
  ultima_atualizacao TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- N:N Peca_fabricada - Material (Utiliza)
CREATE TABLE peca_fabricada_material (
  id_peca VARCHAR(20) NOT NULL REFERENCES peca_fabricada (id_peca) ON UPDATE CASCADE ON DELETE CASCADE,
  id_material INTEGER NOT NULL REFERENCES material (id_material) ON DELETE RESTRICT,
  quantidade_utilizada NUMERIC(12,3) CHECK (quantidade_utilizada IS NULL OR quantidade_utilizada > 0),
  PRIMARY KEY (id_peca, id_material)
);

-- ---------- FORNECEDOR / COMPRAS ----------
CREATE TABLE fornecedor (
  id_fornecedor INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  razao_social VARCHAR(150) NOT NULL,
  nome_fantasia VARCHAR(150),
  cnpj CHAR(14) NOT NULL UNIQUE,
  email VARCHAR(120),
  telefone VARCHAR(20),
  site VARCHAR(150),
  cidade VARCHAR(80),
  estado CHAR(2),
  observacoes TEXT
);

-- N:N Fornecedor - Material (Fornece)
CREATE TABLE fornecedor_material (
  id_fornecedor INTEGER NOT NULL REFERENCES fornecedor (id_fornecedor) ON DELETE CASCADE,
  id_material INTEGER NOT NULL REFERENCES material (id_material) ON DELETE CASCADE,
  PRIMARY KEY (id_fornecedor, id_material)
);

-- N:N Fornecedor - Peca_comprada (Fornece)
CREATE TABLE fornecedor_peca_comprada (
  id_fornecedor INTEGER NOT NULL REFERENCES fornecedor (id_fornecedor) ON DELETE CASCADE,
  id_peca VARCHAR(20) NOT NULL REFERENCES peca_comprada (id_peca) ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (id_fornecedor, id_peca)
);

-- 1:N Fornecedor - Compra (Realiza)
CREATE TABLE compra (
  id_compra INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_fornecedor INTEGER NOT NULL REFERENCES fornecedor (id_fornecedor),
  data_compra DATE NOT NULL,
  numero_nota_fiscal VARCHAR(20),
  valor_total NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (valor_total >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'ABERTA',
  observacoes TEXT
);

-- 1:N Compra - Item_compra (Contem); cada item refere uma peca comprada OU um material
CREATE TABLE item_compra (
  id_item_compra INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_compra INTEGER NOT NULL REFERENCES compra (id_compra) ON DELETE CASCADE,
  id_peca VARCHAR(20) REFERENCES peca_comprada (id_peca) ON UPDATE CASCADE,
  id_material INTEGER REFERENCES material (id_material),
  quantidade NUMERIC(12,3) NOT NULL CHECK (quantidade > 0),
  valor_unitario NUMERIC(12,2) NOT NULL CHECK (valor_unitario >= 0),
  desconto NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (desconto >= 0),
  CONSTRAINT ck_item_peca_xor_material CHECK (
    (id_peca IS NOT NULL AND id_material IS NULL) OR
    (id_peca IS NULL AND id_material IS NOT NULL))
);

-- ---------- PATROCINIO ----------
CREATE TABLE patrocinador (
  id_patrocinador INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome VARCHAR(120) NOT NULL,
  razao_social VARCHAR(150),
  cnpj CHAR(14) UNIQUE,
  segmento VARCHAR(80),
  email VARCHAR(120),
  telefone VARCHAR(20),
  site VARCHAR(150),
  cidade VARCHAR(80),
  estado CHAR(2),
  observacoes TEXT
);

-- 1:N Patrocinador - Patrocinio (Possui)
CREATE TABLE patrocinio (
  id_patrocinio INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_patrocinador INTEGER NOT NULL REFERENCES patrocinador (id_patrocinador),
  data_inicio DATE NOT NULL,
  data_fim DATE,
  modalidade VARCHAR(40) NOT NULL,
  valor_estimado NUMERIC(12,2) CHECK (valor_estimado IS NULL OR valor_estimado >= 0),
  descricao TEXT,
  status VARCHAR(20) NOT NULL,
  contrato VARCHAR(255),
  CONSTRAINT ck_patrocinio_datas CHECK (data_fim IS NULL OR data_fim >= data_inicio)
);

-- 1:N Patrocinio - Contrapartida (Possui)
CREATE TABLE contrapartida (
  id_contrapartida INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_patrocinio INTEGER NOT NULL REFERENCES patrocinio (id_patrocinio) ON DELETE CASCADE,
  tipo VARCHAR(40) NOT NULL,
  descricao TEXT,
  status VARCHAR(20) NOT NULL
);

-- ---------- FINANCEIRO ----------
CREATE TABLE conta (
  id_conta INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome VARCHAR(80) NOT NULL UNIQUE,
  tipo VARCHAR(30) NOT NULL,
  saldo NUMERIC(14,2) NOT NULL DEFAULT 0
);

-- Conta 1:N Transacao (Registra); Compra 1:1 Transacao (Gera); Patrocinio 1:N Transacao (Gera)
CREATE TABLE transacao_financeira (
  id_transacao INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_conta INTEGER NOT NULL REFERENCES conta (id_conta),
  id_compra INTEGER UNIQUE REFERENCES compra (id_compra), -- UNIQUE => 1:1
  id_patrocinio INTEGER REFERENCES patrocinio (id_patrocinio),
  tipo VARCHAR(7) NOT NULL CHECK (tipo IN ('ENTRADA', 'SAIDA')),
  valor NUMERIC(12,2) NOT NULL CHECK (valor > 0),
  data_transacao DATE NOT NULL,
  descricao TEXT,
  categoria VARCHAR(60),
  documento VARCHAR(255),
  observacoes TEXT,
  CONSTRAINT ck_transacao_uma_origem CHECK (id_compra IS NULL OR id_patrocinio IS NULL)
);

-- ---------- DOCUMENTOS E TESTES ----------
-- Projeto 1:N Documento; Peca 1:N Documento
CREATE TABLE documento (
  id_documento INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_projeto INTEGER REFERENCES projeto (id_projeto) ON DELETE CASCADE,
  id_peca VARCHAR(20) REFERENCES peca (id_peca) ON UPDATE CASCADE ON DELETE CASCADE,
  nome VARCHAR(150) NOT NULL,
  tipo VARCHAR(40),
  versao VARCHAR(20),
  data_documento DATE,
  local_arquivo VARCHAR(255),
  descricao TEXT,
  CONSTRAINT ck_documento_pertence CHECK (id_projeto IS NOT NULL OR id_peca IS NOT NULL)
);

CREATE TABLE teste (
  id_teste INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome VARCHAR(120) NOT NULL,
  tipo VARCHAR(40),
  objetivo TEXT,
  data_teste DATE,
  data_log DATE,
  quebras TEXT,
  conclusoes TEXT,
  observacoes TEXT
);

-- N:N Peca - Teste (Realiza)
CREATE TABLE peca_teste (
  id_peca VARCHAR(20) NOT NULL REFERENCES peca (id_peca) ON UPDATE CASCADE ON DELETE CASCADE,
  id_teste INTEGER NOT NULL REFERENCES teste (id_teste) ON DELETE CASCADE,
  PRIMARY KEY (id_peca, id_teste)
);
