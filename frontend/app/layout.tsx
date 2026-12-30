import type {Metadata} from "next";
import "./globals.css";
import "./workspace-design.css";
import "./workspace-color.css";
export const metadata:Metadata={title:"Athlyon — Gestão fitness",description:"Ambiente de demonstração local"};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="pt-BR" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:"try{var t=localStorage.getItem(\"athlyon-theme\");document.documentElement.dataset.theme=(t===\"dark\"||t===\"light\"||t===\"system\")?t:\"dark\"}catch(e){document.documentElement.dataset.theme=\"dark\"}"}}/></head><body>{children}</body></html>}
