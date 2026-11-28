import {createClient} from '@supabase/supabase-js';
export const configured=Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
export const db=createClient(import.meta.env.VITE_SUPABASE_URL || 'https://example.supabase.co',import.meta.env.VITE_SUPABASE_ANON_KEY || 'not-configured');
export type Client={id:string;name:string;email:string;slug:string;product:string;monthly:number;due_day:number;status:'active'|'suspended';color:string;logo_url:string;site_url:string;version:string;created_at:string};
export type Payment={id:string;client_id:string;amount:number;reference:string;paid_at:string};
export type Event={id:string;client_id:string;action:string;created_at:string};
export const brl=(v:number)=>v.toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export const month=()=>new Date().toISOString().slice(0,7);
export function overdue(c:Client,p:Payment[]){return new Date().getDate()>c.due_day&&!p.some(x=>x.client_id===c.id&&x.reference===month())}
