# BFF assinado — primeiro recorte de runtime local (30/12/2026)

**Estado: módulo isolado validado; sem route mount, login público, autenticação
gerenciada, conexão remota ou integração às telas.** Não modifica API demo e
não tem fallback para ela. O termo verified-local significa uso do caminho
assinado real **no ambiente local sintético**, não ambiente comercial.

## Fronteira proposta

`createVerifiedBff({enabled:true,mode:'verified-local',appOrigin,backendOrigin,
 loadSession,verifySession,resolveAuthorizedScope})` é fábrica **somente
servidor**, opt-in explícito, falha fechada em NODE_ENV=production.
Ambos origins são fixos, distintos, HTTP em 127.0.0.1 e portas explícitas;
sem DSN, URL fornecida pelo browser, proxy/redirect/fallback, host alternativo.
Não existe instância default, header de sessão demo, token hardcoded,
rota Next pública ou configuração real. O módulo importa Node crypto e
não deve ser importado por componente cliente.

**Sessão de browser proposta:** cookie `__Host-athlyon-session` contém
somente handle opaco aleatório de 32 bytes (base64url), não JWT. A emissão
ainda não existe; produção exigirá cookie Secure, HttpOnly, SameSite
apropriado (preferir Strict), Path=/ e sem Domain, TTL/rotação, revogação
e vínculo ao storage interno. O navegador não recebe token backend.
`loadSession(handle)` recebe somente handle e deve consultar storage
server-side com registro ativo/expiração, contendo JWT assinado, subject,
session_id, expiresAt, e **hash SHA-256 do token CSRF**. O teste utiliza
handles aleatórios, sessões assinadas sintéticas e mapas em memória,
não registra cookie de verdade no navegador. Storage de sessão real,
encriptação, expiração, revogação, cookie issuer e fluxo SSR Auth
permanecem gates. **Sem auto-cadastro de conta/login:** após análise
e aprovação da candidatura pela equipe Athlyon, somente a equipe
autoriza e cria a identidade por fluxo administrativo auditável. Convite
seguro, de uso único, revogável, expira e vincula destinatário/empresa;
o responsável define a própria senha e configura MFA por Auth oficial.
O BFF só aceita identidade ativa e escopo autorizado originados desse
fluxo, não de cadastro público. O período gratuito começa após acesso
realmente disponibilizado, não a aprovação, envio ou clique do convite;
nenhuma cobrança automática. Não criar ou emitir convites neste módulo.

`verifySession(authorization)` é verificador criptográfico confiável
(p. ex. adapter existente de sessão oficial após homologação); revalida
subject/session_id/expiry e assurance. O BFF compara com registro em
storage e não aceita JWT no header de browser. `resolveAuthorizedScope`
recebe somente identidade já verificada e token server-side; seleciona
tenant/unidade por preferência **armazenada no servidor**, vinculada à
mesma identidade e sessão, consulta permissões/vínculos vivos em banco,
devolve IDs autorizados com subject/session_id correspondentes. Não
passar Request, cookie de tenant, header de unidade, IDs indicados por
body ou query para o resolver. Alteração de preferência de unidade
requer endpoint separado com verificação viva e CSRF, ainda não criado.
A autorização final continua na API via token assinado e RLS,
não no BFF; testar revogação entre as duas checagens antes de produção.

## Recorte de rotas (paths candidatos, ainda não montados)

| Método/path | Permissão e limites |
|---|---|
| GET /api/verified-bff/students | Lista, cursor UUID e limit 1..100 opcionais |
| GET /api/verified-bff/students/:id | Registro da unidade autorizada |
| GET /api/verified-bff/plans | Lista, cursor/limit opcionais |
| GET /api/verified-bff/plans/:id | Plano da unidade autorizada, projeção mínima |
| POST /api/verified-bff/students | AAL2 + CSRF + Idempotency-Key UUID; name e memberRef fictícios |
| PATCH /api/verified-bff/students/:id | AAL2 + CSRF + Idempotency-Key UUID + If-Match versão; edição de name/memberRef fictícios |

