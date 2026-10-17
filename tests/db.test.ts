import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import {database} from '../apps/api/db.ts';
import {localPostgres} from '../scripts/local-postgres.ts';

test('database end waits for real client end events before the cluster can stop', {timeout:120000}, async t => {
  const pg=await localPostgres();
  t.after(()=>pg.postgres.stop());
  for(const callback of [false,true])await t.test(callback?'callback end drains sockets':'promise end drains sockets',async()=>{
    const pool=database(pg.databaseUrl),client=await pool.connect();
    let closed=false;const closedEvent=once(client,'end').then(()=>{closed=true;});
    try{
      await client.query('SELECT 1');client.release();
      if(callback)await new Promise<void>(resolve=>pool.end(resolve));else await pool.end();
      assert(closed,'pool.end must not resolve before its client end event');
    }finally{await closedEvent;}
  });
});

test('database end drains a borrowed client after release', {timeout:120000}, async t => {
  const pg=await localPostgres(),pool=database(pg.databaseUrl);
  t.after(()=>pg.postgres.stop());
  const client=await pool.connect();let closed=false;const closedEvent=once(client,'end').then(()=>{closed=true;});
  const ending=pool.end();let resolved=false;void ending.then(()=>{resolved=true;});
  await Promise.resolve();assert(!resolved,'borrowed client must hold pool shutdown');client.release();
  try{await ending;assert(closed,'released client must finish closing before end resolves');}finally{await closedEvent;}
});

test('database preserves unexpected idle backend termination as a pool error', {timeout:120000}, async t => {
  const pg=await localPostgres(),admin=database(pg.adminUrl);
  t.after(async()=>{await admin.end();await pg.postgres.stop();});
  const interrupted=database(pg.databaseUrl);
  try{
    const pid=(await interrupted.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const failure=once(interrupted,'error');
    assert.equal((await admin.query('SELECT pg_terminate_backend($1) AS killed',[pid])).rows[0].killed,true);
    const [error]=await failure;assert.equal(error.code,'57P01');assert.match(error.message,/terminating connection due to administrator command/);
  }finally{await interrupted.end();}
});

test('database retains empty-pool shutdown and repeated-end failures in both APIs', async()=>{
  const pool=database('postgres://localhost/unused');await pool.end();
  await assert.rejects(pool.end(),/Called end on pool more than once/);
  await new Promise<void>(resolve=>pool.end((error?:Error)=>{assert.match(error?.message??'',/Called end on pool more than once/);resolve();}));
});
