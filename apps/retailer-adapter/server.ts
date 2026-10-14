import Fastify from 'fastify';
import {timingSafeEqual} from 'node:crypto';
import type {Pool} from 'pg';
import {z,ZodError} from 'zod';
import {catalogSnapshots,type AdapterConfig} from './catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {boundHttpWork} from '../../packages/contracts/admission.ts';

export function retailerAdapter(options:AdapterConfig & {pool:Pool;token:string;now?:()=>number}){
  const {pool,token,now,...config}=options;
  z.string().min(32).max(512).regex(/^\S+$/).parse(token);
  const snapshot=catalogSnapshots(pool,config,now),expected=Buffer.from('Bearer '+token);
  const app=Fastify({logger:false,bodyLimit:4096,requestTimeout:10000,trustProxy:false});
  app.setErrorHandler((error,_request,reply)=>reply.code(error instanceof AppError?error.status:error instanceof ZodError?400:502)
    .send({error:error instanceof AppError?error.code:error instanceof ZodError?'invalid_input':'catalog_source_unavailable'}));
  boundHttpWork(app,()=>true);
  app.addHook('onRequest',async(request,reply)=>{
    reply.header('cache-control','no-store').header('x-content-type-options','nosniff');
    const actual=Buffer.from(request.headers.authorization??'');
    if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw new AppError('unauthorized',401);
  });
  app.get('/catalog/snapshot',async request=>{
    const {cursor}=z.object({cursor:z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional()}).strict().parse(request.query);
    return snapshot(cursor);
  });
  return app;
}
