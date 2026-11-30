-- Dados de exemplo (opcionais) para explorar o sistema.
INSERT INTO cargo (nome, descricao) VALUES
  ('Capitão', 'Responsável geral pela equipe'),
  ('Gerente de Projeto', 'Coordena cronograma e entregas'),
  ('Líder de Powertrain', 'Responsável pelo subsistema de powertrain'),
  ('Líder de Chassi', 'Responsável pelo chassi e estrutura'),
  ('Gerente Financeiro', 'Controla contas, compras e patrocínios'),
  ('Membro', 'Integrante de subsistema');

INSERT INTO pessoa (cpf, nome, email, telefone, curso, data_entrada, data_saida) VALUES
  ('11111111111', 'Ana Souza',      'ana.souza@example.com',     '16999990001', 'Engenharia Mecânica',    '2023-02-01', NULL),
  ('22222222222', 'Bruno Lima',     'bruno.lima@example.com',    '16999990002', 'Engenharia de Produção', '2022-08-15', NULL),
  ('33333333333', 'Carla Mendes',   'carla.mendes@example.com',  '16999990003', 'Engenharia Elétrica',    '2024-03-10', NULL),
  ('44444444444', 'Diego Ferreira', 'diego.ferreira@example.com','16999990004', 'Engenharia Mecânica',    '2021-02-01', '2025-12-15'),
  ('55555555555', 'Elisa Rocha',    'elisa.rocha@example.com',   '16999990005', 'Ciência da Computação',  '2025-02-20', NULL);

INSERT INTO pessoa_cargo (cpf, id_cargo) VALUES
  ('11111111111', 1), ('11111111111', 4), ('22222222222', 2), ('22222222222', 5),
  ('33333333333', 6), ('44444444444', 3), ('55555555555', 6);

INSERT INTO projeto (nome, ano, descricao, status, numero_box) VALUES
  ('FRT-2025', 2025, 'Carro 2025 - competição nacional', 'FINALIZADO', 3),
  ('FRT-2026', 2026, 'Carro 2026 - em desenvolvimento',  'EM_ANDAMENTO', 5);

-- ids 1..4 = projeto 2 (FRT-2026); ids 5..6 = projeto 1 (FRT-2025)
INSERT INTO subsistema (id_projeto, nome, descricao) VALUES
  (2, 'Powertrain', 'Motor, transmissão e arrefecimento'),
  (2, 'Chassi',     'Estrutura tubular e carenagem'),
  (2, 'Suspensão',  'Geometria, amortecedores e mangas'),
  (2, 'Eletrônica', 'ECU, sensores e chicote'),
  (1, 'Powertrain', 'Powertrain do carro 2025'),
  (1, 'Chassi',     'Chassi do carro 2025');

INSERT INTO peca (id_peca, tipo_peca, nome, descricao, massa, unidade, revisao, status, id_projeto, id_subsistema) VALUES
  ('CH 20001', 'F', 'Chassi tubular completo', 'Conjunto soldado do chassi',          32.500, 'kg', 'A', 'EM_FABRICACAO', 2, 2),
  ('CH 20010', 'F', 'Tubo principal 25x2',     'Tubo AISI 4130 cortado e dobrado',     0.800, 'kg', 'A', 'APROVADA',      2, 2),
  ('CH 20011', 'F', 'Suporte do motor',        'Suporte usinado em alumínio',          0.500, 'kg', 'B', 'APROVADA',      2, 2),
  ('PT 20000', 'F', 'Conjunto powertrain',     'Montagem motor + transmissão',        75.000, 'kg', 'A', 'EM_PROJETO',    2, 1),
  ('PT 20100', 'C', 'Motor 600cc',             'Motor quatro tempos',                 58.000, 'kg', 'A', 'COMPRADA',      2, 1),
  ('PT 20101', 'C', 'Corrente de transmissão', 'Corrente 520',                         0.900, 'kg', 'A', 'COMPRADA',      2, 1),
  ('PT 20102', 'F', 'Coroa traseira',          'Coroa usinada em alumínio 7075',       0.350, 'kg', 'A', 'EM_FABRICACAO', 2, 1),
  ('SU 20200', 'F', 'Manga de eixo dianteira', 'Manga usinada',                        0.700, 'kg', 'A', 'EM_PROJETO',    2, 3),
  ('SU 20201', 'C', 'Amortecedor',             'Amortecedor traseiro regulável',       0.600, 'kg', 'A', 'COMPRADA',      2, 3),
  ('EL 40410', 'C', 'Sensor de temperatura',   'Sensor de temperatura do motor',       0.020, 'kg', 'A', 'COMPRADA',      2, 4),
  ('EL 40411', 'C', 'Módulo ECU',              'ECU programável',                      0.450, 'kg', 'A', 'COMPRADA',      2, 4),
  ('EL 40412', 'F', 'Chicote elétrico',        'Chicote principal',                    1.200, 'kg', 'A', 'EM_FABRICACAO', 2, 4);

