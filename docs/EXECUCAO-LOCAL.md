# Athlyon | Execução local e evidências — Fase 6

**Escopo:** desenvolvimento e sandbox local. Não conectar Supabase remoto, catraca, PSP, e-mail ou dados reais. Não usar servidor de desenvolvimento na internet. O HTML antigo é referência de UX, não aplicação principal.

## Requisitos e execução

Trabalhe na raiz `athlyon-next`. Node 24 e npm. Pacotes separados para raiz (provas técnicas/adaptador local) e frontend.

### Dependências e testes do domínio histórico

Comandos confirmados existentes em `package.json` e registros da Fase 5:

```sh
npm ci --ignore-scripts
npm test
node docs/validate-contract.mjs
```

`npm test` nessa configuração histórica executa `spike/*.test.mjs`. Não confundir esse resultado com a cobertura dos módulos novos. As evidências originais estão em `evidence/RELATORIO.md`, `evidence/spike-tests.log`, `evidence/openapi-check.log`. Para rodar o servidor demonstrativo histórico, `npm run demo` (localhost:8787; prefixo /demo, não produto ERP). A suíte histórica inclui testes do frontend HTML em comando próprio `node ux/ux-logic.test.mjs`; sua execução não demonstra o frontend Next.js da Fase 6.

### Backend Fase 6 — comando informado pelo responsável

Requer Node 24 com suporte a TypeScript stripping nativo; HTTP stdlib. O backend local usa adaptador PGlite e fixtures sintéticos. A partir da raiz:

```sh
node backend/api/server.ts
```

Porta prevista padrão 8790, loopback 127.0.0.1. A confirmação da disponibilidade e da jornada depende dos testes finais. Testes informados pelos responsáveis:

```sh
node --test backend/db/*.test.mjs
node --test backend/api/*.test.ts
```

O adaptador `backend/db/index.mjs` exporta `createDb()`, consulta privilegiada limitada a migração/fixtures, `withContext({tenantId,actorId}, fn)` para transação de contexto e `close()`. Não utilizar esse adaptador com dados reais. PGlite local não prova Supabase/Auth/RLS remoto, resiliência, pool ou concorrência multi-processo de produção. Nenhuma credencial externa requerida.

### Frontend Fase 6 — scripts presentes

`frontend/package.json` declara Next.js/React/TypeScript. A partir da raiz:

```sh
cd frontend
npm ci --ignore-scripts
npm run typecheck
npm run build
npm run dev -- --hostname 127.0.0.1
```

`npm ci` requer lockfile do frontend gerado e revisado; se o arquivo ainda não estiver no checkout, **não presumir instalação reproduzível** até integração final. O frontend deve obter URL local da API pelo adaptador/configuração de ambiente documentada pelo responsável. Não direcionar a API de dev para endpoint remoto. O endereço padrão Next.js é 3000; confirmar na saída do processo. Build usa script `next build --webpack`; após build, opção `npm run start -- --hostname 127.0.0.1` para verificar produção apenas local.

**Status dos comandos novos:** declarados/informados pelos agentes responsáveis, aguardam evidência de execução nesta rodada. Registrar stdout, exit code, runtime e limites; não afirmar PASS pelo fato de comando existir.

## Protocolo de teste manual sintético

- Executar backend local e frontend em outra sessão; testar rota real com fixture (não credencial pessoal). Verificar que UI usa API local e nenhuma requisição externa.
- Abrir ERP, verificar identificação do tenant/unidade de demonstração. Criar aluno fictício, matricular, gerar fatura, observar estado pendente e confirmar apenas por simulador. Alteração deve aparecer em consulta de estado e persistência local. Testar operação repetida e tentativa negada segundo fixtures disponíveis.
- Inspecionar desktop e viewport 320/390/768; navegação e botões essenciais acessíveis, sem overflow de página, erros JS ou dados falsamente reais. Registrar screenshots com rótulo ambiente local.
- Identificar o que foi exercitado de verdade, o que foi simulado e o que é apenas estrutura visual. Não afirmar cobertura dos 61 endpoints do contrato por uma jornada.

## Matriz de API implementada x planejada

`docs/openapi.json` contém 45 caminhos e 61 operações propostas de contrato. **Somente o mapa obtido dos handlers e testes do backend de Fase 6 deve ser chamado implementado localmente**, acompanhado de método e evidência. Prefixo /demo da Fase 5 é independente. Não publicar, usar URL fictícia .invalid, enviar credenciais ou ativar webhooks.

| Grupo | Situação |
|---|---|
| API de identidade/tenant/cadastro/matrícula/fatura/pagamento/acesso | Em desenvolvimento; conferir rotas e testes reais da Fase 6 |
| Parceiros, PSP, catraca física, cobrança SaaS, e-mail | Sem homologação e sem execução externa |
| Estoque, CRM, treinos, agenda, BI, portal de desenvolvedores | Contrato/roadmap; cobertura deve ser verificada no código, telas vazias não equivalem a implementação |
| Eventos/outbox | Contrato e spike; durable worker e entrega externa têm gates separados |
| OpenAPI completo | Validação estrutural anterior; não afirmar lint formal nem cobertura total |

