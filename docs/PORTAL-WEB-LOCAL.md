# Athlyon — portal web responsivo
Estado: implementado localmente; homologação de identidade e apps nativos pendente.

## Rotas
- `/app`: seletor de três experiências em desenvolvimento; não é login.
- `/app/aluno`: experiência aluno/responsável (conta fictícia explicitamente indicada).
- `/app/professor`: experiência professor/personal (perfil fictício).
- `/app/gestor`: área de trabalho do gestor; usa indicadores sintéticos persistidos no banco PGlite via BFF local, quando disponível.
- Outros perfis não estão disponíveis no portal. Em modo produção, as rotas válidas mostram **Autenticação necessária** e nenhum menu/registro demo. O ERP `/` também está bloqueado em modo produção; a demonstração só é exibida no desenvolvimento.
- A interface reutiliza o shell React, tema persistido e módulos já testados. No portal a seleção de função não é um login nem uma autorização; a troca de perfil exige voltar ao seletor. Professor/aluno ainda não têm vínculo real com principal, unidade ou matrícula, e os registros locais podem ser sintéticos. As BFFs devem continuar limitadas ao ambiente dev autorizado.

## Manifest e marca
`app/manifest.ts` gera `/manifest.webmanifest` via Next, start URL `/app`, scope `/app`, display standalone, pt-BR. Ícones PNG 192/512 e 512 maskable em `public/icons/`, derivados de símbolo vetorial próprio Athlyon. O manifest está associado às rotas do portal; instalação depende do navegador e do contexto seguro. Não garante instalação em Android/iOS, não implementa push, offline ou publicação em loja. Nenhum service worker; nenhuma lógica de cache de API ou PII. Tema é preferência local, não identidade.

## Verificação
```sh
cd frontend
npm run typecheck
# Com backend local (127.0.0.1:8790) e Next dev (127.0.0.1:3100):
ATHLYON_FRONTEND_URL=http://127.0.0.1:3100 node mobile-portal-browser-test.cjs
# Com Playwright + Chromium disponíveis; para ambiente headless especial,
# ATHLYON_CHROMIUM_PACKAGE=/path/to/@sparticuz/chromium/build/index.js
# Após npm run build e npm run start -- --port 3100 --hostname 127.0.0.1:
ATHLYON_PORTAL_PRODUCTION=1 ATHLYON_FRONTEND_URL=http://127.0.0.1:3100 node mobile-portal-browser-test.cjs
```
O teste verifica status das 4 rotas, manifest, arquivos/dimensões PNG, 404 para perfil inexistente, ausência de service worker registrado, rótulos/guarda de produção, navegação e 4 larguras (320, 390, 768, 1440).

## Antes de piloto público
Autenticação real (sessão validada no servidor, revogação/MFA conforme perfil); vínculo principal→aluno/responsável/professor/gestor e unidade, autorização em cada rota e BFF; remover fallback demo do build distribuído; definir política de cache e privacidade; testes físicos de browser móvel/instalação, acessibilidade e notificações. Aplicativos nativos e lojas requerem projeto e validação separados. Nenhuma integração de pagamentos/catracas/parceiros/contatos foi acionada por esta etapa.

### Evidência de desenvolvimento
Verificado em Chromium 158.0.8127.0 com Next dev e API local: 4 rotas × 4 larguras, manifest e dimensões dos três PNG, 404 perfil inválido, navegação seletor → área aluno → seletor, zero erros JS/overflow global e nenhuma inscrição de service worker. Log `evidence/mobile-portal-browser-test.log`; capturas `evidence/screens-react/mobile-portal-{inicio,aluno,professor,gestor}.png`. Typecheck passou. Build local e teste Chromium da guarda em modo produção aprovados, incluindo bloqueio da raiz ERP; não declarar homologação/installabilidade nativa.
