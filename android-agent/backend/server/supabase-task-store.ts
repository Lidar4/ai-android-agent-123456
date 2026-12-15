import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CodingTask, TaskPatch, TaskStorePort, TaskStatus } from "./task-store.js";
interface TaskRow { id:string; prompt:string; status:TaskStatus; created_at:string; updated_at:string; attempts:number; plan:CodingTask["plan"]|null; checkpoint:CodingTask["checkpoint"]|null; summary:string|null; last_error:string|null; retry_at:string|null; }
function fromRow(r:TaskRow):CodingTask{return {id:r.id,prompt:r.prompt,status:r.status,createdAt:r.created_at,updatedAt:r.updated_at,attempts:r.attempts,...(r.plan?{plan:r.plan}:{}),...(r.checkpoint?{checkpoint:r.checkpoint}:{}),...(r.summary?{summary:r.summary}:{}),...(r.last_error?{lastError:r.last_error}:{}),...(r.retry_at?{retryAt:r.retry_at}:{})};}
function toRow(t:CodingTask):TaskRow{return {id:t.id,prompt:t.prompt,status:t.status,created_at:t.createdAt,updated_at:t.updatedAt,attempts:t.attempts,plan:t.plan??null,checkpoint:t.checkpoint??null,summary:t.summary??null,last_error:t.lastError??null,retry_at:t.retryAt??null};}
function check(error:{message:string}|null):void{if(error)throw new Error("Supabase task store: "+error.message);}
export class SupabaseTaskStore implements TaskStorePort {
 private constructor(private readonly client:SupabaseClient,private readonly table:string){}
 static fromEnvironment():SupabaseTaskStore{
  const url=process.env.SUPABASE_URL; const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!key)throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) are required");
  return new SupabaseTaskStore(createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}),process.env.SUPABASE_TASKS_TABLE||"coding_tasks");
 }
 async list():Promise<CodingTask[]>{const {data,error}=await this.client.from(this.table).select("*").order("updated_at",{ascending:false});check(error);return (data as TaskRow[]).map(fromRow);}
 async get(id:string):Promise<CodingTask|undefined>{const {data,error}=await this.client.from(this.table).select("*").eq("id",id).maybeSingle();check(error);return data?fromRow(data as TaskRow):undefined;}
 async create(task:CodingTask):Promise<CodingTask>{const {data,error}=await this.client.from(this.table).insert(toRow(task)).select("*").single();check(error);return fromRow(data as TaskRow);}
 async update(id:string,patch:TaskPatch):Promise<CodingTask|undefined>{
  const values:Record<string,unknown>={updated_at:new Date().toISOString()};
  const fields:Array<[keyof TaskPatch,string]>=[["status","status"],["plan","plan"],["checkpoint","checkpoint"],["summary","summary"],["lastError","last_error"],["attempts","attempts"],["retryAt","retry_at"]];
  for(const [source,target] of fields)if(Object.prototype.hasOwnProperty.call(patch,source))values[target]=patch[source]??null;
  const {data,error}=await this.client.from(this.table).update(values).eq("id",id).select("*").maybeSingle();check(error);return data?fromRow(data as TaskRow):undefined;
 }
}
