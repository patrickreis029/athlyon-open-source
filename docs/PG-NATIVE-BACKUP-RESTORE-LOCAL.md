# Recuperação de backup — PostgreSQL local, ambiente sintético

## Escopo

Ensaio de recuperação com PostgreSQL 17.12 (Debian 17.12-0+deb13u1), dois clusters distintos e descartáveis, portas TCP aleatórias **somente loopback**, bancos gerados pelo harness. Não utiliza DSN, banco já existente, backup de cliente, credencial externa, dados reais ou serviço hospedado. O ensaio não é política de backup gerenciado nem aprovação para produção.

## Procedimento reprodutível

Executar a partir da raiz do projeto, com executáveis PostgreSQL 17 disponíveis, usuário não root, ambiente não produção:

```sh
node backend/db/pg-native-backup-restore-harness.mjs /caminho/pg17/bin /caminho/pg17/share
```

O harness cria um banco de origem vazio, aplica migrações existentes pelo gate nativo, define login de runtime separado com papéis SET-only, cria seed sintética e registra contagem de estoque com auditoria e idempotência. Usa `pg_dump` formato custom e `pg_dumpall --roles-only --no-role-passwords`. Arquivos e senhas geradas ficam em diretório privado temporário; não são passados em argv nem impressos. O destino é inicializado separadamente e o banco de aplicação não existe antes do restore. A única normalização do script global é a instrução exata CREATE ROLE do superusuário bootstrap que initdb já criou no destino com o mesmo nome: preservam-se ALTER ROLE, grants e grantors. Não suprime erros. Restauram-se papéis primeiro via psql ON_ERROR_STOP, depois archive custom via pg_restore --create --exit-on-error. Não usa --no-owner, --no-acl nem --clean em banco existente. Após restore, confirma senhas de migrador/runtime ausentes e estabelece senhas novas exclusivamente de fixture. Ao final encerra os dois processos PostgreSQL e remove arquivos temporários.

## Resultado observado

- PASS PostgreSQL e pg_dump 17.12.
- 46 migrações presentes no snapshot final da rodada; gate de migração restaurado aplicou 0 pendências.
- Archive custom aproximadamente 1,11 MB (varia conforme seed/versão), catálogo contém histórico de migração e contagem física.
- 17 tabelas representativas comparadas por contagem e SHA-256 de JSON ordenado: migrações, empresas, unidades, identidade, vínculos, alunos, planos, matrículas, contratos, faturas, direitos, estoque, movimentos, contagens, idempotência e auditoria.
- 442 objetos relacionais; 246 políticas; 6.736 grants de colunas; 4 schemas; 128 rotinas; 23 papéis; 42 vínculos de papéis comparados. Propriedade, ACL efetiva (ACL padrão equivalente a NULL normalizada), flags RLS/FORCE, políticas, configurações de funções, grants/ grantors, opções de papéis e ACL do banco iguais.
- Runtime restaurado mantém exatamente dois papéis SET-only, replay retorna mesma contagem sem duplicar, saldo 4, tentativa de alteração não autorizada rejeitada e totais das tabelas representativas preservados. Dois clusters removidos ao final.

## Limites e próximos gates

1. `pg_dump` de um banco **não** contempla papéis globais. O arquivo de papéis local omitindo senhas exige recriar segredos autorizados; não transporta credenciais reais. Não abrange tablespaces extras, configurações de cluster, autenticação gerenciada, storage de objetos, e-mails, serviços integrados ou backup de infraestrutura.
2. A paridade compara dados de 17 tabelas representativas e catálogos da aplicação, não todos os artefatos de todos os provedores. O restore foi em versão equivalente; não valida upgrade entre versões.
3. Nenhum RPO, RTO, PITR, retenção, criptografia de backup em repouso ou backup fora do ambiente é certificado pelo ensaio. Medir restauração com volume realista, selecionar armazenamento restrito e cifrado, retenção LGPD, verificação de integridade, separação de permissões, rotação de chaves e teste periódico antes de produção.
4. Planos gratuitos hospedados não ganham backup gerenciado por este procedimento. Confirmar recursos, permissões, limites, custos e procedimentos oficiais do provedor selecionado; não executar dump/restore em Supabase ou outro serviço online sem autorização e procedimento específico.
5. Este harness remove os arquivos ao final e não entrega um backup reutilizável. Recuperação operacional real deve ter plano versionado e aprovado, simulação de perda, responsabilidade e teste de aplicação segura após restore.
