# Fila persistente de e-mail transacional — somente demonstração

**Estado: validado localmente por HTTP e PGlite. Não há remetente real, Resend conectado, envio de e-mail, autenticação real ou operação financeira.**
A Fundação de templates está em [TRANSACTIONAL-EMAIL-FIXTURE.md](TRANSACTIONAL-EMAIL-FIXTURE.md).

## Escopo restrito

Migração 0037 cria `email_queue_local` e `email_queue_attempt_local`. O proprietário explicitamente pode enfileirar um **recibo fictício** somente a partir de um evento existente e imutável `payment.confirmed` do outbox operacional, cuja entidade seja um pagamento confirmado, de mesmo tenant/unidade, com conta comercial marcada `fixture-no-real-merchant`. O valor sintético é fixado no cabeçalho; não é informado por parâmetro nem exposto na resposta. Se o pagamento for estornado antes da execução, a tentativa fica registrada como `blocked_source` e exige revisão. Não cria, cancela, estorna, cobra ou modifica pagamentos.

Identidade: empresa + unidade + evento (e unicidade de empresa/unidade/pagamento). O resultado de novo POST para o mesmo evento reutiliza o registro; o middleware geral mantém idempotência de requisição. O cabeçalho é imutável e as tentativas são append-only. RLS com owner `identity.link`, grants por coluna, trigger de origem e cronologia, locks da fila e trilha de auditoria estrutural. Nenhum endereço, conteúdo HTML/texto, token, senha, informação de contato ou credencial do provedor fica no banco ou DTO. A renderização transiente usa template versão 1 e destinatário exclusivamente `athlyon.invalid`; o adaptador não possui transporte externo.

## Entrada HTTP local

Prefixo já existente: `/api/v1/tenants/:tenantId/units/:unitId/`. Somente servidor de fixture, sessão local owner autorizada; POST usa cabeçalho Idempotency-Key e JSON, como os demais módulos.

| Método e recurso | Corpo/resultado |
|---|---|
| GET emailqueue-events | Até 100 eventos confirmados de pagamento sintético ainda não enfileirados, ID, instante, tipo. |
| POST emailqueue-records | `{eventId}` — enfileira ou reutiliza. |
| GET emailqueue-records | Até 100 registros mais recentes do escopo, com histórico. |
| GET emailqueue-records/:id | Registro e histórico no escopo atual. |
| POST emailqueue-records/:id/process | `{outcome}` — executa somente o adaptador fictício, selecionando cenário esperado: accepted/rate_limited/server_error/unknown_outcome/permanent_error. |

DTO sempre `synthetic:true, externalDelivery:false`. Campos de estado: pending, retry_pending, accepted_simulated, failed_permanent, manual_review. Não registrar aceitação de provedor real nem entrega. Uma tentativa antes da próxima oportunidade é recusada; 1 s/2 s de espera para transientes, 60 s para limite de taxa, no máximo 3 tentativas. Após 12 h a nova tentativa é marcada expired quando há comando manual de processamento; não existe ação automática que mude status com o passar do tempo. Revisão e aceitação simulada são terminais. O tempo provém do banco, não de relógio enviado pelo navegador. O limiar temporal de 12 h não foi atravessado em execução real de teste; seu enforcement vem da implementação do trigger, pendente de caso de relógio controlado e execução PostgreSQL nativa.

## Validação reproduzível

```sh
node --test backend/api/modules/email-queue.test.ts backend/integrations/transactional-email-fixture.test.ts
npm run typecheck:backend
```

Resultados observados: 5/5 testes passaram, typecheck backend passou. O teste HTTP cria pagamentos sintéticos pelo fluxo autorizado, enfileira origem existente, verifica deduplicação com chave HTTP diferente, recusa tipo de evento errado e campos extras, testa isolamento por tenant/unidade e papel, confirma retry após **dois reinícios** com banco local persistente, verifica teto de três tentativas, rate limit e falha permanente, histórico imutável e auditoria, estorno antes de processar sem mutação financeira pela fila. O teste usa diretório temporário descartado por ele mesmo. Nenhuma rede externa.

## Limites e próximas aprovações

A entrada exercitada é a API HTTP local e os testes de persistência, não uma página DNS, UI ou e-mail em caixa de entrada. O módulo não é exposto no gateway/preview nem eventos reais do produto; somente o prefixo backend fixture foi ligado. Não há worker, scheduler ou retry automático. O retorno escolhido representa cenário de teste, não resultado de Resend. Não se implementou a persistência de convites/recuperação/verificação porque não há fluxo real de autenticação homologado neste incremento; os modelos continuam disponíveis no simulador offline.

Antes de produção: verificação do domínio próprio Athlyon (não R7), autenticação e escopos reais, fila/outbox persistente em transação com evento de negócio autorizado, locks de worker distribuído (PostgreSQL real), idempotência do provedor e conciliação de ambiguidades, tokens de autenticação de uso único, supressões, política de retenção e privacidade, monitoramento e webhooks autenticados, testes de clientes de e-mail e autorização explícita. O Resend mantém janela de idempotência conforme documentação oficial citada na fundação; não se afirma garantia de entrega.