O relatório de evidência final deve registrar diferenças deliberadas entre nomes de rota/estados e draft OpenAPI, evitando falsa equivalência. O README raiz deve apontar para esta documentação quando incorporado pelo integrador.

### Revalidação histórica nesta rodada

No runtime observado Node v24.24.0/npm 11.21.3, em 29/12/2026, `node docs/validate-contract.mjs` retornou PASS estrutural (45 caminhos, 61 operações, 50 schemas e 597 refs locais) e `npm test` retornou 39 testes aprovados, zero falhas, ainda sobre `spike/`. Não equivale ao teste do backend novo nem lint formal OpenAPI. Nenhuma despesa/serviço externo acionados nesta verificação.

### Diferenças de contrato a acompanhar

Na inspeção do helper HTTP em desenvolvimento (`backend/api/http.ts`), o limite local é 8192 bytes e a resposta de erro é um objeto JSON `{error:{message}}`, em contraste com os limites candidatos de 256 KiB e application/problem+json do contrato futuro. Isso é diferença deliberadamente registrada, não compatibilidade v1 comprovada. Alterações futuras devem ter testes e versão de migração. A UI contém fixtures explícitas para papéis e planos; somente uma captura de tela não comprova integração com API.

## Atualização final da rodada Fase 6 (29/12)

Substitui os estados intermediários acima: lock frontend presente; build e typecheck aprovados pelo responsável React; teste browser real aprovado com 7 perfis e 4 larguras, sem erros JS/overflow e com integração de matrícula/fatura/pagamento sintético/direito de acesso. Backend HTTP e DB: 16/16 testes aprovados pelo integrador. Rota health e Problem Details alinhados parcialmente; consultar backend/api/README.md para divergências remanescentes. Registros em evidence/FASE6-RELATORIO.md, foundation-tests.log e react-browser-tests.log. A agenda, CRM, estoque e outros módulos ainda não equivalem a serviços persistentes. 

### Incremento — Equipe, perfis e permissões

A API local agora expõe a fatia de gestão de equipe, sob `/api/v1/tenants/:tenantId/units/:unitId`: GET/POST `team-profiles`, `team-members`, `team-invites`; GET `team-candidates`, `team-permissions`, `team-audit`; POST `team-profiles/:id/revoke`, `team-members/:id/revoke`, `team-invites/:id/revoke`. Escrita por owner fixture, Idempotency-Key, perfil e unidade atrelados ao servidor. Catálogo disponível: read, student.write, plan.write, enrollment.write, invoice.read, invoice.write. Leitura é pré-requisito; invoice.write exige invoice.read. Perfis e permissões são efetivos na API local, não mera ocultação visual. Pessoa já existente em fixture recebe grant, revogável. Convite recebe referência DEMO-, sem e-mail, sem criação de conta, sem aceite de convite. Não há autenticação Supabase/produção nem funcionário real.

Frontend: componente TeamAccess.tsx/CSS Module, BFF `/api/team-demo` exclusivo do sandbox, recusa produção e usa apenas localhost. Mostra dados do banco local sem fallback, distingue estado revogado e perfil desativado, disponibiliza UI de confirmação. Owner real, identidade, aceitação segura de convite, entrega de e-mail, trial/produção, política de expiração e administração interunidades mais abrangente são futuras etapas. A UI não substitui as checagens de autorização do backend.

Revalidação independente nesta rodada: `node --test backend/api/server.test.ts` retornou 3/3 aprovados, `node --test backend/api/team.test.ts` retornou 1/1 aprovado, `npm run typecheck` na pasta frontend passou após o componente e BFF. Teste Chromium dedicado `ATHLYON_CHROMIUM_PACKAGE=/caminho/para/chromium/build/index.js node frontend/team-browser-test.cjs` a partir da raiz, com ambos servidores locais ativos — resultado registrado separadamente quando executado.

**Resultado E2E de equipe, 29/12/2026:** Chromium 158.0.8127.0 aprovado. Next.js local 3101 → BFF → API/PGlite 8790; perfil com permissões `read` e `student.write`, atribuição à pessoa fixture, convite DEMO, revogação de convite/membro/perfil e consulta isolada de unidade. 12 vistas (4 larguras × 3 abas), zero erros JS e zero overflow. Arquivos `evidence/team-browser-tests.log`, `evidence/screens-react/desktop-equipe.png` e `evidence/screens-react/mobile-equipe-convite.png`. O teste comprovou gravação real **no banco sintético local**, não autenticação de produção, envio de e-mail, aceitação de convite ou autorização real de terceiros.

### Incremento — Ficha do aluno e ciclo de vida

