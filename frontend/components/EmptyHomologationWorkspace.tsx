"use client";
// User-facing zero state. No fixture imports, HTTP requests, fake identity,
// local domain storage, populated records or fabricated metrics.
import {useEffect,useState} from "react";
import {LayoutDashboard,Building2,Users,UserRoundPlus,FileText,CalendarDays,Dumbbell,Wallet,CreditCard,ChartNoAxesCombined,Package,DoorOpen,Plug,ShieldCheck,Settings,ClipboardList,Menu,PanelLeftClose,Search,ChevronDown,ArrowRight,Lock,CheckCircle2,Clock,Info,ArrowUpRight} from "lucide-react";
import {Logo} from "./ui";
import styles from "./EmptyHomologationWorkspace.module.css";
const modules=[
 {id:"home",label:"Visão geral",group:"Espaço de trabalho",Icon:LayoutDashboard,description:"",action:""},
 {id:"empresa",label:"Empresa e unidades",group:"Espaço de trabalho",Icon:Building2,description:"Cadastre a organização e as unidades para operar com dados próprios.",action:"Solicitar cadastro empresarial"},
 {id:"alunos",label:"Alunos",group:"Espaço de trabalho",Icon:Users,description:"O cadastro de alunos será disponibilizado após a vinculação de uma academia.",action:"Cadastrar aluno"},
 {id:"matriculas",label:"Matrículas",group:"Espaço de trabalho",Icon:UserRoundPlus,description:"Contratos, planos e matrículas necessitam de uma academia e alunos cadastrados.",action:"Nova matrícula"},
 {id:"planos",label:"Planos e contratos",group:"Espaço de trabalho",Icon:FileText,description:"Defina os planos comerciais e contratos da sua própria unidade quando o cadastro estiver ativo.",action:"Criar plano"},
 {id:"agenda",label:"Agenda",group:"Espaço de trabalho",Icon:CalendarDays,description:"As agendas dependerão da unidade, professores e horários reais.",action:"Criar aula"},
 {id:"treinos",label:"Treinos",group:"Espaço de trabalho",Icon:Dumbbell,description:"Fichas e avaliações só estarão disponíveis para alunos e profissionais autorizados.",action:"Criar treino"},
 {id:"financeiro",label:"Financeiro",group:"Operação",Icon:Wallet,description:"Nenhum lançamento ou saldo é exibido sem uma empresa vinculada e dados financeiros confirmados.",action:"Novo lançamento"},
 {id:"pagamentos",label:"Meios de pagamento",group:"Operação",Icon:CreditCard,description:"Cobranças e recebimentos exigem configuração financeira autorizada e homologada.",action:"Configurar pagamentos"},
 {id:"conciliacao",label:"Conciliação",group:"Operação",Icon:ClipboardList,description:"A conciliação dependerá de lançamentos e confirmações reais de pagamento.",action:"Conciliar"},
 {id:"crm",label:"CRM e comercial",group:"Operação",Icon:ChartNoAxesCombined,description:"Contatos e oportunidades serão registrados na organização autorizada.",action:"Novo contato"},
 {id:"estoque",label:"Estoque e PDV",group:"Operação",Icon:Package,description:"Produtos, estoque e vendas exigem unidades vinculadas e permissões operacionais.",action:"Cadastrar produto"},
 {id:"acesso",label:"Controle de acesso",group:"Operação",Icon:DoorOpen,description:"Nenhum direito de acesso ou equipamento pode ser acionado sem configuração autorizada.",action:"Configurar acesso"},
 {id:"iot",label:"Catracas e dispositivos",group:"Operação",Icon:Plug,description:"A conexão física exige homologação com o fabricante e autorização da academia.",action:"Cadastrar dispositivo"},
 {id:"equipe",label:"Equipe e permissões",group:"Gestão",Icon:Users,description:"Os convites e permissões reais dependem de uma empresa e administrador autenticados.",action:"Convidar funcionário"},
 {id:"indicadores",label:"Indicadores",group:"Gestão",Icon:ChartNoAxesCombined,description:"Os indicadores serão calculados apenas sobre registros confirmados.",action:"Consultar indicadores"},
 {id:"integracoes",label:"Integrações",group:"Gestão",Icon:Plug,description:"As integrações só serão disponibilizadas após configuração e homologação autorizadas.",action:"Conectar integração"},
 {id:"beneficios",label:"Benefícios corporativos",group:"Gestão",Icon:ShieldCheck,description:"Wellhub, TotalPass e outros parceiros exigem credenciais e homologação oficiais.",action:"Configurar benefício"},
 {id:"privacidade",label:"Privacidade e LGPD",group:"Gestão",Icon:ShieldCheck,description:"Solicitações de titulares e políticas de tratamento exigem identificação e escopo autorizados.",action:"Registrar solicitação"},
 {id:"portabilidade",label:"Importação e exportação",group:"Gestão",Icon:ClipboardList,description:"Os dados só poderão ser importados ou exportados para uma organização autorizada.",action:"Importar registros"},
 {id:"config",label:"Configurações",group:"Gestão",Icon:Settings,description:"Preferências empresariais ficarão disponíveis após a vinculação de uma academia.",action:"Editar organização"},
] as const;
type ModuleId=typeof modules[number]["id"];
const groups=["Espaço de trabalho","Operação","Gestão"] as const;
const simplify=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("pt-BR");
type Theme="light"|"dark"|"system";
export default function EmptyHomologationWorkspace(){
 const [page,setPage]=useState<ModuleId>("home"),[menu,setMenu]=useState(false),[query,setQuery]=useState(""),[collapsed,setCollapsed]=useState<string[]>([]),[theme,setTheme]=useState<Theme>("dark");
 useEffect(()=>{const t=document.documentElement.dataset.theme;if(t==="light"||t==="dark"||t==="system")setTheme(t)},[]);
 function changeTheme(t:Theme){setTheme(t);document.documentElement.dataset.theme=t;try{localStorage.setItem("athlyon-theme",t)}catch{}}
 function navigate(id:ModuleId){setPage(id);setMenu(false);setQuery("");window.scrollTo({top:0})}
 const current=modules.find(m=>m.id===page)??modules[0],filtered=modules.filter(m=>simplify(m.label).includes(simplify(query.trim())));
 const CurrentIcon=current.Icon;
 return <div className={"app erp-shell "+styles.shell} data-workspace-mode="empty"><a className="skip" href="#zero-content">Ir para conteúdo</a>
 <aside className={"sidebar "+(menu?"open":"")}><div className="brand-row"><Logo/><button type="button" className="icon-btn close-menu" aria-label="Fechar menu" onClick={()=>setMenu(false)}><PanelLeftClose size={20}/></button></div>
 <div className={"workspace "+styles.workspace}><span className="workspace-icon"><Building2 size={18}/></span><div><strong>Sem academia vinculada</strong><small>Ambiente de configuração</small></div></div>
 <div className="module-search"><Search size={15}/><input aria-label="Buscar módulos" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar módulos" autoComplete="off"/>{query&&<button aria-label="Limpar busca de módulos" onClick={()=>setQuery("")}>×</button>}</div>
 <nav aria-label="Navegação principal">{groups.map(group=>{const entries=filtered.filter(m=>m.group===group),expanded=!!query||!collapsed.includes(group);return entries.length?<div className="nav-group" key={group}><button type="button" className="nav-group-toggle" aria-expanded={expanded} onClick={()=>setCollapsed(old=>old.includes(group)?old.filter(x=>x!==group):[...old,group])}><span>{group}</span><ChevronDown size={13}/></button>{expanded&&entries.map(({id,label,Icon})=><button key={id} type="button" data-module={id} aria-current={page===id?"page":undefined} onClick={()=>navigate(id)}><span className="module-icon"><Icon size={15}/></span><span>{label}</span></button>)}</div>:null})}{!filtered.length&&<p className="nav-empty">Nenhum módulo encontrado</p>}</nav>
 <div className="sidebar-bottom"><span className={styles.private}><ShieldCheck size={16}/>Homologação privada</span><small className={styles.footerNote}>Acesso operacional em atualização.</small></div></aside>
 {menu&&<button className="overlay" onClick={()=>setMenu(false)} aria-label="Fechar navegação"/>}
 <div className="shell-main"><header className="topbar"><div className="top-title"><button className="icon-btn hamburger" aria-label="Abrir menu" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Menu size={22}/></button><span className="mobile-logo"><Logo/></span><span className="desktop-workspace">Athlyon <span aria-hidden="true" className="top-separator">/</span> <span className="top-current">{current.label}</span></span></div><div className={styles.headerControls}><span className={styles.status}><Clock size={14}/> Em atualização</span><label>Tema<select aria-label="Tema" value={theme} onChange={e=>changeTheme(e.target.value as Theme)}><option value="light">Claro</option><option value="dark">Escuro</option><option value="system">Sistema</option></select></label></div></header>
 <main id="zero-content" className={styles.main}>
 <div className={styles.heading}><span>Athlyon / {current.label}</span><h1>{current.label}</h1></div>
 {page==="home"?<>
 <section className={styles.welcome}><div className={styles.welcomeContent}><span className={styles.eyebrow}><CheckCircle2 size={16}/> Espaço inicial</span><h2>Bem-vindo ao Athlyon.</h2><p>Seu ambiente começa vazio. As operações serão disponibilizadas após a vinculação de uma empresa e a configuração de acesso seguro.</p><button className={styles.primary} onClick={()=>navigate("empresa")}>Configuração empresarial <ArrowRight size={17}/></button></div><div className={styles.heroIcon} aria-hidden="true"><Building2 size={75} strokeWidth={1.15}/></div></section>
 <section className={styles.section}><h2>Primeiros passos</h2><p className={styles.muted}>Acompanhe o que será necessário para iniciar a operação.</p><ol className={styles.steps}>
 <li><span className={styles.stepNumber}>1</span><div><strong>Empresa</strong><p>Cadastro e validação empresarial.</p></div><span className={styles.pending}>Em atualização</span></li>
 <li><span className={styles.stepNumber}>2</span><div><strong>Unidades e equipe</strong><p>Organização e permissões autorizadas.</p></div><span className={styles.waiting}>Aguardando empresa</span></li>
 <li><span className={styles.stepNumber}>3</span><div><strong>Planos e operação</strong><p>Configuração dos serviços e registros da academia.</p></div><span className={styles.waiting}>Aguardando empresa</span></li></ol></section>
 <section className={styles.section}><h2>Seu espaço de trabalho</h2><div className={styles.cards}>{modules.filter(m=>["alunos","matriculas","financeiro","agenda","estoque","equipe"].includes(m.id)).map(({id,label,Icon})=><button key={id} onClick={()=>navigate(id)} className={styles.card}><span className={styles.cardIcon}><Icon size={21}/></span><span><strong>{label}</strong><small>Sem dados disponíveis</small></span><ArrowUpRight size={17}/></button>)}</div></section>
 </>:page==="empresa"?<>
 <section className={styles.section+" "+styles.company}><span className={styles.bigIcon}><Building2 size={31}/></span><h2>Nenhuma academia cadastrada neste espaço</h2><p>O canal real de solicitação empresarial ainda não está disponível nesta homologação. Nenhum cadastro, contrato, assinatura ou cobrança será criado aqui.</p><button className={styles.primary} disabled><Lock size={16}/> Solicitar cadastro empresarial</button><span className={styles.pending}>Em atualização</span><a className={styles.secondary} href="/?fluxo=contratacao">Consultar solicitação e minuta <ArrowRight size={16}/></a></section>
 <section className={styles.section}><h2>Contratação e acesso</h2><div className={styles.steps}><div className={styles.contractRow}><FileText size={21}/><div><strong>Contrato de serviço</strong><p>Será disponibilizado para revisão e aceite quando as condições comerciais estiverem aprovadas.</p></div><span className={styles.pending}>Em atualização</span></div><div className={styles.contractRow}><CreditCard size={21}/><div><strong>Assinatura e cobrança</strong><p>Não há assinatura, preço ou cobrança ativa neste espaço.</p></div><span className={styles.waiting}>Indisponível</span></div></div></section>
 </>:<section className={styles.section+" "+styles.empty}><span className={styles.bigIcon}><CurrentIcon size={31}/></span><h2>Sem dados disponíveis</h2><p>{current.description}</p><span className={styles.pending}>Em atualização</span><div className={styles.actions}><button className={styles.primary} disabled><Lock size={16}/>{current.action}</button><button className={styles.secondary} onClick={()=>navigate("empresa")}>Ver configuração empresarial <ArrowRight size={16}/></button></div></section>}
 <div className={styles.notice}><Info size={17}/><span>Este espaço ainda não recebe dados pessoais, pagamentos ou documentos. Nenhuma operação é registrada nesta interface.</span></div>
 <footer>Athlyon · Homologação privada</footer></main></div></div>
}
