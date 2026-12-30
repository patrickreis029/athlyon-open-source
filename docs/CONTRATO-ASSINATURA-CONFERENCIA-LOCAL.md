# Recepção e conferência de PDF assinado — guard local fictício

`backend/identity/contract-signature-intake.mjs` é uma função privada, sem rota, armazenamento, autenticação real, upload, aceite, ativação, cobrança ou integração com GOV.BR/ITI. É desabilitada em produção. Seu chamador futuro seria um backend administrativo autenticado, que obtém estado e artefatos de fontes confiáveis, nunca um payload autoafirmado do navegador. Os valores DEMO comprovam somente o encadeamento da fixture.

## Contrato de entrada e limites

`reviewContractSignature({issuance,signedBytes,claimedSignedSha256,candidate,admin,review,reportBytes,priorReviews})` recebe a emissão integral de `issueContractDocument`, a cópia binária submetida (o nome signedBytes não garante assinatura), referência e hashes, candidato previamente aprovado/representante verificado, administrador independente autorizado, conferência manual de conteúdo, representação e relatório ITI e histórico confiável de revisões. Só admite CNPJs oficiais usados como exemplos de fixture e identidade DEMO. Original e relatório até 2 MiB cada, submetido até 10 MiB, JSON canônico até 256 KiB, histórico até 1000. Confere cabeçalho/trailer PDF, SHA-256 dos bytes originais/submetidos/relatório (artefatos separados), hash de texto canônico e pin da minuta. `pdf-lib` faz apenas parse e contagem de páginas, não valida certificados, certificados de cadeia, ByteRange, assinaturas, autoria ou integridade criptográfica.

A única forma de atualização incremental aqui classificada como suportada é prefixo binário exato do original + xref clássico final com trailer simples e `/Prev` para o xref original. Não há garantia de que objetos existentes não foram substituídos por uma atualização incremental: prefixo, framing e contagem de páginas iguais **não** demonstram equivalência semântica ou visual. Formatos legítimos fora desse subgrupo (incluindo reconstruções/xref stream) são encaminhados à revisão manual, nunca aceitos automaticamente. Exige atestação manual de correspondência integral ligada aos hashes do original, do conteúdo canônico e do PDF enviado. Não tenta imitar assinatura real. O teste positivo usa um objeto incremental inerte não assinado e relatório explicitamente fictício, sem `/Sig` ou certificado.

A atestação `ITI_VALIDAR_ATTESTED` indica somente o que o revisor declarou ter conferido, não autenticação da origem do relatório. Exige arquivo do relatório separado e digest/ref correspondentes ao digest do submetido, mesmo signatário/candidato/representante, poderes individuais conferidos, resultado aprovado e administrador distinto do titular. Evidências negadas rejeitam, pendentes exigem revisão manual; representação conjunta não implementada. A duplicidade de referência, relatório, mesmo artefato por emissão ou segunda aprovação na mesma emissão é reconhecida consultando o histórico fornecido. Sem persistência, este guard não assegura unicidade ou serialização entre processos; uma futura transação deve fazê-lo no banco.

## Saídas

- `attestation_recorded_fixture`: associa atestações sintéticas completas a artefatos, **não verifica assinatura**.
- `manual_review`: prefixo/framing/parse/páginas não confirmados, representação conjunta ou evidência incompleta.
- `rejected`: decisão/evidência negada.
- `duplicate`: histórico já registra o ato/relatório/artefato ou aprovação anterior.
- Entrada inválida/digest divergente/identidade não correlacionada/permissão ausente gera erro, sem mutação.

Todas as saídas têm `signatureCryptographicallyVerified:false`, `officialReportAuthenticated:false`, `signatureVerified:false`, `acceptanceRecorded:false`, `activationAuthorized:false`, `synthetic:true`. Nenhuma pode alimentar diretamente o evento `gov_signature_verified` ou iniciar trial/contratação.

## Produção futura (gates)

Retenção privada e imutável dos originais, submissão e relatório com SHA-256, ACL por cliente/administrador, verificação de tipo e análise de conteúdo/antimalware em ambiente isolado antes de qualquer parser; limites, quarentena, trilha de auditoria. Validar o PDF assinado por procedimento independente e autorizado utilizando o serviço oficial VALIDAR do ITI, conferindo autoria, integridade, resultado, identidade e poderes de representação, vinculação ao arquivo enviado e correspondência integral com a emissão revisada (sem confiar em prefixo/hash simples, contagem de páginas, extensão ou aparência). Não coletar senhas, tokens, credenciais, não entrar no GOV.BR pelo titular, não assinar por ele. Exigir todos os representantes quando necessário; validar relatório e sua origem, escopo e arquivo correspondente, preservar evidências e rejeitar inconsistências. Transação com unicidade por emissão/aprovação, referência de análise, reporte e digest; distinguir tentativa e revisão final, revogação, recurso/reanálise autorizada e histórico. Fechar identidade e papéis do backend antes da eventual publicação. A conferência de assinatura não equivale a aceite do período experimental nem à adesão paga/autorização de recorrência.

## Evidência

`node --test backend/identity/contract-signature-intake.test.mjs backend/identity/contract-document.test.mjs`: 9 PASS, incluindo atualização inerte original-prefix, hashes, PDF errado/tamper/tamanho/tipo, relatório incorreto/reutilizado, candidato/admin/evidência não correlacionados, negativa, pendência, representação conjunta, duplicidade e produção desabilitada. Nenhum dado real, credencial, upload oficial, verificação criptográfica, assinatura ou ativação.
