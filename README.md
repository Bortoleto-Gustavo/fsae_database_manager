# FSAE DB Manager

Software para explorar o banco de dados da equipe Fórmula Route UFSCar / FSAE (plano em PDF, banco `equipe_fsae`) direto no navegador, usando **PostgreSQL**. Cobre as cinco sublinguagens do SQL, carga em bulk e consultas gerais e específicas.

## Como rodar

### Opção 1: Docker (recomendada)

```bash
docker compose up --build
```

Abra **http://localhost:8000**. O compose sobe um PostgreSQL 16 com o banco `equipe_fsae` e a aplicação. Na primeira execução (banco vazio), a aplicação cria as 25 tabelas do plano (`db/schema.sql`) e carrega dados de exemplo (`db/seed.sql`). O PostgreSQL também fica acessível em `localhost:5433` (usuário `postgres`, senha `postgres`) para psql ou DBeaver.

Para parar: `Ctrl+C`. Para apagar os dados: `docker compose down -v`.

### Opção 2: sem Docker

Requisitos: Python 3.10+ e um PostgreSQL 13+ (o MERGE exige 15+).

```bash
createdb equipe_fsae                      # equivale ao CREATE DATABASE do plano
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export DATABASE_URL=postgresql://USUARIO:SENHA@localhost:5432/equipe_fsae
python app/main.py                        # http://localhost:8000
```

O usuário informado em `DATABASE_URL` deve poder criar tabelas e papéis (na prática, um superusuário) para que a aba DCL funcione por completo.

## O que cada aba faz

| Aba | Sublinguagem | O que dá para fazer |
|---|---|---|
| **Esquema** | n/a | Ver tabelas, colunas, PKs, FKs, CHECKs, índices e contagem de linhas; recriar o banco do zero (com ou sem dados de exemplo). |
| **DDL** | CREATE, ALTER, DROP, TRUNCATE | Assistente com 16 operações (tabela, colunas, restrições, índices, views, sequências, tipos ENUM, COMMENT, DROP…), editor SQL e exemplos (inclui função e trigger). |
| **DML** | INSERT, UPDATE, DELETE, MERGE | Grade paginada com filtro WHERE e ordenação; formulários para inserir, editar e excluir linhas; assistente de INSERT, UPDATE, DELETE e UPSERT; exemplos de MERGE, UPDATE…FROM, RETURNING e violações de restrição. |
| **DQL** | SELECT | 16 consultas prontas sobre o esquema (BOM recursivo, estoque crítico, gasto por fornecedor, window functions, fluxo de caixa…), assistente de SELECT e JOIN, EXPLAIN / EXPLAIN ANALYZE e download do resultado em CSV. |
| **DTL** | BEGIN, COMMIT, ROLLBACK, SAVEPOINT, LOCK | Botões para cada comando, escolha de nível de isolamento e READ ONLY, histórico da sessão e roteiro para ver isolamento e bloqueios com duas conexões. |
| **DCL** | GRANT, REVOKE, CREATE/ALTER/DROP ROLE | Lista de papéis, assistente (privilégios por tabela e coluna, schema, grupos, default privileges), “Executar como” (`SET ROLE`) e matriz de privilégios por papel; exemplos com Row-Level Security. |
| **Carga em bulk** | COPY + INSERT | Envie CSV ou JSON (ou cole o texto) para qualquer tabela; opções de separador, cabeçalho, ignorar duplicados e ids explícitos; modelo CSV e exportação da tabela. |
| **Console SQL** | todas | Qualquer comando ou script com vários comandos; carrega arquivos `.sql`. |

### Conexões A e B

O seletor no topo escolhe uma de duas sessões PostgreSQL independentes, cada uma persistente. Por isso `BEGIN … COMMIT` funciona entre cliques, e é possível abrir uma transação na A e tentar mexer nos mesmos dados pela B. O selo ao lado mostra o estado (sem transação, em transação, abortada) e o usuário atual (muda com `SET ROLE`).

### Carga em bulk

1. Escolha a tabela e baixe o **modelo CSV** (colunas `GENERATED ALWAYS` ficam de fora; o banco gera os ids).
2. Envie o arquivo ou cole o conteúdo. JSON deve ser uma lista de objetos.
3. Os dados entram numa tabela temporária via `COPY` e depois seguem para a tabela de destino por `INSERT … SELECT`, tudo em uma transação: se uma linha violar uma restrição, nada é gravado e a mensagem do PostgreSQL é exibida.

A pasta `samples/` traz arquivos de teste: `pessoa_exemplo.csv` (tabela `pessoa`), `material_exemplo.csv` (`material`), `fornecedor_exemplo.csv` (`fornecedor`), `patrocinador_exemplo.json` (`patrocinador`) e `script_exemplo.sql` (Console SQL).

## Estrutura

```
app/main.py          backend Flask + psycopg2 (API, sessões, bulk, export)
app/static/          frontend (index.html, style.css, app.js; sem dependências externas)
db/schema.sql        DDL do plano em PDF (25 tabelas)
db/seed.sql          dados de exemplo
samples/             arquivos para testar a carga em bulk e o console
Dockerfile, docker-compose.yml, requirements.txt, .env.example
```

O `schema.sql` segue o DDL do plano; as diferenças são só de formatação (quebras de linha do PDF reunidas) e a ausência do `CREATE DATABASE`, que o Docker (`POSTGRES_DB`) ou o `createdb` fazem antes.

## Avisos importantes

* **É uma ferramenta administrativa.** Executa qualquer SQL com o usuário de `DATABASE_URL` e não tem login. Use em máquina local ou rede confiável; não exponha na internet sem autenticação e HTTPS.
* O botão “Recriar banco do zero” faz `DROP SCHEMA public CASCADE`. Papéis criados na aba DCL pertencem ao servidor e continuam existindo depois do reset.
* Cada comando tem limite de 60 s e a espera por bloqueio, 15 s. Consultas retornam no máximo 2000 linhas na tela (`MAX_ROWS`); use o CSV ou a exportação da tabela para volumes maiores.
* As sessões A/B ficam na memória do servidor (um único worker). Reiniciar a aplicação fecha as conexões e desfaz transações abertas.
* Variáveis: `DATABASE_URL`, `PORT`, `MAX_ROWS`, `DB_DIR`.

## Problemas comuns

* **“Não foi possível conectar”**: confira `DATABASE_URL` e se o PostgreSQL está de pé. No Docker, a aplicação espera o banco ficar pronto sozinha.
* **Porta 8000 ou 5433 ocupada**: altere o mapeamento de portas em `docker-compose.yml`.
* **MERGE falha**: requer PostgreSQL 15 ou superior (o compose usa o 16).
* **`permission denied` ao criar papéis**: o usuário de `DATABASE_URL` precisa de `CREATEROLE` ou ser superusuário.
