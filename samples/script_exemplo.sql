-- Script de exemplo para a aba "Console SQL" (carregue o arquivo e clique em Executar).
CREATE TABLE IF NOT EXISTS equipamento (
  id_equipamento INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome VARCHAR(80) NOT NULL,
  id_projeto INTEGER REFERENCES projeto (id_projeto)
);

INSERT INTO equipamento (nome, id_projeto) VALUES
  ('Torno CNC', NULL),
  ('Máquina de solda TIG', 2);

SELECT e.nome, p.nome AS projeto
FROM equipamento e
LEFT JOIN projeto p USING (id_projeto);

DROP TABLE equipamento;