INSERT INTO peca_fabricada (id_peca, processo_fabricacao, data_fabricacao, tempo_fabricacao, custo_fabricacao, observacoes) VALUES
  ('CH 20001', 'Soldagem TIG',    '2026-06-10', 40.00, 1800.00, 'Gabarito de solda utilizado'),
  ('CH 20010', 'Corte e dobra',   '2026-05-20',  1.50,   90.00, NULL),
  ('CH 20011', 'Usinagem CNC',    '2026-05-25',  3.00,  240.00, NULL),
  ('PT 20000', 'Montagem',        NULL,          NULL,    NULL, 'Aguardando coroa traseira'),
  ('PT 20102', 'Usinagem CNC',    '2026-06-02',  4.50,  310.00, NULL),
  ('SU 20200', 'Usinagem CNC',    NULL,          NULL,    NULL, NULL),
  ('EL 40412', 'Montagem manual', '2026-07-01', 12.00,  350.00, NULL);

INSERT INTO peca_comprada (id_peca, modelo, marca, codigo_fornecedor, preco_unitario, data_compra, garantia, observacoes) VALUES
  ('PT 20100', 'CBR600',  'Honda',   'MP-0001', 4500.00, '2026-05-15', '6 meses',  NULL),
  ('PT 20101', '520',     'DID',     'MP-0102',  380.00, '2026-05-15', NULL,       NULL),
  ('SU 20201', 'TTX25',   'Ohlins',  'MP-0777', 6200.00, NULL,         '12 meses', 'Orçamento'),
  ('EL 40410', 'NTC-10K', 'Generic', 'MP-0311',   85.00, '2026-05-15', NULL,       NULL),
  ('EL 40411', 'ECU-M',   'Racing',  'MP-0420', 2100.00, NULL,         '12 meses', 'Orçamento');

INSERT INTO composicao_peca (id_peca_pai, id_peca_filho, quantidade) VALUES
  ('CH 20001', 'CH 20010', 12),
  ('CH 20001', 'CH 20011', 2),
  ('PT 20000', 'PT 20100', 1),
  ('PT 20000', 'PT 20101', 1),
  ('PT 20000', 'PT 20102', 1),
  ('PT 20100', 'EL 40410', 1);

INSERT INTO material (nome, especificacao, categoria, link_dados, observacoes) VALUES
  ('Aço AISI 4130 tubo 25x2',     'Tubo sem costura',        'Aço',       'https://example.com/4130', NULL),
  ('Alumínio 7075-T6 chapa 10mm', 'Chapa laminada',          'Alumínio',  'https://example.com/7075', NULL),
  ('Fibra de carbono pré-preg',   'Pré-impregnado 200 g/m²', 'Compósito', NULL,                       'Manter refrigerado'),
  ('Cabo elétrico 18 AWG',        'Flexível, 105 °C',        'Elétrico',  NULL,                       NULL);

INSERT INTO estoque_material (id_material, quantidade_disponivel, quantidade_minima, localizacao) VALUES
  (1,  45.500, 20.000, 'Prateleira A1'),
  (2,   5.000, 10.000, 'Prateleira B2'),
  (3,  12.000,  8.000, 'Freezer'),
  (4, 100.000, 50.000, 'Gaveta E1');

INSERT INTO peca_fabricada_material (id_peca, id_material, quantidade_utilizada) VALUES
  ('CH 20010', 1, 0.800),
  ('CH 20011', 2, 0.500),
  ('PT 20102', 2, 0.350),
  ('SU 20200', 2, 1.200),
  ('EL 40412', 4, 15.000);

INSERT INTO fornecedor (razao_social, nome_fantasia, cnpj, email, telefone, site, cidade, estado, observacoes) VALUES
  ('Aços Brasil Ltda',        'Aços Brasil', '12345678000190', 'vendas@acosbrasil.example',   '1633334444', 'https://acosbrasil.example',  'São Carlos', 'SP', NULL),
  ('Alumínios Paulista S.A.', 'Alupaulista', '98765432000110', 'contato@alupaulista.example', '1933335555', 'https://alupaulista.example', 'Campinas',   'SP', NULL),
  ('Moto Peças Racing ME',    'MotoRacing',  '11222333000144', 'loja@motoracing.example',     '1133336666', 'https://motoracing.example',  'São Paulo',  'SP', 'Entrega em 5 dias úteis');

INSERT INTO fornecedor_material (id_fornecedor, id_material) VALUES (1, 1), (2, 2), (2, 3), (3, 4);

