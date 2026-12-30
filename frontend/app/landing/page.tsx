import type { Metadata } from "next";
import s from "./landing.module.css";

export const metadata: Metadata = {
  title: "Athlyon — O próximo nível da sua academia",
  description: "Conheça o Athlyon: plataforma de gestão fitness em desenvolvimento para academias, estúdios e redes.",
};

const capabilities = [
  { index: "01", title: "O aluno no centro.", copy: "Cadastro, matrícula, planos, contratos e relacionamento em uma mesma jornada, da recepção à renovação.", tags: ["Alunos", "Planos e contratos", "CRM"], type: "violet" },
  { index: "02", title: "Cada centavo conta.", copy: "Acompanhe o financeiro da operação por unidade, com contas, mensalidades, caixa e indicadores gerenciais.", tags: ["Financeiro", "Conciliação", "Indicadores"], type: "cream" },
  { index: "03", title: "Treino sem atrito.", copy: "Organize aulas, horários, fichas de treino, avaliações e acompanhamento profissional, no ritmo da academia.", tags: ["Agenda", "Treinos", "Avaliações"], type: "blue" },
  { index: "04", title: "Uma rede, várias operações.", copy: "Planeje a expansão com empresas, unidades, equipes, permissões e gestão de estoque em um ambiente integrado.", tags: ["Multiunidades", "Equipe", "Estoque e PDV"], type: "ink" },
] as const;
function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{diagonal ? <><path d="M5 19 19 5M5 5h14v14"/></> : <path d="M4 12h15m-6-6 6 6-6 6"/>}</svg>;
}
function Brand() {
  return <a href="/landing" className={s.brand} aria-label="Athlyon — início"><svg viewBox="0 0 40 40" width="35" height="35" aria-hidden="true" fill="none"><path d="M20 3 2 37h8L20 18l10 19h8L20 3Z" fill="currentColor"/><path d="m12 27 16 0 4 7H8l4-7Z" fill="currentColor"/></svg><span>athlyon<span className={s.brandDot}>.</span></span></a>;
}
function DashboardMock() {
  return <div className={s.preview} aria-label="Ilustração estática da interface Athlyon">
    <div className={s.mockTop}><span>ATHLYON WORKSPACE</span><span className={s.mockLabel}>ILUSTRAÇÃO DA INTERFACE</span></div>
    <div className={s.mockShell}>
      <aside className={s.mockAside} aria-hidden="true"><strong>athlyon.</strong>{["Visão geral", "Alunos", "Agenda", "Financeiro", "Comercial", "Equipe"].map((x,i)=><span key={x} className={i===0?s.mockActive:""}><i/>{x}</span>)}</aside>
      <div className={s.mockMain}>
        <div className={s.mockHead}><div><small>GESTÃO DA UNIDADE</small><b>Visão geral</b></div><span className={s.mockButton}>+ Matrícula</span></div>
        <div className={s.mockMetrics}>{["Alunos ativos","Matrículas","Receita","Agenda"].map((x,i)=><div key={x} style={{borderTopColor:["#835af5","#4e7ce5","#1da777","#e88832"][i]}}><small>{x}</small><b>—</b></div>)}</div>
        <div className={s.mockGrid}><div className={s.mockChart}><b>Visão financeira</b><span>Sem lançamentos cadastrados</span><div className={s.chartBars} aria-hidden="true"/></div><div className={s.mockList}><b>Atividade</b><div>Nenhuma atividade registrada</div></div></div>
        <div className={s.mockSchedule}><b>Agenda de aulas</b><div><span>Nenhuma aula cadastrada</span></div></div>
      </div>
    </div>
    <div className={s.previewFoot}><span>Organize. Acompanhe. Evolua.</span><span>01 / 04</span></div>
  </div>;
}
function CapabilityArt({ index }: { index: string }) {
  if (index === "01") return <div className={s.capArt} aria-hidden="true"><div className={s.profileArt}><span/><span/><span/></div><div className={s.profileCard}><i/><div><b>Aluno</b><span>Cadastro</span></div><strong>✓</strong></div></div>;
  if (index === "02") return <div className={s.capArt} aria-hidden="true"><svg viewBox="0 0 300 110" preserveAspectRatio="none"><path d="M0 100H300M0 70H300M0 40H300M0 10H300" stroke="currentColor" strokeOpacity=".14"/><path d="M0 89 45 70 87 83 127 43 170 50 217 23 260 32 300 4" stroke="currentColor" strokeWidth="4" fill="none" strokeLinejoin="round"/></svg><b className={s.chartCaption}>R$ • Controle financeiro</b></div>;
  if (index === "03") return <div className={s.capArt} aria-hidden="true"><div className={s.miniAgenda}>{["SEG","TER","QUA","QUI","SEX"].map((day,i)=><div key={day}><small>{day}</small><span style={{height:[30,48,38,62,44][i]}}/><i/></div>)}</div></div>;
  return <div className={s.capArt} aria-hidden="true"><div className={s.networkArt}><span>REDE</span><div><span>UNIDADE</span><span>UNIDADE</span><span>UNIDADE</span></div></div></div>;
}
export default function Landing() {
  return <div className={s.site} id="inicio">
    <a className={s.skip} href="#conteudo">Ir para conteúdo</a>
    <header className={s.header}><div className={s.headerInner}><Brand/><nav aria-label="Navegação principal" className={s.nav}><a href="#plataforma">Plataforma</a><a href="#precos">Contratação</a><a href="#interesse">Contato comercial</a></nav><a href="/?fluxo=contratacao" className={s.headerCta}>Solicitar cadastro <Arrow diagonal/></a></div></header>
    <main id="conteudo">
      <section className={s.hero}>
        <div className={s.heroInner}>
          <div className={s.heroCopy}><p className={s.eyebrow}><i/> SOFTWARE DE GESTÃO FITNESS <span>EM ATUALIZAÇÃO</span></p><h1>O próximo<br/>nível da sua<br/><em>academia.</em></h1><p>Menos tempo administrando. Mais tempo transformando a experiência de quem treina. Uma plataforma para reunir a operação, o financeiro e o crescimento.</p><div className={s.heroActions}><a className={s.primary} href="/?fluxo=contratacao">Solicitar cadastro <Arrow/></a><a className={s.textLink} href="#precos">Ver contratação <Arrow diagonal/></a></div><small>Condições de contratação configuráveis. Envio de cadastros em atualização.</small></div>
          <div className={s.heroVisual}><svg className={s.track} viewBox="0 0 460 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g transform="rotate(-18 230 270)" fill="none" stroke="#c6ff53" strokeWidth="1.7" opacity=".66">{[25,55,85,115,145,175,205].map((n)=><rect key={n} x={n-250} y={n-200} width={900-n*2} height={940-n*2} rx={260-n}/>)}</g></svg><div className={s.visualTop}><span>ATHLYON / FITNESS SYSTEMS</span><span>01—04</span></div><DashboardMock/><div className={s.visualBottom}>FEITA PARA O RITMO DE QUEM CRESCE<Arrow diagonal/></div></div>
        </div>
      </section>
      <div className={s.ribbon} aria-label="Segmentos atendidos"><span>ACADEMIAS</span><i/><span>ESTÚDIOS</span><i/><span>REDES</span><i/><span>PERSONAL TRAINERS</span><i/><span>BOXES &amp; CENTROS FITNESS</span></div>
      <section className={s.section} id="plataforma"><div className={s.sectionIntro}><div><div className={s.kicker}>01 / A PLATAFORMA</div><h2>Uma gestão que<br/><em>acompanha você.</em></h2></div><p>Do primeiro contato à rotina de treinos, organize o essencial sem transformar a operação em uma pilha de sistemas.</p></div><div className={s.cards}>{capabilities.map(c=><article key={c.index} className={`${s.capCard} ${s[c.type]}`}><div className={s.capTop}><span>{c.index} /</span><Arrow diagonal/></div><CapabilityArt index={c.index}/><div><h3>{c.title}</h3><p>{c.copy}</p><div className={s.tags}>{c.tags.map(tag=><span key={tag}>{tag}</span>)}</div></div></article>)}</div><p className={s.scopeNote}>Módulos em atualização; abertura comercial após validação de funcionamento.</p></section>
      <section className={s.darkSection}><div className={s.darkInner}><div><div className={s.kicker}>02 / CONEXÕES</div><h2>Preparada para<br/><em>conectar.</em></h2><p>Uma fundação para integrar funções de pagamento, controle de acesso, benefícios corporativos e serviços de terceiros, sem confundir planejamento com integração ativa.</p><a href="/desenvolvedores" className={s.outline}>Explorar documentação da API <Arrow diagonal/></a></div><div className={s.connectionGrid}>{[["01","Pagamentos","Cobranças e conciliação"],["02","Acesso","Catracas e identificação"],["03","Benefícios","Check-ins de parceiros"],["04","API própria","Eventos e integrações"]].map(([n,t,d])=><div key={n}><span>{n}</span><h3>{t}</h3><p>{d}</p><small>{n==="04"?"Em atualização":"Em atualização"}</small></div>)}</div></div></section>
      <section className={s.section} id="precos"><div className={s.sectionIntro}><div><div className={s.kicker}>03 / CONTRATAÇÃO</div><h2>Seu próximo nível.<br/><em>Condições a definir.</em></h2></div><p>Esta distribuição aberta não define preço, taxas, condições comerciais ou ofertas. Cada operador deverá configurar sua própria política antes de disponibilizar a contratação.</p></div><div className={s.priceGrid}><article className={s.priceCard}><span className={s.planLabel}>POLÍTICA COMERCIAL CONFIGURÁVEL</span><h3>Consulte as condições da sua instalação</h3><p className={s.pricePeriod}>Nenhuma cobrança configurada nesta versão</p><div className={s.priceFeatures}><span>✓ Gestão de licenças por unidade</span><span>✓ Regras e valores configuráveis</span><span>✓ Revisão e aceite antes da ativação</span></div><a href="/?fluxo=contratacao" className={s.primary}>Consultar contratação <Arrow/></a><small>Não há oferta comercial ativa, preço público ou promessa de gratuidade.</small></article></div></section>
      <section className={s.ctaSection} id="interesse"><div className={s.ctaInner}><div><div className={s.kicker}>04 / PRÓXIMO PASSO</div><h2>Vamos elevar<br/>o seu jogo<span>?</span></h2></div><div><p>Consulte o fluxo de solicitação empresarial. Cada operador define as condições de contratação e aprovação. Envio de cadastros em atualização.</p><a href="/?fluxo=contratacao" className={s.primary}>Solicitar cadastro <Arrow/></a><a href="/institucional" className={s.textLink}>Mais sobre a plataforma <Arrow diagonal/></a><small>Nenhum pagamento é solicitado antes da ativação da contratação.</small></div></div></section>
    </main>
    <footer className={s.footer}><div className={s.footerInner}><Brand/><span>Gestão fitness · Abertura comercial em atualização</span><div><a href="/institucional">Institucional</a><a href="/desenvolvedores">Desenvolvedores</a><a href="#inicio">Voltar ao topo ↑</a></div></div></footer>
  </div>;
}
