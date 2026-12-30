# Auditoria visual local — Athlyon

## Método e cobertura

- Chromium real (Playwright), Next dev, backend e banco locais sintéticos; perfil de administração usando sessão técnica sintética separada, exclusivamente server-side. Sem chamadas a parceiros, produção, hardware, pagamentos ou dados pessoais reais.
- Captura full-page em 1440 × 900 e 390 × 844; temas Claro e Escuro, quatro contextos de cada tela. Navegação real por botões `data-module`; páginas públicas acessadas pela rota. Sem mock de rede no browser. Locale pt-BR na segunda rodada.
- Inspeção visual das 21 páginas do Gestor em desktop/mobile e telas únicas dos demais papéis, com sheets de referência geradas a partir dos PNGs reais. Não equivale a verificar todos os subfluxos/formulários internos, conformidade WCAG completa, testes de segurança ou produção.

| Perfil | Páginas | Capturas |
|---|---|---:|
| Gestor | Visão geral, Alunos, Planos e contratos, Agenda, Treinos, Financeiro, Central de pagamentos, Comercial, Estoque/PDV, Acessos, Dispositivos, Indicadores/dados, Portabilidade, Equipe, Integrações, Contrato comercial SaaS, Benefícios, Privacidade, Inventário de dados, Incidentes, Configurações | 84 |
| Recepção | Visão geral, Alunos, Nova matrícula, Agenda, Acessos | 20 |
| Financeiro | Visão geral, Financeiro, Conciliação | 12 |
| Comercial | Visão geral, Funil comercial | 8 |
| Professor | Visão geral, Treinos, Agenda | 12 |
| Aluno | Início, Meu treino, Minhas aulas, Meu acesso, Meus pagamentos | 20 |
| Admin Athlyon | Plataforma SaaS | 4 |
| Públicas/portais | `/institucional`, `/desenvolvedores`, `/app`, `/app/aluno`, `/app/professor`, `/app/gestor` | 24 |
| **Total** | **46 contextos de navegação** (40 do ERP + 6 rotas) | **184** |

## Evidência da execução

| Resultado | Rodada comparativa (durante mudanças) | Segunda rodada |
|---|---:|---:|
| Capturas navegadas | 184 | 184 |
| Overflow horizontal do documento/body | 0 | 0 |
| Pageerrors JS | 1 | 0 |
| HTTP interno API ≥ 400 | 0 | 0 |
| Falhas navegação | 0 | 0 |
| Módulos esperados ausentes | 0 | 0 |

O pageerror da primeira rodada foi mismatch de hidratação em `/app/gestor`, durante hot reload; não foi reproduzido na segunda rodada. Não atribuir causa definitiva a HMR. Alguns ajustes pontuais adicionais (dashboard, compactação financeira e seletor móvel integrações) ocorreram durante a segunda rodada: recaptura focada deve usar evidência separada. Não afirmar congelamento integral do código durante toda a rodada.

- Script reproduzível: `frontend/visual-audit-local.mjs` (usa Playwright instalado, Node e Chromium local; env opcional `ATHLYON_CHROMIUM_PACKAGE` aponta para pacote Chromium compatível).
- Logs: `evidence/visual-audit-run.log`, `evidence/visual-audit-stable.log`; JSON por tela e PNGs: `evidence/visual-audit-local/`, `evidence/visual-audit-stable/`.
- Comando a partir da raiz: `ATHLYON_VISUAL_AUDIT_OUTPUT=../evidence/visual-audit-stable node frontend/visual-audit-local.mjs` (adicionar variável Chromium conforme ambiente; servidores 8790 e 3100 exclusivos). Capturas `papel--módulo--desktop|mobile--dark|light.png`.
- Sheets stable: `contact-gestor-1.png` a `contact-gestor-4.png` (mobile escuro) e `contact-gestor-a.png` a `contact-gestor-c.png` (desktop claro); `contact-roles.png`, `contact-student.png`, `contact-public.png`.

## Achados qualitativos e limites

