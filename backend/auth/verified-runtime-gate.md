# Composição obrigatória de sessão e licença — runtime local

Novo ponto explícito de composição: createVerifiedRuntimeGate em
verified-runtime-gate.mjs. Recebe banco e verificador de sessão confiáveis,
repositório autoritativo de licença (loadEntitlement) e resolvedor de sessão
BFF (resolveServerAuthorization), origem local explícita. Não aceita adapter
pré-montado ou fallback. A composição utiliza createAuthAdapter e
createEntitlementGate existentes e injeta somente o adapter protegido no
servidor operacional verificado. Nenhuma configuração real foi habilitada.

- start({port:0}) inicia apenas o servidor HTTP loopback local. O adapter
  protegido também chega aos serviços assinados especializados de matrícula
  e agenda construídos pelo próprio servidor, além dos módulos genéricos,
  consultas e cadastros. Consolidado de rede é escopo tenant owner-only e
  explicitamente leitura (sem opção de escrita). Respostas vazias 4xx de rota
  malformada podem ocorrer antes de autenticar, sem consulta/efeito.
- withBffRequest(request,target,callback) usa a sessão resolvida no servidor,
  nunca token/role/actor enviado pelo browser. Rejeita headers de demo,
  Authorization vindo diretamente do browser BFF, seleção forjada de
  actor/role/tenant/unit/licença e origem incompatível. Exige Origin exato
  nas mutações e AAL2, valida UUIDs do alvo (não autoridade). A sessão é
  verificada novamente pelo mesmo adapter. A origem é só HTTP loopback
  nesta fatia, e o callback é interno e confiável, nunca código do cliente.
- Cada operação resolve licença fresca após sessão e membership, antes de
  ler, escrever ou devolver replay idempotente. O loader ausente bloqueia
  construção; retornando null/estado inválido nega 403; indisponível 503.
  Licença vencida, suspensão, escopo incorreto e sessão revogada bloqueiam
  operação. Nenhuma comunicação com GOV.BR, PSP ou identidade real.
- A fábrica não substitui automaticamente as APIs fixture históricas; elas
  continuam destinadas somente aos seus testes. Não montar em produção
  (composição e gate rejeitam NODE_ENV=production). O teste usa snapshots
  simulados da interface do futuro repositório, não evidência autoritativa
  real. Não confundir o campo source com autenticação de evidência.

## Próximo passo concreto antes de habilitar clientes

Montar repositório transacional real aprovado conforme entitlement-gate.md,
vincular ao Auth real no staging interno TLS, garantir que somente esta
composição (ou versão revisada equivalente) esteja acessível às rotas
operacionais. Para BFF real: SSR/cookie seguro, sessão liveness, CSRF ligada à
sessão, no-store, origin/host confiáveis, limites, mapeamento explícito por
rota e método; não expor callbacks genéricos nem tokens para o cliente.
Inventário de rede precisa de leitura sob snapshot estável e testes nativos
de concorrência. Rotas mínimas de suporte, cancelamento e cobrança expirada
devem ter política própria e não virar bypass operacional. Revisar toda a
superfície de rotas e APIs não operacionais antes da implantação. Nenhuma
dessas dependências foi homologada neste incremento.

## Evidência

node --test backend/auth/verified-runtime-gate.test.mjs — 2/2 PASS.
HTTP loopback: seis famílias de leitura, no-store, sessão ausente e demo
negadas, escopo isolado; cadastro, modalidade e matrícula pendente
sintéticos, replay; expiração exata com a mesma sessão assinada bloqueia
todas leituras e replays, fatos de aluno/agenda/matrícula/fatura/pagamento
inalterados; suspensão, ausência/indisponibilidade de licença, unidade sem
licença bloqueia a rede; BFF com sessão de servidor, origem/headers/alvo
negados, AAL2, expiração e revogação; configuração sem loader e produção
negadas. Nenhuma alteração de rotas centrais, migrações, frontend ou serviços.
