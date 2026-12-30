# Candidato de prontidão PostgreSQL privado — staging (2026-12-30)

**Estado: BLOQUEADO para operações.** Este módulo não exporta um adaptador
transacional de ERP, não inicia um cliente, não possui CLI/rota HTTP e não
está ligado a deploy. Os testes usam clientes simulados sem rede.

## Motivo da separação

O serviço de saúde existente faz somente uma sondagem somente leitura do
banco isolado. Não reutilizar sua configuração nem sua credencial principal
para o runtime. A documentação oficial do Render declara que certificados
internos são autoassinados e os modos verify-ca/verify-full não são
suportados nesse endpoint. TLS com autenticação do servidor é necessário para
o runtime que trata dados sensíveis; rede privada e criptografia sem
identificação do servidor não atendem esta condição.

Fonte oficial consultada em 2026-12-30:
https://render.com/docs/postgresql-creating-connecting#ssl-modes-for-internal-connections

A existência ou ausência de uma alternativa privada oficialmente suportada
com hostname/SAN e âncora de confiança verificáveis ainda precisa de
confirmação do provedor. Não baixar certificado da conexão e confiar nele
(TOFU); não relaxar a validação, copiar segredos, habilitar acesso externo,
alterar a allowlist ou usar um banco de outro projeto como atalho. Nenhuma conexão
ou provisionamento remoto foi realizado por este módulo.

## Configuração proposta (não habilitada)

Somente configuração de servidor, separada das credenciais de saúde e de
migração:

- `ATHLYON_STAGING_RUNTIME_READINESS_ENABLED=1`
- `ATHLYON_STAGING_RUNTIME_CONFIRM=athlyon_staging_db`
- `ATHLYON_STAGING_RUNTIME_HOST`: placeholder reservado `staging-db.example.invalid`; não é um destino operacional.
  O código distribuído não contém nenhuma identidade de infraestrutura real.
  A adaptação a um ambiente de homologação exige revisão explícita do escopo,
  não aceitar origem/DSN arbitrários.
- `ATHLYON_STAGING_RUNTIME_DATABASE=athlyon_staging_db`
- `ATHLYON_STAGING_RUNTIME_USER=athlyon_staging_runtime`: login dedicado ainda
  não confirmado como existente. Não usar o usuário principal do Render.
- `ATHLYON_STAGING_RUNTIME_PASSWORD`: segredo de runtime gerado e
  armazenado no cofre de servidor; nunca em arquivo versionado, log ou URL.
- `ATHLYON_STAGING_RUNTIME_TRUSTED_CA_PEM`: uma CA vigente e autenticada por
  canal oficial independente; não aceitar CA ou certificado de usuário final
  obtido de sessão não autenticada. A capacidade de fornecimento não foi
  demonstrada pelo Render para o endpoint atual.

`stagingRuntimeConnection(env)` é puro, não conecta. Devolve parâmetros de
driver com `rejectUnauthorized:true`, TLS >=1.2 e verificação de hostname fixo;
não aceita overrides PostgreSQL/DSN/SSL. Não serializar a configuração, que
contém segredo. `probeStagingRuntimeReadiness(config, clientFactory)` exige
factory explicitamente injetada e confiável; não instancia driver padrão, não
recebe parâmetros de HTTP. Executa transação somente leitura e consultas
fixas de catálogo, prova alternância dos dois papéis previstos, encerra a
transação/cliente em todos caminhos e omite detalhes de falha.

## Critérios de liberação não atendidos

1. Confirmar TLS privado suportado e hostname/CA verificáveis, testar
   handshake real com rejeição de certificado inválido; não substituir por
   TLS sem autenticação.
2. Provisionar login runtime sem SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/
   REPLICATION/INHERIT, apenas associações SET de `athlyon_app` e
   `athlyon_auth_lookup`, sem privilégios ADMIN, papéis aninhados, ownership,
   TEMP/CREATE, ACL direta em tabelas/colunas/sequências ou acesso direto aos
   schemas. Separar migrador/admin e manter acesso externo desabilitado.
3. Executar migrações revisadas em ambiente isolado e auditoria independente
   dos checksums do manifesto. O runtime não deve obter leitura da tabela
   privada de migrações; presença de metadata no catálogo não demonstra que
   o manifesto foi aplicado. `manifestVerified` e
   `readyForOperations` permanecem falsos no módulo.
4. Repetir verificação nativa com identidade real limitada, RLS, testes
   positivos e negativos de autenticação autorizada, rollback/contexto e
   concorrência; somente depois discutir configuração operacional.
5. Revisar backups/recuperação, DNS privado, rotação de credenciais e
   certificados e aprovação explícita de publicação. Não há coleta de
   pessoas/empresas, provisão, assinatura SaaS ou pagamento nesta etapa.

O adaptador `pg-local.mjs`, exclusivo loopback e banco descartável, permanece
inalterado. A prova nativa PG17 local demonstra o runtime de teste, não a
viabilidade gerenciada. Não confundir esta configuração candidata com
prontidão em staging ou produção.
