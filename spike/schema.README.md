# Spike local de persistência relacional — Athlyon

## Escopo
Prova de conceito **somente em memória** com PostgreSQL via PGlite, dados
sintéticos, sem conexão a qualquer projeto Supabase, banco de produção ou
serviço externo. `schema.sql` é um esquema experimental autocontido para uma
instância vazia, **não uma migração de produção**.

### Modelo testado
- 13 tabelas privadas em `athlyon_spike`: tenant, company, unit, principal,
  membership, student, student_unit, plan, enrollment, contract, invoice,
  entitlement, audit_event. Chaves e referências compostas pelo tenant.
- Unidade pertence a CNPJ/empresa; um aluno pode estar vinculado a mais de uma
  unidade do mesmo tenant sem duplicar sua identidade. Registro na recepção
  cria vínculo inicial atomicamente. Vínculo adicional é autorizado apenas
  ao owner tenant-wide neste spike.
- Escopo da associação por tenant ou por unidade, papéis fixos experimentais
  (owner, manager, reception, finance, auditor). Não é a matriz de permissões
  final; cadastro de usuários e concessão de papéis são operações privilegiadas
  de fixture, não acessíveis ao executor comum.
- Contrato inicia em draft, matrícula em pending, fatura em open, e direito de
  acesso separado. Um identificador de ciclo único impede repetição de fatura
  da mesma matrícula/ciclo, mas não comprova motor financeiro ou idempotência de
  webhook. O executor comum não pode marcar pagamento, assinatura, matrícula
  ou entitlement como confirmados. Contratos e faturas vinculam-se à matrícula
  na unidade correta.
- RLS habilitada e forçada nas 13 tabelas; papéis restritos sem login, superuser
  ou bypass RLS. Permissões de coluna impedem alteração direta de identidade,
  escopo e estados sensíveis. Não há grants para PUBLIC ou clientes Supabase.
- Auditoria básica acionada por triggers em operações de aluno, vínculos,
  plano, matrícula, contrato, fatura, entitlement; registra IDs, ator,
  ação e instante, não os conteúdos dos registros. As duas funções privilegiadas
  de trigger estão no schema privado, com donos distintos sem login, privilégios
  limitados, search_path explícito e sem EXECUTE para PUBLIC.

## Execução
Requer Node.js compatível e `@electric-sql/pglite` versão **0.6.4**, resolvido
pelo nome do pacote. Na raiz do artefato, após instalar as dependências
fixadas do spike:

    node --test spike/schema.test.mjs

Na bancada desta rodada foi usada uma dependência já instalada localmente,
via NODE_PATH, sem instalar serviços. Resultado observado: **14 aprovados,
0 falhas**, Node v24.24.0, PostgreSQL 19.0 (PGlite 0.6.4). A sequência dos
testes usa a mesma base efêmera e fixtures sintéticas.

## Fronteiras da simulação (impedimentos de produção)
- **Não há autenticação real, JWT, sessões do Supabase, MFA, verificação de
  credenciais de terceiros, API, webhook, navegador, ou controle físico de
  acesso.** O runner usa um contexto local da transação definido por executor
  confiável. O papel de execução não pode ser oferecido diretamente a usuários.
  O isolamento pressupõe que apenas o backend autorizado atribua esse contexto,
  a partir de identidade e escopo verificados. A RLS não é autenticação por si
  só. Não aceitar contexto de identidade/tenant diretamente do cliente.
- O papel proprietário/superusuário utilizado no preparo das fixtures não
  representa o executor de produção. A restauração, migração e concessão de
  papéis ainda exigem fluxo administrativo, trilha e autorização específicos.
- Testes de RLS, FKs e grants foram feitos apenas em PGlite local; falta
  repetir com a versão real PostgreSQL/Supabase escolhida, incluindo segurança
  de sessões e pool de conexões, seleção de schemas expostos, permissões e
  validação por APIs. Não executar estes comandos diretamente no Supabase.
- Não há dados de saúde, biometria, menores, CPF ou informações de cartão.
  CNPJ é texto com formato básico (inclusive alfanumérico), sem validação de
  dígito; dados cadastrais fictícios. O escopo de permissões não inclui campos
  sensíveis, perfis de aluno e profissional e fluxo administrativo de produção.
- Não cobre concorrência entre conexões, carga, backup, incidentes, auditoria
  completa de concessões e acessos, reprocessamento, retenção LGPD, assinatura
  jurídica ou estados de pagamento real. Não há comprovação de pagamento;
  direito de acesso pendente na fixture não autoriza catraca.
- Planos são restritos à unidade; regras compartilhadas em rede e contratos
  multinível ainda devem ser modelados. Exclusão física de aluno sem vínculos
  foi exercitada apenas em fixture; produção exige retenção/portabilidade e
  decisão de descarte aprovada.
- O log de auditoria básico não é prova criptográfica de imutabilidade, nem
  garante captura de toda atividade privilegiada.

## Fontes consultadas em 29/12/2026
- https://supabase.com/changelog.md
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- https://www.postgresql.org/docs/current/ddl-constraints.html

Status: **spike local testado**. Nenhuma implantação, homologação ou conformidade
comprovada em ambiente real; gates da Fase 3 continuam pendentes para produção.
