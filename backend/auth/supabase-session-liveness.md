# Supabase Auth — verificação de sessão viva (30/12/2026)

**Estado: implementação do callback e SQL candidato testados localmente;
provisionamento/uso gerenciado BLOQUEADOS.** Nenhum projeto Supabase foi
conectado, nenhuma tabela Auth real foi lida ou alterada, nenhum service
role, segredo, configuração ou usuário foi criado.

## Comportamento documentado

- [User sessions](https://supabase.com/docs/guides/auth/sessions#how-to-ensure-an-access-token-jwt-cannot-be-used-after-a-user-signs-out):
  a claim `session_id` identifica a sessão. Sign-out removido no servidor
  elimina as sessões afetadas, mas uma linha presente pode ter excedido
  inatividade/timebox e aguardar refresh/limpeza.
- [Signing out](https://supabase.com/docs/guides/auth/signout): o JWT
  de acesso não deixa de existir imediatamente quando os refresh tokens
  revogados são descartados. O escopo global/local/others importa.
- [Código oficial Auth](https://github.com/supabase/auth/blob/master/internal/models/sessions.go):
  modelo e validade incluem id, user_id, not_after, created_at e
  refreshed_at; o último timestamp pode ser gravado como UTC sem timezone.
  É evidência de código upstream, não garantia da versão gerenciada atual.
  Não ler tabela de refresh tokens para reconstruir tempo ocioso; a
  política candidata falha fechada pela referência mais conservadora
  (created_at quando refreshed_at ausente).
- [Changelog](https://supabase.com/changelog.md) e documentação revisados.
  Configurações avançadas (timebox/inatividade/single-session) dependem
  do plano. Não adotar ou contratar plano automaticamente.

O callback existente `createSupabaseSessionVerifier` continua validando
JWT (issuer/audience, expiração, subject, session_id, AAL) e `getUser`.
O novo `createSupabaseSessionLiveness({readOnlyPool})` é o callback
`isSessionActive`: consulta **somente o par de UUID já verificado**,
retorna verdadeiro exclusivamente se o banco responder booleano true;
ausente/inativo responde false; indisponibilidade, identidade, resultado
ou clock/timeout inválido falham fechados. O login dedicado consulta o
banco primário (não réplica eventualmente consistente) e função privada
sob transação READ ONLY, timeout de consulta e limite de tempo total.
Pool injetado pelo servidor, sem driver/URL/segredo/rota pública.
Não registrar UUID, token, SQL bind, payload ou erro bruto. Expor apenas
erros genéricos e métricas agregadas. Nenhum cache positivo.

**Limite:** validade é instantânea à leitura. Logout concorrente depois
dela não torna atômica uma operação em outro banco. Revalidar antes
das operações sensíveis conforme arquitetura, junto do controle de
permissões do Athlyon, AAL2 quando necessário e JWT curto. Isso não
substitui identidade, RBAC, revogação ou supervisão de sessão. Não
prometer revogação em tempo zero, equivalência a todas as regras
internas do Auth ou proteção contra sessão já furtada.

## SQL candidato — somente para projeto novo dedicado Athlyon, após aprovação

**Não executar no projeto legado ou de outro produto.** O bloco usa nomes
próprios e começa com o login NOLOGIN/política desabilitada. Confirmar
versão, tabela, tipos (uuid e timestamps; UTC de timestamps sem timezone),
chave primária, permissões e RLS de auth.sessions, existência de auth.uid,
capacidade de criar/grantar papel/owner de função e separar credencial
em um projeto dedicado autorizado. Se o provedor não permitir uma
das permissões mínimas sem alterar regras de Auth gerenciado, bloquear,
não usar superuser/service_role em runtime, não desativar RLS.
Função SECURITY DEFINER estritamente limitada é necessária aqui para
não conceder SELECT de sessões ao login de conexão. Proprietário
dedicado NOLOGIN, sem BYPASSRLS, recebe apenas SELECT de cinco colunas.
A função reside em esquema não exposto ao Data API, sem grant a PUBLIC,
anon/authenticated/authenticator/service_role; `session_user` exige o
login dedicado originário, `auth.uid()` deve ser NULL (conexão interna
direta, nunca contexto JWT do PostgREST). Não setar claim GUC para
impersonar usuário. Não abrir esse lookup em RPC pública. O usuário
final não seleciona livremente UUID por parâmetro externo: somente a
fronteira de verificação de JWT chama a função. Advisory: conferir
que o login não herda permissão adicional via PUBLIC ou associação de
papéis em projeto gerenciado; se houver, corrigir por procedimento
aprovado antes do uso, nunca alterar grants globais do legado.

```sql
BEGIN;
CREATE ROLE athlyon_session_liveness_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION NOINHERIT;
CREATE ROLE athlyon_session_liveness NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION NOINHERIT;
CREATE SCHEMA athlyon_auth_private;
REVOKE ALL ON SCHEMA athlyon_auth_private FROM PUBLIC;
GRANT USAGE ON SCHEMA athlyon_auth_private TO athlyon_session_liveness_owner,athlyon_session_liveness;
GRANT USAGE ON SCHEMA auth TO athlyon_session_liveness_owner;
GRANT SELECT(id,user_id,created_at,not_after,refreshed_at) ON auth.sessions TO athlyon_session_liveness_owner;
GRANT EXECUTE ON FUNCTION auth.uid() TO athlyon_session_liveness_owner;

-- No configuration guesses. Administrador deve verificar política oficial
-- e escolher limites Athlyon conservadores, nunca desativar sessão por
-- fornecer NULL ou valor inválido. Default bloqueia toda autenticação.
CREATE TABLE athlyon_auth_private.session_liveness_policy(
 singleton boolean PRIMARY KEY CHECK(singleton),
 enabled boolean NOT NULL DEFAULT false,
 timebox_seconds integer CHECK(timebox_seconds BETWEEN 60 AND 31536000),
 inactivity_seconds integer CHECK(inactivity_seconds BETWEEN 60 AND 31536000),
 provider_policy_reviewed boolean NOT NULL DEFAULT false,
 review_valid_until timestamptz,
 CHECK(NOT enabled OR (timebox_seconds IS NOT NULL AND inactivity_seconds IS NOT NULL AND provider_policy_reviewed AND review_valid_until IS NOT NULL))
);
INSERT INTO athlyon_auth_private.session_liveness_policy(singleton) VALUES(true);
REVOKE ALL ON athlyon_auth_private.session_liveness_policy FROM PUBLIC;
GRANT SELECT ON athlyon_auth_private.session_liveness_policy TO athlyon_session_liveness_owner;

CREATE FUNCTION athlyon_auth_private.session_is_active(p_subject uuid,p_session_id uuid)
 RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog
 SET timezone='UTC'
 AS $fn$
 SELECT session_user='athlyon_session_liveness'
   AND auth.uid() IS NULL
   AND p_subject IS NOT NULL AND p_session_id IS NOT NULL
   AND EXISTS(
     SELECT 1
     FROM auth.sessions s
     CROSS JOIN athlyon_auth_private.session_liveness_policy v
     WHERE s.id=p_session_id AND s.user_id=p_subject
       AND v.singleton AND v.enabled AND v.provider_policy_reviewed AND statement_timestamp()<v.review_valid_until
       AND s.created_at IS NOT NULL AND s.created_at<=statement_timestamp()
       AND (s.not_after IS NULL OR statement_timestamp()<s.not_after::timestamptz)
       AND statement_timestamp()<s.created_at::timestamptz + v.timebox_seconds*interval '1 second'
       AND coalesce(s.refreshed_at::timestamptz,s.created_at::timestamptz)>=s.created_at::timestamptz
       AND coalesce(s.refreshed_at::timestamptz,s.created_at::timestamptz)<=statement_timestamp()
       AND statement_timestamp()<coalesce(s.refreshed_at::timestamptz,s.created_at::timestamptz)+v.inactivity_seconds*interval '1 second'
   )
 $fn$;
REVOKE ALL ON FUNCTION athlyon_auth_private.session_is_active(uuid,uuid) FROM PUBLIC;
-- Ownership transfer may require a trusted DB administrator to grant
-- temporary CREATE on the schema and SET membership to its owner,
-- then remove those temporary privileges. Do not run as the runtime.
GRANT CREATE ON SCHEMA athlyon_auth_private TO athlyon_session_liveness_owner;
ALTER FUNCTION athlyon_auth_private.session_is_active(uuid,uuid) OWNER TO athlyon_session_liveness_owner;
REVOKE CREATE ON SCHEMA athlyon_auth_private FROM athlyon_session_liveness_owner;
GRANT EXECUTE ON FUNCTION athlyon_auth_private.session_is_active(uuid,uuid) TO athlyon_session_liveness;
COMMIT;
```

O uso de `statement_timestamp()` é de relógio do banco consistente, com
limite exclusivo (igual ao vencimento nega). `refreshed_at` ausente
usa criação, não updated_at (outro tipo de alteração poderia prolongar
sessão); valor futuro ou anterior à criação nega. Não consultar tokens,
IP, e-mail ou user agent. O proprietário da função nunca é login;
papéis de frontend não têm grant ao esquema/execução. O login recebe
apenas EXECUTE, não SELECT da tabela gerenciada nem tabela de política.

### Critérios antes de habilitar política e login

1. Projeto dedicado expressamente aprovado, conexão TLS com peer
   verificado e endpoint primário documentado, login limitado separado
   de admin/migrador. Sem Data API exposto para esquema privado.
2. Verificar política Auth real (timebox/inatividade/single-session e
   regras AAL/SSO/refresh). Definir limites Athlyon positivos, explícitos,
   iguais ou mais restritivos que máximos autorizados; política default
   permanece desabilitada. Se configuração de single-session, low-AAL ou
   regras do provedor não puderem ser validadas nesta fronteira, bloquear
   esta integração até adaptação revisada. `provider_policy_reviewed`
   deve ser controlado por administrador independente, com validade explícita
   (review_valid_until; vencimento bloqueia) e revisto após
   mudanças do provedor/versão/setting; não habilitar por flag de browser.
3. Verificar ACL efetiva de anon/authenticated/authenticator/service_role
   e PUBLIC; nenhuma associação direta/indireta ao owner ou login.
   Auditar ausência de SELECT de auth.sessions pelo login, de privilégios
   de modificação, ownership ou CREATE/TEMP, e testar falha pelo schema
   ausente. Revogar permissões extras somente no projeto autorizado.
   Não desabilitar RLS nem adicionar policy de leitura ampla a Auth.
   Rodar advisors oficiais e revisar security definer.
4. Provisionar LOGIN/password forte em canal administrativo protegido,
   sem segredo versionado, e default_transaction_read_only/statement
   timeout no papel dedicado. Revogar LOGIN/EXECUTE em incidente.
   Validar limites de pool, conexão, query, política/fencing operacional,
   e logs sem UUIDs/valores bind. Instanciar pool no servidor (não no
   browser) e injetar exclusivamente no callback do verifier oficial.
5. Provar login/sessão reais **somente em homologação autorizada**:
   mesma sessão/user, sessão de outro user nega, sign-out local/global/
   others, timeout/inatividade sem refresh, not_after, alteração de
   senha, AAL e revogação; testar indisponibilidade e concorrência.
   Validação do source upstream não comprova implementação em serviço
   gerenciado. Não habilitar Auth público antes dos gates.
