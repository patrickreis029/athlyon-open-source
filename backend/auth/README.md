# Fundação de identidade autenticada (desenvolvimento isolado)

**Estado: validada em fixture local, integração Supabase real não validada.**
Nenhum recurso externo foi criado, nenhuma credencial real ou banco remoto foi
acessado. A API de demonstração `x-demo-session` anterior não é autenticação;
este adaptador é separado para evitar promover acidentalmente aquela API.

## Reproduzir

No diretório raiz Athlyon, após instalar as dependências padrão:

```bash
npm --prefix backend/auth ci --ignore-scripts
node --test backend/auth/*.test.mjs
```

Dependências fixadas e lockfile local: @supabase/supabase-js 2.121.0, jose 6.3.1,
pg 8.23.1. Nenhuma chave privada persistida. Não versionar node_modules ou .env.

## Componentes e limites

- `session.mjs` usa JOSE para verificar JWT real RS256 de emissor sintético
  isolado, chave RSA 2048 criada em memória, algoritmo/issuer/audience restritos,
  expiração curta, sujeito UUID, sessão vinculada ao sujeito, assurance AAL1/AAL2,
  usuário autenticado não anônimo. Emissão local apenas por fixture explicitamente
  enumerada; registro em memória permite revogação imediata na simulação.
  Não é login real, MFA real, serviço OAuth, refresh ou Supabase local. A
  verificação criptográfica foi executada, não mockada.
- `createSupabaseSessionVerifier` é a fronteira planejada com SDK oficial
  verificado no lockfile, sem conexão nesta rodada. Recebe configuração do
  servidor (URL HTTPS de projeto Supabase, chave **publishable**, função
  estrita de consulta de sessão ativa). Usa `auth.getClaims(token)` para
  validação do JWT, verifica issuer/audience/subject/session_id/exp/iat/aal e
  rejeita anônimo, confirma a identidade via `auth.getUser(token)` e exige
  confirmação ativa de sessão pelo servidor. Nenhum metadado editável pelo
  usuário, papel, tenant, email ou unidade é fonte de permissão. O servidor
  deve configurar explicitamente TTL de JWT compatível (padrão interno 15 min).
  Não há fallback para headers de demo, serviço secreto ou claims decodificados.
  Construir a função não executa consulta; chamada real depende de ambiente
  autorizado e homologação. URL customizada, SSO e third-party JWT não estão
  nesta fatia. Erros de verificação são fail-closed.
- Migração 0009 adiciona papel NOLOGIN e NOBYPASSRLS `athlyon_auth_lookup` com
  leitura apenas do principal mapeado ao sujeito verificado e vínculos ativos
  na empresa/unidade selecionada. Sem tabela exposta ao Data API, sem grant
  anon/authenticated, sem DDL em auth.users e sem conexão com Supabase.
  O contexto de lookup é transacional, configurado somente pelo backend.
- `createAuthAdapter({db,verifySession})` recebe authorization Bearer e
  escopo solicitado da rota, valida sessão, resolve sujeito -> principal/vínculo
  e repete verificação no contexto de negócio com a RLS atual. Callback recebe
  `tx,context,auth`, com `context={tenantId,unitId,actorId}` derivado do banco
  e `auth={owner,assurance}`. A autoridade de domínio permanece em RLS e
  `can_unit`; role, actor ou unidades passados pelo cliente não são autoridade.
  Escopo sem unidade só explicitamente permitido e proprietário confirmado.
  `requireAal2` habilita gate para operações sensíveis. AAL local é fixture,
  não evidência de MFA real.
- `pg-local.mjs`: esqueleto de adaptador native PostgreSQL com pg.Pool
  limitado explicitamente a 127.0.0.1, banco descartável athlyon_test_* e
  usuário athlyon_dev_runtime; bloqueia produção, sem DSN e sem conexão
  executada. Runtime verifica login sem superuser/bypass/createrole/createdb,
  transações READ COMMITTED parametrizadas, SET LOCAL ROLE para contexto e
  rollback. Deve ser provisionado por identidade de migração separada;
  **não é um adaptador de produção**. PostgreSQL nativo não estava disponível
  no workspace; teste apenas valida rejeição da configuração indevida. O
  banco da integração local é PGlite já existente, não PG multi-processo.
- Logs da aplicação nunca devem incluir Authorization, cookies, senha,
  chave ou token. Não cachear páginas/respostas autenticadas. Nenhuma
  emissão de sessão, autorização real ou convite exposta por HTTP aqui.
- `verified-server.mjs` é entrada HTTP loopback separada, somente leitura
  de escopo e alunos nas rotas padrão, usando serialização e consultas reais
  do domínio existente. Requer adaptador verificado injetado pelo servidor;
  rejeita header de demonstração mesmo com token válido; não tem emissão de
  JWT, mutações ou fallback. Teste usa fetch contra a porta local efêmera,
  sem serviço externo. Não substitui o servidor ERP completo.

## Evidência

