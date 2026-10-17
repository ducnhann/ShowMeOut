// Diagnostic wire barrier: no payload/configuration logging, no sleeps or ignored errors.
import assert from 'node:assert/strict';
import {createServer,connect} from 'node:net';
import {once} from 'node:events';
import {mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {localPostgres} from '../../scripts/local-postgres.ts';
import {database as corrected} from '../../apps/api/db.ts';
await mkdir('.cache/ci1',{recursive:true});
await writeFile('.cache/ci1/original-db.ts',execFileSync('git',['show','65fc055aad40a4f6f4e36e6920e641e042026ef7:apps/api/db.ts']));
const {database:original}=await import('../../.cache/ci1/original-db.ts');
for(const [label,database] of [['original',original],['corrected',corrected]] as const){
  const pg=await localPostgres(),admin=corrected(pg.adminUrl);let hold=false,observed!:()=>void;
  const terminateHeld=new Promise<void>(resolve=>{observed=resolve;}),sockets=new Set<any>();
  const proxy=createServer({allowHalfOpen:true},incoming=>{
    const upstream=connect({host:'127.0.0.1',port:Number(new URL(pg.databaseUrl).port)});sockets.add(incoming);sockets.add(upstream);
    incoming.on('data',chunk=>{if(!hold)upstream.write(chunk);});
    incoming.on('end',()=>{if(hold)observed();else upstream.end();});
    upstream.pipe(incoming);
  });
  await new Promise<void>(resolve=>proxy.listen(0,'127.0.0.1',resolve));const address=proxy.address();assert(address&&typeof address!=='string');
  const url=new URL(pg.databaseUrl);url.port=String(address.port);const pool=database(url.href);
  try{
    const client=await pool.connect();let clientEnded=false;const clientClosed=new Promise<void>(resolve=>client.once('end',()=>{clientEnded=true;resolve();}));
    const pid=(await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;client.release();
    hold=true;let endResolved=false;const ending=pool.end().then(()=>{endResolved=true;});
    await terminateHeld;const returnedWhileSocketOpen=endResolved&&!clientEnded;
    assert.equal(returnedWhileSocketOpen,label==='original');
    const errorEvent=once(pool,'error');await admin.query('SELECT pg_terminate_backend($1)',[pid]);
    const [error]=await errorEvent;assert.equal(error.code,'57P01');assert.match(error.message,/terminating connection due to administrator command/);
    await ending;await clientClosed;assert(clientEnded);
    console.log(JSON.stringify({case:label,endResolvedBeforeHeldTerminateDelivered:returnedWhileSocketOpen,adminTerminationError:error.code,unexpectedErrorStillEmitted:true,clientClosedBeforeFixtureCleanup:clientEnded}));
  }finally{for(const socket of sockets)socket.destroy();await new Promise<void>(resolve=>proxy.close(()=>resolve()));await admin.end();await pg.postgres.stop();}
}
