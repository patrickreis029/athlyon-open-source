# Convite Auth administrativo — adapter e política local
**30/12/2026 • Fixture somente, não produção, sem envio externo.**

## Fluxo solicitado

A candidatura não cria login por si. A equipe Athlyon revê CNPJ,
empresa, representante, contato autorizado, contrato e escopo. Após
aprovação formal e provisionamento **inativo** registrado, somente
administrador da plataforma com sessão criptograficamente verificada,
AAL2 e autorização viva (revisor original nesta fatia restrita)
pode autorizar convite. Recebido o convite, o responsável **define sua
própria senha** e configura/verifica MFA pelo provedor oficial. A
confirmação de identidade não ativa ERP, trial, contrato legal ou
pagamento. O período experimental só começa quando as demais
condições comerciais/legais e disponibilização efetiva de acesso
forem validadas pelo serviço de licença. Nada é cobrado automaticamente
pela aceitação do convite.

O fluxo local preexistente 0043/0046 registra candidatura e revisão
fictícias; 0044 provisiona tenant, empresa, unidade e principal/
membership desabilitados para o subject do solicitante **sintético**
que já possuía sessão de fixture. Não confundir esse subject com
uma conta oficialmente criada no Supabase. No fluxo real sem
auto-signup, o identificador Auth só pode ser vinculado ao registro
de provisionamento após retorno autoritativo do provedor, com
proteção contra account linking indevido e colisão. Esse vínculo
real e ordem transacional ainda exigem migração/arquitetura revisada.
Não habilitar o principal/membership existente por confirmação
simulada. Não usar e-mail informado pelo solicitante sem confirmação
e revisão de contato/representação.

## Adapter implementado

`backend/identity/admin-invite.mjs` exporta somente uma prova local
em memória e um estado de prontidão Supabase **fixamente desabilitado**.
Sem servidor HTTP, SDK, banco, chamadas de rede, serviço de envio,
signup, senha, credencial, geração de link real ou acesso. Qualquer
tentativa em NODE_ENV=production falha fechada; provider só pode ser
o mock criado pelo próprio módulo, não um objeto de transporte real.

- `createAdminInviteFixture({verifySession,loadTarget,isPlatformAdmin,provider,clock})`.
  Os dois callbacks de leitura e o verificador são fronteiras confiáveis do
  servidor; jamais dados do browser. Target exige candidatura sintética
  `approved_fixture`, evidência de revisão persistida, contato autorizado,
  comprovante de provisionamento e owner/acesso desabilitados. Preserva
  snapshot hash de todos campos de escopo, reviewer, subject, provision
  e referência de contato; sem email/endereço/CPF.
- `issue(authorization,{applicationId,requestKey})`: valida sessão AAL2
  e admin vivo/original, reserva chave idempotente antes de invocar
  mock. Uma emissão por candidatura e chave; replay idêntico retorna
  receipt, nova chave/candidatura divergente falha. Resultado incerto ou
  indisponível vira `delivery_unknown_fixture`, não reenvio automático
  nem nova conta. Limite 1.000 registros em memória, sem persistência.
- `createFakeAdminInviteProvider` simula convite de uma hora (limite
  exclusivo no vencimento). Gera token local sintético de 32 bytes; retém
  **somente hash SHA-256** e entrega o token exclusivamente em callback
  efêmero confiável de teste, nunca no DTO, banco, log ou URL.
  `redeemFixtureForTesting` consome uma única vez com token e subject
  vinculados, vencimento e revogação; `completeSetupFixtureForTesting`
  representa confirmação de contato, senha configurada e MFA
  verificado sem receber/gerar/guardar senha, código de MFA ou token
  real. Esses métodos são utilitários do harness, não endpoints
  que o solicitante pode chamar para declarar flags verdadeiras.
- `confirm(authorization,{inviteId,verificationRef})`: verifica sessão
  assinada AAL2 do **subject vinculado**, obtém prova exclusivamente do
  mock provider (não flags recebidas), exige token consumido/setup
  completo, timestamps válidos e mesma aprovação/provisionamento/
  contato atuais, tudo dentro da expiração. Replay do mesmo receipt
  confirmado retorna histórico, não consome de novo ou ativa nada.
- `revoke(authorization,{inviteId})`: admin AAL2 vivo e original; bloqueia
  localmente qualquer confirmação posterior, revogação mock quando
  providerInviteId conhecido. Em resultado de emissão incerto, não
  afirma que houve revogação do provedor. Revogação não cria outro
  convite e não modifica dados do ERP.
- `get`: somente admin original vivo AAL2. DTO de IDs, estados, clocks
  e receipts não secretos, explicitamente `synthetic:true`,
  `externalDelivery:false`, `realAccessEnabled:false`,
  `trialStarted:false`, `billingCreated:false`, `legalSignature:false`
  mesmo após confirmação. Nenhum campo bruto de token, senha, e-mail,
  segredo, URI ou dado de provedor.

## Provedor oficial: documentação e gates