A ficha local em Alunos é servida por `/api/student-demo`, BFF exclusivo de loopback que recusa produção. API local canônica: GET/PATCH `students/:id`, GET `students/:id/access-state`, POST `students/:id/block|unblock|archive`, POST `enrollments/:id/freeze|reactivate|cancel`, GET `payment-method-readiness`, todos no escopo tenant/unidade. Operações administrativas owner fixture; edição nome/referência sintéticos, If-Match e Idempotency-Key. Bloqueio sobrepõe cobertura nominal; desbloqueio não cria direito. Trancamento preserva vigência; reativação é condicionada à cobertura elegível. Cancelamento terminal; arquivamento administrativo status DB `inactive` (UI "Arquivado") preserva histórico, não apaga dado e não é operação LGPD de exclusão. Motivo livre não está implementado; alterações são auditadas. Usuário recepção vê ficha somente leitura no seletor visual demo (não autenticação de produção). Cartão recorrente permanece aguardando provedor oficialmente homologado; nenhuma coleta de PAN/CVV/token.

**Resultado local, 29/12/2026:** execução independente `node --test backend/api/lifecycle.test.ts` 1/1 PASS; Chromium 158.0.8127.0: edição, bloquear/desbloquear, trancar/reativar, cancelar/arquivar, histórico de matrícula e entitlement preservados, cartão desabilitado, 4 viewports sem erros JS/overflow, Next.js→BFF→API→PGlite. `evidence/student-browser-tests.log` e capturas `evidence/screens-react/desktop-ficha-aluno.png`, `mobile-ficha-aluno.png`. Repro: servidores locais 8790 e 3101 ativos; `ATHLYON_FRONTEND_URL=http://127.0.0.1:3101 ATHLYON_CHROMIUM_PACKAGE=/caminho/para/chromium/build/index.js node frontend/student-browser-test.cjs`. Nenhum cadastro real, exclusão física, cobrança ou integração externa realizada.

### Incremento — Planos e contrato configurável

Contrato local: GET/POST `/plans`, GET/PATCH `/plans/:id` no escopo tenant/unidade. POST/PATCH aceita preço em centavos (BRL), período, modalidade fixed_term/recurring/package/day_pass, maxEnrollments, entryLimit/entryPeriod, dias ISO e janela local de horário. Edição owner fixture com If-Match e idempotência. UI ContractPlans.tsx e BFF `/api/plans-demo` exclusivamente loopback e sem produção; lista e grava catálogo real local. Vagas referem-se a matrículas da unidade (pendentes, ativa, trancada), não agenda/turma; backend retorna seatsOccupied/seatsAvailable. Configurar recorrência não implica cobrança automática, e fatura de pacote/período customizado permanece indisponível. Snapshot de matrícula mantém preço e política da versão contratada após edição. Não implica multiunidade nem passagem/catraca. Contador local de entradas é teste sintético: períodos dia/semana/mês e verificação de horário por timezone da unidade; não há botão/endpoint de passagem física.
Revalidação independente: `node --test backend/api/plans.test.ts` 1/1 PASS, e `npm run typecheck` frontend PASS. Teste navegador `frontend/plans-browser-test.cjs` aguardando integração de navegação e registro de execução.

**Resultado E2E Planos, 29/12/2026:** Chromium 158.0.8127.0 aprovado: criou plano por interface (R$ 124,95, uma vaga, oito entradas/semana, Seg–Sáb 07:00–19:00), matrícula pela API local ocupou vaga, nova tentativa rejeitada com 409, editou preço R$ 180,50 e doze entradas; snapshot da matrícula anterior manteve 12495 centavos e oito entradas. Escopo de Jardins isolado de Centro, avisos de modalidades ainda não integradas, quatro larguras sem erros JS/overflow de página. Primeira execução falhou por seletor ambíguo do Playwright; corrigido no script e rerodado com sucesso. Arquivos `evidence/plans-browser-tests.log`, `evidence/screens-react/desktop-planos.png`, `mobile-planos-formulario.png`. Repro servidores 8790/3101 locais: `ATHLYON_FRONTEND_URL=http://127.0.0.1:3101 ATHLYON_CHROMIUM_PACKAGE=/caminho/para/chromium/build/index.js node frontend/plans-browser-test.cjs`. Este teste comprovou seleção contratual pela API, não a integração visual da recepção (testada separadamente pelo responsável do fluxo). Sem operação de cobrança, passagem ou serviço externo.

**Refinamento 29/12/2026:** status comercial do plano agora exibe "Ativo", separado da capacidade "Lotado" quando zero vagas livres. Teste Chromium repetido com 409 de capacidade e badge Lotado, preço e política congelados, zero erros/overflow. Capturas atualizadas em `desktop-planos.png`, `desktop-planos-formulario.png`, `mobile-planos-formulario.png` (formulário preenchido R$149,90 / 50 vagas / 3 entradas semanais / Seg–Sáb 07h–19h). Valores exclusivamente fictícios. Não implica venda recorrente, pacote faturado nem passagem física.
