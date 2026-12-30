# Gate PostgreSQL 17 nativo — compatibilidade local

**Estado:** validado em PostgreSQL 17.12 nativo, exclusivamente em instâncias descartáveis no loopback. Não valida implantação Render, produção, dados reais, autenticação comercial nem integração externa.

## Evidência e origem

- Host Debian 13 (trixie), amd64, sem PostgreSQL instalado previamente. Pacotes oficiais Debian obtidos pelo APT com índice assinado pelo keyring Debian, sem instalação global ou privilégio elevado. Arquivos extraídos com `dpkg-deb -x` em diretório temporário privado.
- `postgresql-17_17.12-0+deb13u1_amd64.deb`: SHA256 `72443dcedfa0bdfa79dafdf414c18498b89929eeee1555e987c87154f3082fea`.
- `postgresql-client-17_17.12-0+deb13u1_amd64.deb`: SHA256 `53466b127f3f6e95c7a30352db7fcdd7b83d2143a03efbdcd005032b5047aa83`.
- Versão reportada pelo binário: PostgreSQL 17.12 (Debian 17.12-0+deb13u1).
- Cluster privado e descartável, TCP 127.0.0.1, Unix socket desabilitado (ambiente não permitia o socket), autenticação SCRAM, senhas aleatórias não registradas neste documento. Conta bootstrap administrativa apenas local para criar banco e identidades; migração como `athlyon_dev_migrator` (CREATEROLE, sem superuser, sem BYPASSRLS, sem CREATEDB/REPLICATION, sem INHERIT). Runtime separado `athlyon_dev_runtime` sem CREATEROLE e sem INHERIT, exclusivamente CONNECT no banco inicialmente. PUBLIC sem CREATE/TEMP/CONNECT no banco. Após migração, runtime recebeu apenas `athlyon_app` e `athlyon_auth_lookup`, ambas SET-only. Todos os servidores de investigação foram encerrados.

## Problema confirmado e adaptação

O gate anterior executava SQL histórico inalterado e falhou de fato em 0002 com SQLSTATE 42501: o migrador não podia SET ROLE para `athlyon_audit_writer`. Com SET autorizado, o PostgreSQL exigiu CREATE no schema do futuro proprietário; em seguida, CREATE TRIGGER exigiu EXECUTE do criador no respectivo procedimento. Estes erros não eram detectados pelos mocks.

O adapter `backend/db/pg-native-compat.mjs` aceita apenas as versões de 12 arquivos com 15 transferências de propriedade explicitamente revisadas e vinculadas a SHA256 original. Nenhuma migração histórica modificada. O gate local usa `SET LOCAL createrole_self_grant='set'` (sem INHERIT). Transfere a propriedade legitimamente com CREATE temporário no schema somente para o futuro proprietário, revogando logo após a transferência. REVOKE/GRANT de função imediatamente posteriores são executados antes da transferência onde necessário, mantendo os destinatários existentes. Somente 9 funções de trigger recebem EXECUTE temporário para o migrador, revogado antes de COMMIT; em atualização incremental os grants necessários são reinstalados pelos respectivos owners e novamente revogados. Nenhum grant adicional ao runtime. As membership edges ADMIN e SET-only do criador persistem no migrador isolado para atualizações; esta identidade é deliberadamente privilegiada para DDL, nunca deve servir requisições nem ser exposta. Um futuro desenho de produção requer provisão/rotação independente e revisão de credenciais.

As migrações 0020, 0026 e 0030, também fixadas por SHA256, agora têm search_path explícito para não depender da sessão anterior quando retomadas. O campo `checksum` do histórico continua sendo o original; `node backend/db/pg-native-gate.mjs manifest` também informa `nativeChecksum` da transformação local (não inclui comandos de preparação/limpeza de ACL separados do arquivo transformado). Transferência desconhecida falha fechada.

Referências oficiais: [PostgreSQL 17: createrole_self_grant](https://www.postgresql.org/docs/17/runtime-config-client.html#GUC-CREATEROLE-SELF-GRANT), [ALTER FUNCTION](https://www.postgresql.org/docs/17/sql-alterfunction.html), [CREATE TRIGGER](https://www.postgresql.org/docs/17/sql-createtrigger.html).

## Resultados observados

| Teste | Resultado |
|---|---|
| Gate completo em banco descartável vazio | 43/43 aplicadas, nova execução 0 pendentes |
| Aplicação incremental iniciando justamente antes das 3 migrações de search_path implícito | 19 + 6 + 4 + 14 = 43 |
| Falha deliberada em migração sintética 0044 (somente manifest de teste em memória) | transação revertida; tabela marcador ausente e histórico permaneceu 43 |
| CLI runtime-check | PASS, exatamente duas memberships SET-only, sem CREATE/TEMP, sem propriedade, sem acesso direto meta/platform |
| Owners das funções SECURITY DEFINER | 15/15 esperados, nenhum owner com CREATE no schema; nenhuma função habilitada a PUBLIC EXECUTE |
| Funções exclusivas de trigger | 9/9 sem EXECUTE efetivo para migrador, app ou auth_lookup ao final |
| Memberships do migrador | 36 edges referentes às 18 roles criadas, todas sem INHERIT |
| Testes mock/compatibilidade `node --test backend/db/pg-native-{compat,gate}.test.mjs` | 8/8 PASS |

Para reproduzir: use uma instância PostgreSQL 17.12 local descartável nova e o provisionamento de duas identidades acima. Execute somente com `ATHLYON_NATIVE_DATABASE` de formato athlyon_test_*, confirmação idêntica, porta TCP loopback explícita e identidade/senha de fixture correspondente; `node backend/db/pg-native-gate.mjs apply` e depois `runtime-check` com runtime distinto e grants SET-only. Não use DATABASE_URL, PGHOST, credenciais reais ou ambientes existentes. O harness de integração runtime tem validação independente.

Esta evidência fecha a compatibilidade DDL local com engine nativa. Não prova regras de negócio de todos módulos em Postgres, concorrência, autorização de utilizadores reais, retenção/backup, segurança de produção ou homologação de parceiros. Nada executado em Render ou R7. 

## Incremento 0044 (provisionamento empresa fixture)

Gate foi reexecutado em PostgreSQL 17.12 descartável com nova função explicitamente fixada por SHA256: 44/44 aplicadas, segunda execução 0 pendentes, runtime-check PASS. 16 owners SECURITY DEFINER sem CREATE no schema. Função de provisionamento foi testada com executor dedicado separado, duas chamadas concorrentes idênticas geraram um único recibo, e colisão na última inserção do recibo reverteu toda a nova candidatura. Evidência em `docs/COMPANY-PROVISIONING-DESIGN.md`. As contagens e resultados anteriores da versão 0043 são registros históricos, não afirmações sobre o manifesto posterior.