Não há proxy genérico de recursos/ações (financeiro, pagamentos, ativação,
admin, integrações, rede consolidada, assinatura, matrícula ainda fora
deste recorte); cada uma exigirá contrato BFF e autorização próprios.
Planos retornam somente id, nome, versão, status, período, moeda/preço e
escopo; não são editor de contrato. Estudantes seguem os nomes/ref
sintéticos exigidos pelo backend atual. Listas/detalhes checam escopo
tenant/unidade de **cada** linha e projetam somente chaves conhecidas.
Headers de autoridade fornecidos pelo cliente (Authorization,
x-demo-session, x-tenant-id, x-unit-id, x-actor-id etc.) são recusados;
browser não pode escolher destino externo. Backend não recebe cookie,
token CSRF ou headers de browser, apenas token assinado e campos explícitos.
Nenhum cookie/redirect/error detalhado do backend é repassado.

## CSRF, limites e erros

Mutações exigem Origin exatamente igual ao origin configurado
(sem fallback a sec-fetch-site), contexto same-origin quando
header presente e token CSRF de 32 bytes em `x-athlyon-csrf`,
comparado em tempo constante ao digest no registro de sessão.
O token CSRF deverá ser emitido no bootstrap confiável e não em URL/log.
JSON limitado por bytes, sem content-type alternativo; idempotência
reaproveita a mesma chave para o mesmo intento e versão. Em timeout/
resposta indeterminada não inventar sucesso: consultar/reenviar o mesmo
intento pelo mecanismo idempotente, sem novo pagamento ou ação automática.
Resolver/verificador/storage e transporte possuem deadlines locais;
origins de backend fixos, redirects proibidos. Respostas e erros
genéricos usam private/no-store, Vary: Cookie, no-referrer, sem CORS.
Nenhuma mensagem de erro, stack, credential ou token externo propagado.
 
## Evidência observada

`node --test frontend/lib/verified-bff.test.mjs`:
teste de integração atravessa o BFF, storage em memória, JWT criptográfico
local, resolução por adaptador live de membership, HTTP assinado real
loopback, PGlite e DTO de retorno: dois tenants, unidade alternativa,
recepção cadastra/replay, proprietário corrige, conflito/stale version,
CSRF e AAL2, sessão/membership revogada, tentativa de headers/browser
escopo recusada. Teste de configuração/mocks: origin e sessão,
upstream errado, duplicatas/paginação e escopo divergente, resposta e
redirect inesperados, falha fechada/no-store. Frontend TypeScript
validado. Não foi criado servidor público, rota/browser, cookie real
ou conexão Supabase. Os testes são do handler, não uma UI autenticada
por browser em produção.

## Próximos gates

1. Homologar Auth real e verificação de sessão ativa em projeto dedicado,
   storage de sessão, emissão/rotação de cookie e CSRF; provisionamento
   exclusivamente administrativo após aprovação, convite/personalização
   de senha/MFA pelo responsável e fluxo de login/logout/revogação e decisão comercial ainda não montados.
2. Endpoint privado do backend com TLS verificado, resolução de empresa/
   unidade autorizada em banco real, regras de troca de unidade e
   rechecagem de associação/assurance, não confiar em cookie/header de
   seleção. Registros e métricas minimizados, sem persistir token bruto
   indevidamente; revisar LGPD e política de retenção.
3. Adaptar configuração explicitamente à arquitetura publicada aprovada
   (não desligar guard de produção como atalho). Validar SameSite/Secure,
   CSRF, proxies confiáveis, concorrência e timeouts reais.
4. Integrar uma rota/página de cada vez após aprovação, revogando toda
   autenticação demo do caminho real, testar ponta a ponta por navegador.