- Melhorias observadas: hierarquia e CTAs alinhados no dashboard, Alunos e Planos; busca em uma coluna no celular; Planos identifica Entradas/Vagas; CRM com estágios mais compactos; IoT em abas; financeiro apresenta estados e limites sintéticos; inventário/PDV, benefícios, portabilidade e equipe distinguem claramente operações locais. Paleta escura neutra e clara com cores semânticas, sem verde dominante. Desktop CRM tem scroll interno intencional do kanban, não overflow do documento.
- P1 UX: tabela Atendimento na Recepção, 390px, CTA `Começar matrícula` fica parcialmente fora da área de scroll (arquivo `recepcao--home--mobile--dark.png`). Preferir cards empilhados ou reorganizar ação, sem perder função.
- P1 consistência do perfil local: `aluno--home--mobile--dark.png` identifica Aluno Exemplo A, enquanto `aluno--treinos--mobile--dark.png` observou Aluno Exemplo Camila (dados sintéticos selecionados na sessão local de proprietário). Sem identidade vinculada ao aluno real, não apresentar outro aluno; estado indisponível é mais coerente, como já feito no módulo Agenda. Não houve exposição de PII real.
- P2 UX: multiplicidade de seletores de unidade (contexto global e módulos), avisos longos necessários em operações sensíveis, inventário LGPD com formulário extenso, integração com catálogo acima do detalhe no mobile, indicadores BI muitos mas compactos. Integrações recebeu correção posterior para seletor recolhível; financeiro recebeu 2+1 métricas móveis; verificar telas focadas. Native date input em Chromium apareceu mm/dd apesar do locale, sem extrapolar para regra de armazenamento.
- P2 tema público: institucional e portal Developers têm identidade visual fixa; os PNGs capturados com pref Claro/Escuro foram byte-idênticos. Portal `/app` e ERP respeitam tema. Não afirmar que marketing/docs possuem dois esquemas funcionais; há necessidade de decisão de produto se a exigência inclui páginas públicas.
- Perfis aluno/professor são experiência web local (não apps nativos; sem sessão real). Sessão, acesso e pagamento são sintéticos, sem passagem de catraca, sem gateway; admin separado e carregado com duas organizações fictícias. Nenhuma homologação, política legal, cobertura de acessibilidade ou teste em dispositivos físicos foi comprovado por esta inspeção.

### Medida auxiliar de densidade visual (390 × 844, Escuro)

Altura total comparativa (não substitui avaliação de usabilidade): CRM 1.987→1.502 px; IoT 1.483→844; Indicadores 1.623→1.100; Integrações 2.707→2.072; SaaS comercial 2.735→2.459; central pagamentos 1.069→1.012. Alunos 1.168→1.226 e Planos 1.280→1.393 aumentaram; isso reflete melhor separação dos filtros em mobile, não remoção de informações. Capturas comparativas ocorreram enquanto revisões estavam em andamento e não são benchmark controlado de desempenho.

## Recaptura focada após correções adicionais

`ATHLYON_VISUAL_AUDIT_FOCUS=gestor/home,gestor/financeiro,gestor/integracoes ATHLYON_VISUAL_AUDIT_OUTPUT=../evidence/visual-audit-focused node frontend/visual-audit-local.mjs` (mais variável Chromium se necessária): 12/12 capturas, zero overflow horizontal do documento, pageerrors, HTTP API ≥400, falta de módulo ou navegação. Log `evidence/visual-audit-focused.log`, JSON `evidence/visual-audit-focused/results.json`. Dashboard desktop em colunas independentes e mobile fluxo intercalado; financeiro mobile 2+1 métricas; integração desktop split preservado e mobile seletor recolhido mostra detalhe sem atravessar todo o catálogo. Teste de interação real 390px: botão Trocar → busca Stone → seleciona → detalhe Stone exibido, catálogo recolhido e foco restaurado. Captura pós-clique `gestor--integracoes--mobile--stone.png`; sheets `contact-mobile.png` e `contact-desktop.png`. A captura extra pós-clique não está contada nas 12 telas de cobertura.

## Revalidação dos achados de perfil

Os dois achados P1 acima foram corrigidos e recapturados: `ATHLYON_VISUAL_AUDIT_FOCUS=recepcao/home,aluno/treinos ATHLYON_VISUAL_AUDIT_FINANCE=1 ATHLYON_VISUAL_AUDIT_OUTPUT=../evidence/visual-audit-role-fixes node frontend/visual-audit-local.mjs` (mais Chromium variável se necessário). 8/8 capturas, sem overflow/JS/API/nav/módulo ausente. Recepção: CTA totalmente dentro do viewport 390px, acionamento abriu a nova matrícula; visualmente ações empilhadas e legíveis. Aluno sem vínculo confirmado: aviso explícito “Nenhum vínculo de aluno confirmado.”, não há nome de outro aluno, seletor de aluno ou chamada ao BFF de treino da sessão de proprietário durante a navegação. Screenshot `recepcao--home--mobile--dark.png`, `aluno--treinos--mobile--light.png`. O teste local comprova comportamento de demonstração sem vínculo, não autenticação real de alunos. Adicionalmente `frontend/finance-visual-test.cjs` executado no mesmo ambiente local: 12 capturas, três módulos financeiros × duas larguras × dois temas, sem overflow/JS errors, Chromium 158.0.8127.0. Log consolidado `evidence/visual-audit-role-fixes.log`, resultados `evidence/visual-audit-role-fixes/results.json`, fotos em `evidence/finance-visual/`.

**Total de observações:** 184 contextos na segunda rodada ampla + 12 recapturas das três correções de layout + 8 recapturas de perfil + 12 contextos do smoke financeiro = 216 capturas de cobertura pós-rodada comparativa (algumas telas observadas mais de uma vez), além de 184 capturas de baseline. Imagens adicionais de interação/sheets não incluídas. O JSON/log permite identificar exatamente quais visões foram capturadas e quais foram recapturadas após correções. Arquivos de imagem pesados podem permanecer no bundle local sem inclusão no commit.
