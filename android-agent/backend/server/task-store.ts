import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
export const TASK_STATUSES = ["queued","planning","running","paused","completed","failed","cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export interface CodingPlanStep { id:string; title:string; description:string; expectedFiles:string[]; validation:string[]; }
export interface CodingPlan { summary:string; steps:CodingPlanStep[]; risks:string[]; requiresApproval:boolean; }
export interface CodingTask { id:string; prompt:string; status:TaskStatus; createdAt:string; updatedAt:string; attempts:number; plan?:CodingPlan; checkpoint?:Record<string,unknown>; summary?:string; lastError?:string; retryAt?:string; }
export type TaskPatch = Partial<Pick<CodingTask,"status"|"plan"|"checkpoint"|"summary"|"lastError"|"attempts"|"retryAt">>;
export interface TaskStorePort { list():Promise<CodingTask[]>; get(id:string):Promise<CodingTask|undefined>; create(task:CodingTask):Promise<CodingTask>; update(id:string,patch:TaskPatch):Promise<CodingTask|undefined>; }
/** Local single-process JSON store retained as a development fallback. */
export class TaskStore implements TaskStorePort {
 private writeQueue:Promise<void>=Promise.resolve();
 constructor(private readonly filePath:string){}
 private async readAll():Promise<CodingTask[]> { try { const parsed:unknown=JSON.parse(await readFile(this.filePath,"utf8")); if(!Array.isArray(parsed)) throw new Error("Task store is not a JSON array"); return parsed as CodingTask[]; } catch(error) { if((error as NodeJS.ErrnoException).code==="ENOENT") return []; throw error; } }
 private async writeAll(tasks:CodingTask[]):Promise<void>{ await mkdir(dirname(this.filePath),{recursive:true}); const tempPath=`${this.filePath}.tmp`; await writeFile(tempPath,JSON.stringify(tasks,null,2),{encoding:"utf8",mode:0o600}); await rename(tempPath,this.filePath); }
 private async serialWrite<T>(operation:()=>Promise<T>):Promise<T>{ const previous=this.writeQueue; let release!:()=>void; this.writeQueue=new Promise<void>(resolve=>{release=resolve;}); await previous; try{return await operation();}finally{release();} }
 async list():Promise<CodingTask[]>{return (await this.readAll()).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
 async get(id:string):Promise<CodingTask|undefined>{return (await this.readAll()).find(task=>task.id===id);}
 async create(task:CodingTask):Promise<CodingTask>{return this.serialWrite(async()=>{const tasks=await this.readAll();tasks.push(task);await this.writeAll(tasks);return task;});}
 async update(id:string,patch:TaskPatch):Promise<CodingTask|undefined>{return this.serialWrite(async()=>{const tasks=await this.readAll();const index=tasks.findIndex(task=>task.id===id);if(index<0)return undefined;const updated:CodingTask={...tasks[index],...patch,updatedAt:new Date().toISOString()};tasks[index]=updated;await this.writeAll(tasks);return updated;});}
}
