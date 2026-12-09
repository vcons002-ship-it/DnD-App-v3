import {afterEach,expect,it,vi} from 'vitest';
import express from 'express';
import {createServer,type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {config} from './config.js';
import {createApiRouter} from './routes.js';
import type {IOServer} from './connections.js';
import {createSession,createMonsterTemplate} from './sessions.js';

const queue=vi.hoisted(()=>({
  snapshot:vi.fn<()=>{jobs:Array<{id:string;artBrief?:string;sourceMonsterId?:string;state?:string}>}>(()=>({jobs:[{id:'review',artBrief:'Chainmail'}]})),
  enqueue:vi.fn(),
  approveArt:vi.fn(()=>false),regenerateArt:vi.fn(()=>false),cancel:vi.fn(()=>false),
}));
vi.mock('./assets/production.js',()=>({assetQueue:()=>queue}));
let server:Server|undefined;
afterEach(async()=>{queue.snapshot.mockReset();queue.enqueue.mockReset();queue.approveArt.mockReset().mockReturnValue(false);queue.regenerateArt.mockReset().mockReturnValue(false);if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));server=undefined;});
it('requires DM authentication and exact current-image approval; validates regeneration actions and notes',async()=>{
  const app=express();app.use(express.json());app.use('/api',createApiRouter({to:()=>({emit:vi.fn()})} as unknown as IOServer));
  server=createServer(app);await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));
  const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assets/jobs/review/art`;
  const headers={'Content-Type':'application/json','x-dm-passphrase':config.dmPassphrase};
  expect((await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'approve',sha256:'test'})})).status).toBe(403);
  expect(queue.approveArt).not.toHaveBeenCalled();
  expect((await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'approve',sha256:'stale'})})).status).toBe(409);
  queue.approveArt.mockReturnValue(true);
  expect((await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'approve',sha256:'current'})})).status).toBe(200);
  expect(queue.approveArt).toHaveBeenLastCalledWith('review','current');
  expect((await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'regenerate',notes:42})})).status).toBe(400);
  expect(queue.regenerateArt).not.toHaveBeenCalled();
  queue.regenerateArt.mockReturnValue(true);
  expect((await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'regenerate',notes:'Brown hair'})})).status).toBe(400);
  expect(queue.regenerateArt).not.toHaveBeenCalled();
  expect((await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'regenerate',notes:'Brown hair',expectedRevision:1})})).status).toBe(200);
  expect(queue.regenerateArt).toHaveBeenCalledWith('review','Chainmail\nRevised appearance: Brown hair',true,undefined,{view:undefined,expectedRevision:1});
  expect((await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'regenerate',view:'upside-down'})})).status).toBe(400);
  expect((await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'cancel'})})).status).toBe(403);
  queue.cancel.mockReturnValue(true);
  expect((await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'cancel'})})).status).toBe(200);
  expect(queue.cancel).toHaveBeenCalledWith('review');
});

it('returns an existing custom job for a replay even after the worker has finished',async()=>{
  const app=express();app.use(express.json());app.use('/api',createApiRouter({to:()=>({emit:vi.fn()})} as unknown as IOServer));
  server=createServer(app);await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));
  const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assets/queue`;
  const headers={'Content-Type':'application/json','x-dm-passphrase':config.dmPassphrase};
  const monster=createMonsterTemplate(createSession().id,{name:'Duplicate click specimen',maxHp:20});
  const first={id:'first-craft',sourceMonsterId:monster.id,state:'failed'};
  const post=(expectedJobId:string|null)=>fetch(url,{method:'POST',headers,body:JSON.stringify({monsterId:monster.id,newModel:true,expectedJobId})});
  queue.snapshot.mockReturnValue({jobs:[]});
  queue.enqueue.mockReturnValue(first);
  expect(await (await post(null)).json()).toEqual({job:first});
  queue.snapshot.mockReturnValue({jobs:[first]});
  expect(await (await post(null)).json()).toEqual({job:first});
  expect(queue.enqueue).toHaveBeenCalledTimes(1);
  const second={...first,id:'second-craft',state:'queued'};
  queue.enqueue.mockReturnValue(second);
  expect(await (await post(first.id)).json()).toEqual({job:second});
  expect(queue.enqueue).toHaveBeenCalledTimes(2);
});
