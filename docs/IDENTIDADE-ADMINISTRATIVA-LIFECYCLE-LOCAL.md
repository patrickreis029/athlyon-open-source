# Identidade administrativa: trilha local (0047)

**Estado:** validado em fixture PGlite e PostgreSQL 17.12. Nenhum usuário real, senha, envio, token, login, assinatura ou licença foi criado. A candidatura não cria conta; a administração provisiona somente após aprovação embasada em 0046. A identidade operacional de 0044 continua desabilitada. Nenhum endpoint público ou produção foi habilitado.

## Fluxo e fronteiras

| Estado gravado | Significado exclusivamente sintético |
|---|---|
| provisioned (versão 0, sem evento) | aprovação persistida e scaffold inativo 0044 já existentes |
| invited | referência administrativa à emissão de convite fixture |
| revoked | revogação antes de aceite; somente nova emissão permite prosseguir |
| accepted | referência ao aceite fixture do convite vigente |
| identity_reviewed | referência à análise humana simulada de identidade/poderes; não é verificação oficial |
| signature_pending | referência a preparação/revisão de documento; não é contrato aceito |
| activation_pending | referência a revisão pendente de ativação; **não significa assinatura verificada, direito de acesso nem trial iniciado** |

A trilha não coleta nem persiste link de convite, token, senha, segredo de MFA, documento pessoal ou assinatura. Não replica o adapter de convite independente feito pelo outro módulo. O serviço aceita referências UUID e SHA-256 não secretas de recibos sintéticos registrados pelo administrador de plataforma AAL2; não afirma autenticar recibos externos. Em futura integração, as referências deverão vir de recibos confirmados pelo adaptador confiável e vinculados à identidade, candidatura e provedor, nunca de valores declarados pelo cliente. A sessão do responsável e provas reais de identidade/poderes e assinatura oficial ainda precisam de implementação e revisão. O fluxo deve permitir sessão restrita para contrato depois de convite e definição de senha/MFA sem permitir ERP. Nenhum auto-signup. O trial de 168h começa somente após ativação real futura, não neste estado.

## Contrato interno (sem rota)

`createCompanyIdentityLifecycleService({db,verifySession})` requer verificador de sessões sintéticas e transação confiável, indisponível em produção. `history(authorization,applicationId)` devolve estado derivado/versionamento/recibos. `append(authorization,applicationId,{requestKey,expectedVersion,state,previousEvidenceRef,evidenceRef,evidenceSha256})` exige exatamente os seis campos. Todas as refs UUID são públicas internas e não secretas; digest hexadecimal 64 caracteres refere-se à evidência fixture. `previousEvidenceRef` nulo apenas no primeiro registro; eventos subsequentes apontam a evidência do predecessor. Mesma requisição/ator retorna recibo idempotente; mudança de estado/ref/versão/digest sob a mesma chave conflita. Recibos e digest não podem ser reutilizados entre candidaturas. Versão é sequência local, limitada a 100 eventos para fixture.

Migration 0047: RLS forçada, privilégios admin SELECT/INSERT delimitados, nenhum UPDATE/DELETE, app/applicant sem acesso, SELECT administrativo de colunas mínimas apenas para principal/membership referenciados em provisionamento. Verificação de aprovação persistida 0046, escopo tenant/principal/membership 0044 e ambos desabilitados no trigger a cada gravação. Bloqueio transacional serializa a sequência. Não altera tabelas funcionais, licenças ou estado de autenticação. A fronteira JWT/AAL2 fica no serviço confiável; RLS não verifica JWT por si. Não há prova de validação criptográfica ou habilitação do ERP.

## Evidências

- `node --test backend/admin/company-identity-lifecycle.test.mjs`: PASS (1 suíte de jornada, aprovação inexistente, acesso applicant/AAL1, transição fora de ordem, replay, reuso entre candidaturas, revogar/reemitir, referência predecessor exata, presença de estados e principal/membership desabilitados).
- `node backend/admin/company-identity-native-harness.mjs <bin PG17> <share PG17>`: PostgreSQL 17.12 PASS em cluster descartável loopback, 47 migrações ordenadas, replay 0, aprovação/rollback, replay concorrente de convite, revogação/reemissão e caminho completo mantendo principal/membership desabilitados.
- Sem custo, sem acesso externo, sem mutation de recursos reais. Não significa homologação ou prontidão de produção.
