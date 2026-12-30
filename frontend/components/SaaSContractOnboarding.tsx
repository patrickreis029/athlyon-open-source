import {commercialContract} from "../lib/commercial-contract";
import styles from "./SaaSContractOnboarding.module.css";

export default function SaaSContractOnboarding(){
 const c=commercialContract;
 return <div className={styles.page}>
 <header className={styles.header}><a href="/landing" className={styles.brand} aria-label="Athlyon, início"><svg className={styles.brandMark} viewBox="0 0 40 40" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20 2 2 36h8l3.9-8H26l4 8h8L20 2Zm0 12 3.5 7h-7L20 14Z"/></svg><span>ATHLYON</span></a><span>Cadastro empresarial</span></header>
 <main className={styles.main}>
 <a href="/landing" className={styles.back}>← Voltar ao site</a>
 <section className={styles.application} aria-label="Solicitação de cadastro empresarial">
 <h1>Solicitação de cadastro empresarial</h1>
 <p>Preencha a identificação da empresa e do representante. A Athlyon conferirá os dados e decidirá sobre a aprovação. Os campos e o contrato são um exemplo de configuração para implantação própria. O acesso experimental de 7 dias existe apenas como cenário local; não há oferta comercial nem contratação habilitada.</p>
 <form aria-label="Formulário da empresa">
 <fieldset disabled className={styles.fields}>
 <legend>Dados da empresa</legend>
 <label>CNPJ <input autoComplete="off" type="text" inputMode="text" placeholder="00.000.000/0000-00" required/></label>
 <label>Razão social <input autoComplete="organization" required/></label>
 <label>Nome fantasia <input autoComplete="organization"/></label>
 <label>E-mail comercial <input type="email" autoComplete="email" required/></label>
 <label>Telefone comercial <input type="tel" autoComplete="tel" required/></label>
 <label>Site da empresa (opcional) <input type="url" autoComplete="url"/></label>
 <label>CEP <input inputMode="numeric" autoComplete="postal-code" required/></label>
 <label>Logradouro <input autoComplete="address-line1" required/></label>
 <label>Número e complemento <input autoComplete="address-line2" required/></label>
 <label>Bairro <input autoComplete="address-level3" required/></label>
 <label>Cidade <input autoComplete="address-level2" required/></label>
 <label>UF <select autoComplete="address-level1" required><option value="">Selecione</option>{["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"].map(uf=><option key={uf}>{uf}</option>)}</select></label>
 </fieldset>
 <fieldset disabled className={styles.fields}>
 <legend>Representante e operação</legend>
 <label>Nome do representante <input autoComplete="name" required/></label>
 <label>Vínculo ou cargo <input autoComplete="organization-title" required/></label>
 <label>E-mail do representante <input type="email" autoComplete="email" required/></label>
 <label>Total de unidades <input type="number" min="1" inputMode="numeric" required/></label>
 <label>Quantidade estimada de alunos ativos <input type="number" min="0" required/></label>
 </fieldset>
 <p className={styles.privacy}>Os dados serão utilizados para analisar a empresa e a representação, retornar a decisão e preparar a conta. O envio não inicia o prazo gratuito e não autoriza cobrança. <a href="#contrato">Leia as condições contratuais.</a></p><label className={styles.check}><input disabled type="checkbox"/> Confirmo que estou autorizado a representar a empresa e que li as informações sobre a análise cadastral.</label><p className={styles.gate}><strong>Em atualização:</strong> o envio de cadastros está desativado até que a análise, a persistência segura e a identificação dos representantes estejam integradas.</p>
 <button type="submit" disabled className={styles.button}>Enviar cadastro para aprovação</button>
 </form></section>
 <h2 className={styles.divider}>Condições contratuais</h2>
 <article id="contrato" className={styles.paper} aria-label="Minuta de contrato Athlyon">
 <div className={styles.docHeader}><p>ATHLYON · INSTRUMENTO DE CONTRATAÇÃO</p><h1>{c.title}</h1><p>{c.subtitle}</p><small>{c.version} · Antes da abertura comercial</small></div>
 <section className={styles.parties}><p><strong>CONTRATADA:</strong> {c.provider.legalName}, inscrição empresarial {c.provider.cnpj}. Modelo de operador não configurado.</p><p><strong>CONTRATANTE:</strong> pessoa jurídica e representante legal identificados no momento do cadastro e da validação de identidade.</p></section>
 {c.sections.map(section=><section className={styles.clause} key={section.id}><h2>{section.title}</h2>{section.paragraphs.map((p,i)=><p key={i}>{p}</p>)}</section>)}
 <div className={styles.signature}><h2>Formalização eletrônica</h2><p>{c.acceptance}</p>
 <p><strong>Exemplo de formalização GOV.BR.</strong> Se escolhido e validado juridicamente, após a aprovação da empresa, o representante com poderes comprovados receberá o PDF identificado e deverá assiná-lo com sua própria conta GOV.BR prata ou ouro. Quando a representação exigir assinatura conjunta, serão necessárias as assinaturas adicionais.</p>
 <p>O contrato assinado deverá ser devolvido em seu arquivo PDF original, para conferência de autoria, integridade e correspondência com a versão emitida. O aceite por clique não substitui a assinatura. A Athlyon não solicitará senhas nem códigos do GOV.BR.</p>
 <p className={styles.official}><a href="https://www.gov.br/pt-br/servicos/assinatura-eletronica" target="_blank" rel="noopener noreferrer">Serviço oficial de assinatura GOV.BR</a> · <a href="https://validar.iti.gov.br/" target="_blank" rel="noopener noreferrer">Validador oficial do ITI</a></p><p className={styles.gate}>Em atualização: análise cadastral, emissão e validação do contrato assinado e ativação do período gratuito ainda não estão disponíveis. Não é possível concluir a contratação neste momento.</p>
 <button type="button" disabled className={styles.button}>Aceitar termos e assinar pelo GOV.BR após aprovação</button></div>
 </article><p className={styles.foot}>Athlyon · modelo de código aberto · operador não configurado</p>
 </main></div>
}
