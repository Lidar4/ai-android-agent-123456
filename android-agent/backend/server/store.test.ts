import assert from "node:assert/strict";
import test from "node:test";
import { SupabaseTaskStore } from "./supabase-task-store.js";
test("Supabase store refuses to start without server credentials",()=>{
 const old={url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SECRET_KEY,legacy:process.env.SUPABASE_SERVICE_ROLE_KEY};
 delete process.env.SUPABASE_URL;delete process.env.SUPABASE_SECRET_KEY;delete process.env.SUPABASE_SERVICE_ROLE_KEY;
 try{assert.throws(()=>SupabaseTaskStore.fromEnvironment(),/SUPABASE_URL and SUPABASE_SECRET_KEY/);}
 finally{if(old.url===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=old.url;if(old.key===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=old.key;if(old.legacy===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=old.legacy;}
});
