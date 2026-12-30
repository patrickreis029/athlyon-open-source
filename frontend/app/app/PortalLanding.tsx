import Link from "next/link";
import { UserRound, Dumbbell, LayoutDashboard, ArrowRight, ShieldCheck } from "lucide-react";
import { Logo } from "../../components/ui";
import styles from "./portal.module.css";
export const profiles = {
  aluno: {label:"Aluno e responsável", details:"Treinos, aulas, pagamentos e direito de acesso.", Icon:UserRound},
  professor: {label:"Professor e personal", details:"Fichas de treino, sessões e avaliações.", Icon:Dumbbell},
  gestor: {label:"Gestor", details:"Indicadores, operação e módulos da unidade.", Icon:LayoutDashboard}
} as const;
export type PortalRole=keyof typeof profiles;
export function PortalLanding({enabled,profile}:{enabled:boolean;profile?:PortalRole}) {
  return <div className={"app "+styles.root}><main className={styles.main}>
    <div className={styles.brand}><Logo/><span>Portal web</span></div>
    <div className={styles.heading}><span className={styles.eyebrow}>Athlyon · Seu espaço</span><h1>{profile?profiles[profile].label:"Sua área Athlyon"}</h1>
      <p>{enabled?"Escolha o ambiente para explorar a experiência web.":"Acesso ao portal ainda indisponível."}</p></div>
    <div className={styles.notice}><ShieldCheck size={22}/><div><strong>{enabled?"Demonstração local":"Autenticação necessária"}</strong><p>{enabled?"Perfis e dados fictícios. Escolher uma área não autentica ninguém.":"O portal será ativado somente após a implementação e validação de identidade e permissões reais."}</p></div></div>
    <div className={styles.profiles}>{enabled&&Object.entries(profiles).map(([id,{label,details,Icon}])=><Link className={styles.card} href={"/app/"+id} key={id} prefetch={false}><span className={styles.icon}><Icon size={24}/></span><div><h2>{label}</h2><p>{details}</p></div><ArrowRight size={19} className={styles.arrow}/></Link>)}</div>
    {profile&&<Link href="/app" className="btn secondary">Voltar</Link>}
    <footer>Portal web responsivo · não é aplicativo nativo</footer>
  </main></div>;
}