Suítes auth.test.mjs e verified-server.test.mjs: 3/3 testes com vários cenários. Token assinado e sujeito
mapeado em PGlite, isolamento entre duas redes/unidades, permissão owner
derivada do banco apesar de campo de papel solicitado, AAL2 para sensíveis,
sujeito desconhecido/desabilitado/sem vínculo, revogação de vínculo, sessão
revogada/expirada, emissor distinto, header de demo não aceito, papel de
lookup sem login/leitura operacional. Rejeição de configuração inválida
do Supabase/native PG sem abrir conexão. Entrada HTTP real local devolveu 200
para leitura assinada, 401 sem sessão/demonstrativa/revogada, 403 fora de
escopo, 404 para mutação; respostas no-store.

## Gate para autenticação real Supabase/produção (não executado)

1. Autorizar projeto/ambiente descartável de homologação e custo, revisar
   schema/migrações/RLS e implementar ligação de usuário verificado ao
   principal por convite aceito (sem auto-provisionar proprietário).
2. Política de assinatura assimétrica/JWKS/rotação, expiração de token e MFA
   real; callback server-only de sessão ativa validado contra registro
   confiável de sessões do Auth e sujeito. Consultas ao servidor não são
   garantia automática de revogação de JWT; sem esse callback, adapter não
   inicia. Revisar LGPD e prevenção de vazamento de credenciais.
3. Criar login de runtime mínimo, grants explícitos de roles necessários
   e sem acesso de migração/admin, schema privado/Data API não exposto,
   conexão TLS/pooler e timeouts. Testes nativos de RLS, transações, isolamento
   multiprocesso, concorrência e rollback, auditoria independente. O esqueleto
   loopback não será promovido a produção sem adaptação e revisão.
4. Integrar middleware Auth às rotas públicas reais com proteção de sessão,
   login/registro/invite/refresh/logout por fluxo oficial, MFA/reautorização
   sensível, cookies e CSRF quando usados, rate limits, suporte/revogação,
   testes E2E com usuários sintéticos. Não usar fixture labels. Site não
   publicado; produção somente após evidências/aprovação.
5. Testar ambiente Supabase autorizado, sem aplicações de terceiros,
   confirmar Auth getClaims/getUser, expiração, revogação, sessão ativa,
   MFA e regras de dados; nenhuma dessas homologações foi realizada.

Fontes oficiais verificadas nesta rodada (29/12/2026):
[Changelog](https://supabase.com/changelog.md),
[JWT](https://supabase.com/docs/guides/auth/jwts),
[JWT Signing Keys](https://supabase.com/docs/guides/auth/signing-keys),
[getClaims](https://supabase.com/docs/reference/javascript/auth-getclaims),
[getUser](https://supabase.com/docs/reference/javascript/auth-getuser),
[Sessions](https://supabase.com/docs/guides/auth/sessions),
[Signout](https://supabase.com/docs/guides/auth/signout),
[SSR advanced](https://supabase.com/docs/guides/auth/server-side/advanced-guide).

## Incremento local: cadastro e correção com sessão verificada (29/12/2026)
A API operacional separada e vinculada ao loopback (`verified-operations.mjs`) agora aceita POST /students e PATCH /students/{id}, sem fallback de cabeçalhos demonstrativos. A criação exige `student.write` atual da unidade, permite recepção autorizada e requer sessão fixture assinada AAL2; correção é exclusiva do proprietário com mesma permissão. Ambas usam chave de idempotência escopada por principal/empresa/unidade e validação de corpo (nomes Aluno Exemplo ..., referência DEMO- obrigatória para cadastro, dados reais não suportados); a correção usa `If-Match` e responde com ETag, sem alteração administrativa de acesso. GET individual retorna ETag. O registro não cria matrícula, contrato, fatura ou direito de entrada.

Teste real HTTP loopback + PGlite: `node --test backend/auth/verified-students.test.mjs`. Validou criação por recepção, rejeição de JWT sem AAL2, financeiro, sessão ausente/revogada, vínculo de recepção revogado com JWT ainda válido, cabeçalho demo, unidade/tenant incorretos e corpo indevido; replay sem duplicar; colisão de chave; edição owner-only com versão desatualizada recusada; nenhuma matrícula criada. Resultado PASS.
Isso amplia a fronteira de autorização local com sessão assinada de fixture, **não** habilita autenticação real, MFA real, login/registro comercial, produção ou acesso de alunos. O BFF do preview continua explicitamente sintético, sem promoção de suas sessões.

### Atualização 30/12/2026 — PostgreSQL 17 nativo
O harness backend/db/pg-native-runtime-harness.mjs confirmou 43 migrations, reaplicação 0, rollback, contexto resetado, dois papéis SET-only e chamadas operacionais HTTP assinadas de fixture, cadastro/idempotência, revogação e isolamento entre unidades/tenants em PostgreSQL 17.12 local. Não é login real, MFA/provedor externo ou deploy. Ver docs/PG-NATIVE-COMPAT-LOCAL.md. O adapter separado pg-staging.mjs é apenas readiness read-only injetado e fail-closed até viabilidade TLS/ACL e manifesto atestado; não abre conexão automaticamente.
