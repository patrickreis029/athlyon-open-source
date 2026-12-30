# Barreira de licença operacional — contrato local, não conectado

A camada entitlement-gate.mjs prepara verificação obrigatória de licença
depois da validação de sessão, principal e associação viva pelo
createAuthAdapter, e antes da consulta/mutação do domínio. Não substitui RLS,
não cria autenticação paralela, não modifica rotas e está desativada em
produção. O avaliador não concede uma licença; avalia um snapshot de esquema
estrito fornecido por futuro repositório autoritativo.

## Estado e evidências
- Escopo tenant, empresa/CNPJ canônico completo e unidade exato, revisão
  positiva e leitura recente (observedAt até 30s, sem relógio ou evidência
  futura). Repositório verificado no servidor é pré-requisito; source não
  autentica evidência. O DTO da fixture trial-policy e estados/papéis da
  interface são rejeitados.
- Candidato aprovado com referência de revisão; login criado explicitamente
  pela administração Athlyon, com UUID do ator administrativo, referência de
  provisionamento, aceite verificável de convite e verificação da identidade
  vinculados ao candidato. Ordem: aprovação, criação administrativa, aceite
  do convite, verificação da conta, assinatura, ativação. Criação do login
  não inicia trial; não há autocadastro.
- Assinatura GOV.BR comprovada para titular individual autorizado, poderes,
  versão/hash, relatório e aceite do documento correspondente. Representação
  conjunta bloqueada até implementada. A assinatura é evidência declarada
  pelo futuro repositório, não verificação criptográfica realizada aqui.
- Status operacional suspenso/encerrado/indeterminado não passa. Trial válida
  [activatedAt, endsAt) de exatamente 168h UTC. Cancelamento antes do fim
  impede conversão; acesso da trial pode permanecer até o fim se não suspenso.
- Durante trial ativa, fornecer paid:null (propostas/mandatos futuros são
  registros separados). Após vencimento, somente contrato aceito, obrigação,
  recibo oficial confirmado com valores BRL e hash/escopo exatos e período
  ativo conferem cobertura. Nunca checkout visual, pendência, divergência ou
  estorno. Recebimento depois da data não retroage cobertura.
- Comprovante automático exige mandato anterior ao vencimento, autorização
  assinada separada, titular, hash/versão, limite de valor, período válido,
  ausência de revogação anterior/igual à confirmação. Revogação posterior não
  apaga cobertura já paga, mas bloqueia novas cobranças; estorno ou suspensão
  bloqueiam acesso. Nenhum meio de débito é definido/ativado pelo código.

## Integração necessária antes de produção
1. Repositório SQL versionado/atomicamente atualizado com evidências oficiais
   de aprovação, criação de login pela administração, convite/identidade,
   poder de representação, contrato, ativação, cancelamento e pagamentos.
   Garantir unicidade global do trial por CNPJ, replay/concorrência e trilha
   auditável; não promover referências sintéticas.
2. Injetar repositório via createEntitlementGate({adapter,loadEntitlement}).
   loadEntitlement(tx,context,auth) somente server-side, mesma transação do
   contexto autenticado. Nenhum header/body controla estado/licença/relógio.
   Falha do repositório bloqueia 503; evidência inválida/ausente bloqueia 403
   sem revelar dados.
3. Usar wrapper central em TODAS as rotas operacionais, SSR e artefatos de
   dados. Login, suporte, consulta de cobrança, cancelamento e saída precisam
   de rotas segregadas com escopos mínimos e autorização viva, não bypass
   genérico. Não alterar segurança de emergência física.
4. Rede: proprietário, opção interna allowTenantScope:true e
   networkReadOnly:true, inventário completo consultado por SQL no mesmo RLS;
   todas unidades precisam passar e mesmo CNPJ deve ter trial idêntica.
   A camada local confere inventário novamente após callback. Antes de
   produção, exigir snapshot transacional estável (REPEATABLE READ ou
   isolamento revisado) para impedir phantoms entre inventário, snapshots e
   relatório e callback exclusivamente de leitura. PGlite não demonstra
   concorrência multi-conexão ou isolamento estável.
5. Proibir efeitos externos em transação de gate, testar revogação/expiração
   concorrente, revalidar operações sensíveis quando perder validade.
   Nunca registrar dados/tokens/evidências em logs. Testar PG nativo e Auth
   real em staging autorizado antes de abrir clientes. Avaliador e wrapper
   negam produção até revisão e integração explícitas.

## Evidência
node --test backend/auth/entitlement-gate.test.mjs backend/auth/verified-network-indicators.test.mjs
— 7/7 PASS local. Timestamps no limite de 1ms; criação administrativa/convite
ausentes, assinatura/identidade/escopo divergentes, suspensão/cancelamento,
recibo incompleto ou estornado, mandato expirado/revogado, adaptador e
sessões assinadas locais, negativa antes do callback, inventário de rede,
inconsistência por CNPJ, produção bloqueada e regressão de indicadores.
Nenhum acesso real, rede externa, migração ou alteração de rota.