- [Supabase users / inviting users](https://supabase.com/docs/guides/auth/users):
  Admin pode convidar usuário por e-mail; confirmação permite finalizar
  configuração, e a validade do convite acompanha Email OTP Expiration
  (padrão de uma hora, configuração real não consultada).
- [inviteUserByEmail](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail):
  chamada de Admin SDK em servidor; efetua envio de e-mail, **não foi chamada**.
- [generateLink](https://supabase.com/docs/reference/javascript/auth-admin-generatelink):
  alternativa para entrega customizada; devolve dados sensíveis da ação,
  não usar ambos os fluxos nem gerar/linkar por fora sem decisão aprovada.
- [Configuração geral Auth](https://supabase.com/docs/guides/auth/general-configuration):
  desabilitar novos signups públicos, confirmar e-mail, revisar providers
  e templates de recuperação/convite. Não alterar projeto existente.
- [Email templates](https://supabase.com/docs/guides/auth/auth-email-templates)
  e [verifyOtp](https://supabase.com/docs/reference/javascript/auth-verifyotp):
  fluxo de callback/verificação oficial com redirect allowlist literal
  HTTPS, ação vinculada ao tipo convite e proteção de sessão. Não
  inventar token ou verificar senha no ERP.
- [MFA Auth](https://supabase.com/docs/guides/auth/auth-mfa)
  para enrollment/verify e AAL2. Confirmar versão/provedor, não expor
  seed TOTP, backup code, refresh token ou dados de sessão.
- [Sessões](https://supabase.com/docs/guides/auth/sessions) e
  [signout](https://supabase.com/docs/guides/auth/signout): revogação
  gerenciada e liveness independente, JWT de acesso pode continuar
  válido até expiração. Não afirmar revogação instantânea por apagamento
  do convite ou do usuário. A prova `supabase-session-liveness` é local.
- [Erros oficiais Auth](https://supabase.com/docs/guides/auth/debugging/error-codes)
  distingue convite expirado/usado. Provar consumo atômico e rejeição
  em homologação gerenciada, não extrapolar mock.
- [Changelog](https://supabase.com/changelog.md) revisto, 30/12/2026.

Próximas etapas **bloqueadas**, sem ações externas nesta rodada:

1. Confirmar projeto Auth dedicado Athlyon, sem dados/usuários reais
   antes da entrada comercial autorizada, desabilitar auto-signup,
   confirmar providers, redirect e sessão/MFA de administrador/usuário.
   Não usar outro projeto legado, não criar conta ou credencial real.
2. Selecionar o fluxo **único** Admin Auth oficial após autorização.
   Se `inviteUserByEmail` for selecionado, entrega é gerida pelo Auth;
   Resend SMTP/domínio próprios devem estar verificados. Se selecionar
   `generateLink` + worker transacional, armazenar apenas referências
   minimizadas e prova de envio; preservar segredo somente no limite
   autorizado do serviço. Não enviar link em chat, frontend, log,
   histórico de candidatura ou canal não aprovado. Não usar domínio
   de outra empresa. Segredo de Admin Auth exclusivamente no serviço
   restrito, jamais em Vercel/client/PGlite/repo.
3. Registro durável exige escopo privado, permissão AAL2, reserva
   transacional idempotente e vínculo do convite/provedor ao receipt
   da aprovação/provisionamento. Não há idempotência oficial do
   Admin Invite garantida nesta documentação; se timeout após criação
   ou envio, reconciliar identidade/evento oficial como operação
   ambígua, bloquear retomada automática; não gerar novo token/conta
   ou vincular por e-mail sem revisão. Testar concorrência, restart,
   revogação, expiracão, reutilização, autorização e duplicidade.
   O módulo novo é **em memória** e não substitui a trilha de banco
   em desenvolvimento independente; nenhuma migração foi tocada.
4. Checar após consumo real invite, contato e AAL2 com verificador
   confiável, vincular subject autoritativo sem depender de
   user_metadata, conta/membership inativo até gate de contrato
   e acesso; não expor fluxo public self-signup. Revogar o
   vínculo e sessões conforme política real, não presumir que
   provider cancelou uma emissão incerta.
5. Testar fluxo de homologação isolado com contatos expressamente
   autorizados, sem enviar e-mails ou criar identidades neste
   estágio; só então considerar ligação às rotas e painel admin.

## Evidência local

`node --test backend/identity/admin-invite.test.mjs`:
2/2 testes. O primeiro integra aprovação real **do fixture** 0043/0046,
provisionamento 0044 e prova assinada criptográfica local, lê recibo
via consulta fixture privilegiada do harness (não resolver runtime
aprovado), comprova AAL2/admin/reviewer, duplicidade, token consumido
uma vez, subject distinto recusado, confirmação por prova e MFA
representadas, revogação. Contagens de tenant/principal/membership/
invoice/license permanecem iguais **ao estado já provisionado antes
do convite**, principal e membership permanecem desabilitados.
Segundo cobre expiração, mudança de fonte/consentimento, resposta
ambígua, indisponibilidade, retry bloqueado, revogação incerta e guard
de produção. Não se testou Supabase, envio, autenticação real, senha,
MFA real, assinatura GOV.BR, trial ou produção.
