"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {Btn,Badge} from "./ui";
import styles from "./SaaSCommercialWorkspace.module.css";
type Unit="Centro"|"Jardins";
type Calculation={id:string;competence:string;totalMinor:number|null;quotePendingUnitCount:number;policyVersion:number};
type Event={id:string;eventRef:string;kind:"confirmed"|"refunded";amountMinor:number;createdAt:string};
type Obligation={id:string;calculationId:string;companyId:string;cnpj:string;competence:string;policyVersion:number;clauseHash:string;amountMinor:number;status:string;licenseState:string;validFrom:string;validUntil:string;asOf:string;events:Event[];synthetic:true;charged:false;grantsRealAccess:false};
const money=(x:number)=>(x/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const labels:Record<string,string>={pending_fixture:"Pendente de confirmação",confirmed_fixture:"Confirmação fictícia",refunded_fixture:"Estorno fictício",awaiting_payment_fixture:"Sem licença projetada",scheduled_fixture:"Vigência futura",active_fixture:"Vigente (demonstração)",expired_fixture:"Competência encerrada",revoked_fixture:"Revogada (demonstração)"};
async function req(u:string,opts?:RequestInit){const r=await fetch(u,{cache:"no-store",...opts}),b=await r.json();if(!r.ok||b.synthetic!==true)throw new Error(b.error??"Fonte local indisponível.");return b;}
export default function SaaSLicenseWorkspace({unit,calculations}:{unit:Unit;calculations:Calculation[]}){
 const [items,setItems]=useState<Obligation[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[err,setErr]=useState(""),[notice,setNotice]=useState(""),[selected,setSelected]=useState(""),[confirm,setConfirm]=useState(false);
 const seq=useRef(0),attempt=useRef<{fp:string;key:string}|null>(null);
 const refresh=useCallback(async()=>{const g=++seq.current;setLoading(true);setErr("");try{const b=await req("/api/saas-license-demo?unit="+unit);if(g!==seq.current)return;if(!Array.isArray(b.items)||b.items.some((x:Obligation)=>x.synthetic!==true||x.charged!==false||x.grantsRealAccess!==false))throw new Error("Resposta de licença fictícia inválida.");setItems(b.items);}
 catch(e){if(g===seq.current){setItems([]);setErr(e instanceof Error?e.message:"Consulta local indisponível.");}}finally{if(g===seq.current)setLoading(false)}},[unit]);
 useEffect(()=>{setItems([]);setSelected("");setConfirm(false);setNotice("");attempt.current=null;void refresh();return()=>{seq.current++}},[refresh]);
 const available=calculations.filter(c=>c.totalMinor!==null&&c.totalMinor>0&&c.quotePendingUnitCount===0&&!items.some(o=>o.calculationId===c.id));
 const ob=items.find(x=>x.id===selected);
 const kind=ob?.status==="pending_fixture"?"confirmed":ob?.status==="confirmed_fixture"?"refunded":null;
 async function command(action:string,body:object){if(busy||loading)return;setBusy(true);setErr("");setNotice("");const payload={unit,action,...body},fp=JSON.stringify(payload);if(attempt.current?.fp!==fp)attempt.current={fp,key:crypto.randomUUID()};
 try{const b=await req("/api/saas-license-demo",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...payload,attempt:attempt.current.key})});if(b.charged!==false||b.grantsRealAccess!==false||!b.id)throw new Error("Registro fictício não confirmado.");attempt.current=null;setSelected(b.id);setConfirm(false);setNotice(action==="obligation"?"Obrigação SaaS fictícia registrada.":b.status==="confirmed_fixture"?"Confirmação manual fictícia registrada.":"Estorno manual fictício registrado.");await refresh();}
 catch(e){setErr(e instanceof Error?e.message:"Operação local não confirmada.");}finally{setBusy(false)}}
 return <section className={styles.panel} aria-label="Licença SaaS de demonstração">
 <div className={styles.head}><div><h2>Obrigação e licença SaaS</h2><p className={styles.muted}>Empresa → termo aceito → apuração → obrigação → evento manual → projeção de licença.</p></div><Badge>Fixture</Badge></div>
 <p className={styles.notice}>Não é checkout, recibo do PSP ou liberação de uso real. A confirmação e o estorno são registros fictícios e não afetam cobrança de alunos.</p>
 {notice&&<p role="status" className={styles.ok}>{notice}</p>}{err&&<p role="alert" className={styles.error}>{err}</p>}{loading&&<p>Consultando obrigações…</p>}
 <h3>Apurações completas sem obrigação</h3>{available.length?<div className={styles.history}>{available.map(c=><div key={c.id} className={styles.historyRow}><strong>{c.competence} · {money(c.totalMinor!)}</strong><small>Versão comercial {c.policyVersion}</small><Btn disabled={busy||loading} onClick={()=>void command("obligation",{calculationId:c.id})}>Gerar obrigação fictícia · {c.competence}</Btn></div>)}</div>:<p className={styles.muted}>Nenhuma apuração completa disponível. Apurações sob proposta não geram obrigação.</p>}
 <h3>Obrigações comerciais e situação da licença</h3>{items.length?<div className={styles.history}>{items.map(o=><button key={o.id} type="button" className={styles.historyRow} aria-pressed={o.id===selected} onClick={()=>{setSelected(o.id);setConfirm(false);attempt.current=null}}><strong>{o.competence} · {money(o.amountMinor)}</strong><span>{labels[o.status]} · {labels[o.licenseState]}</span></button>)}</div>:<p className={styles.muted}>Nenhuma obrigação SaaS registrada.</p>}
 {ob&&<div className={styles.clause}>
 <h3>Competência {ob.competence} · {money(ob.amountMinor)}</h3><p>{labels[ob.status]} · {labels[ob.licenseState]}</p>
 <p>Período demonstrativo: {ob.validFrom} até {ob.validUntil} (fim exclusivo, UTC). Confirmação após a competência não estende o período. Nenhum efeito de acesso real.</p><small>Versão comercial {ob.policyVersion} · hash <code>{ob.clauseHash}</code></small>
 {kind&&<><label className={styles.check}><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)} disabled={busy}/>Confirmo somente o registro manual fictício de {kind==="confirmed"?"pagamento":"estorno"} integral de {money(ob.amountMinor)}.</label><Btn disabled={busy||loading||!confirm} onClick={()=>void command("payment",{id:ob.id,eventRef:"DEMO-SAAS-"+kind.toUpperCase()+"-"+ob.id.toUpperCase(),kind,amountMinor:ob.amountMinor})}>{kind==="confirmed"?"Registrar confirmação simulada":"Registrar estorno simulado"}</Btn></>}
 {ob.events.length>0&&<div className={styles.history}><h3>Evidências fictícias</h3>{ob.events.map(e=><div key={e.id} className={styles.historyRow}><strong>{e.kind==="confirmed"?"Confirmação manual":"Estorno manual"} · {money(e.amountMinor)}</strong><small>{e.eventRef} · {new Date(e.createdAt).toLocaleString("pt-BR")}</small></div>)}</div>}
 </div>}
 </section>
}