INSERT INTO fornecedor_peca_comprada (id_fornecedor, id_peca) VALUES
  (3, 'PT 20100'), (3, 'PT 20101'), (3, 'EL 40410'), (3, 'EL 40411');

INSERT INTO compra (id_fornecedor, data_compra, numero_nota_fiscal, valor_total, status, observacoes) VALUES
  (1, '2026-03-10', 'NF-1001', 2275.00, 'RECEBIDA', NULL),
  (2, '2026-04-02', 'NF-2002', 1500.00, 'RECEBIDA', 'Desconto promocional'),
  (3, '2026-05-15', 'NF-3003', 5050.00, 'RECEBIDA', NULL);

INSERT INTO item_compra (id_compra, id_peca, id_material, quantidade, valor_unitario, desconto) VALUES
  (1, NULL,       1,    50,   45.50,   0),
  (2, NULL,       2,     5,  320.00, 100.00),
  (3, 'PT 20100', NULL,  1, 4500.00,   0),
  (3, 'PT 20101', NULL,  1,  380.00,   0),
  (3, 'EL 40410', NULL,  2,   85.00,   0);

INSERT INTO patrocinador (nome, razao_social, cnpj, segmento, email, telefone, site, cidade, estado, observacoes) VALUES
  ('Empresa Alfa', 'Alfa Indústria S.A.',  '55666777000188', 'Metalurgia', 'contato@alfa.example', '1632221111', 'https://alfa.example', 'São Carlos', 'SP', NULL),
  ('Beta Tech',    'Beta Tecnologia Ltda', '44333222000155', 'Tecnologia', 'contato@beta.example', '1132220000', 'https://beta.example', 'São Paulo',  'SP', NULL);

INSERT INTO patrocinio (id_patrocinador, data_inicio, data_fim, modalidade, valor_estimado, descricao, status, contrato) VALUES
  (1, '2026-01-01', '2026-12-31', 'FINANCEIRO', 20000.00, 'Cota ouro 2026',        'ATIVO',     'contratos/alfa_2026.pdf'),
  (2, '2026-02-01', '2026-12-31', 'MATERIAL',    8000.00, 'Doação de componentes', 'ATIVO',     'contratos/beta_2026.pdf'),
  (1, '2025-01-01', '2025-12-31', 'FINANCEIRO', 15000.00, 'Cota prata 2025',       'ENCERRADO', 'contratos/alfa_2025.pdf');

INSERT INTO contrapartida (id_patrocinio, tipo, descricao, status) VALUES
  (1, 'LOGO_CARRO',    'Logo na lateral do carro',      'CONCLUIDA'),
  (1, 'APRESENTACAO',  'Apresentação anual na empresa', 'PENDENTE'),
  (2, 'REDES_SOCIAIS', 'Posts de agradecimento',        'PENDENTE');

INSERT INTO conta (nome, tipo, saldo) VALUES
  ('Conta Corrente Equipe', 'CORRENTE', 12000.00),
  ('Caixa',                 'CAIXA',      500.00);

INSERT INTO transacao_financeira (id_conta, id_compra, id_patrocinio, tipo, valor, data_transacao, descricao, categoria, documento) VALUES
  (1, NULL, 1,    'ENTRADA', 20000.00, '2026-01-15', 'Patrocínio Empresa Alfa', 'PATROCINIO', 'contratos/alfa_2026.pdf'),
  (1, 1,    NULL, 'SAIDA',    2275.00, '2026-03-10', 'Compra NF-1001',          'MATERIAL',   NULL),
  (1, 3,    NULL, 'SAIDA',    5050.00, '2026-05-15', 'Compra NF-3003',          'PECAS',      NULL);

INSERT INTO documento (id_projeto, id_peca, nome, tipo, versao, data_documento, local_arquivo, descricao) VALUES
  (2,    NULL,       'Regulamento FSAE 2026', 'REGULAMENTO', '1.0', '2026-01-01', 'docs/regulamento.pdf', 'Regulamento oficial'),
  (NULL, 'CH 20001', 'Desenho do chassi',     'DESENHO',     'B',   '2026-03-01', 'docs/ch20001.dwg',    NULL);

INSERT INTO teste (nome, tipo, objetivo, data_teste, data_log, quebras, conclusoes, observacoes) VALUES
  ('Tração do tubo principal', 'MATERIAL',   'Validar resistência do tubo 25x2',  '2026-03-20', '2026-03-21', 'Nenhuma',         'Aprovado',                        NULL),
  ('Bancada do motor',         'POWERTRAIN', 'Validar temperatura em regime',     '2026-05-20', '2026-05-21', 'Falha de sensor', 'Substituir sensor de temperatura', NULL);

INSERT INTO peca_teste (id_peca, id_teste) VALUES ('CH 20010', 1), ('PT 20100', 2), ('EL 40410', 2);
