import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenAPIHono } from '@hono/zod-openapi';
Object.assign(process.env, {CONVEX_URL:'http://localhost:3210',CONVEX_AUTH_SECRET:'x'.repeat(32),R2_ENDPOINT:'http://localhost:9000',R2_BUCKET:'test',R2_ACCESS_KEY_ID:'test',R2_SECRET_ACCESS_KEY:'test',JWT_ISSUER:'http://localhost',JWT_AUDIENCE:'test',JWT_PRIVATE_KEY_PEM:'test',JWT_PUBLIC_KEY_PEM:'test',WEB_ORIGIN:'http://localhost:5174'});
test('manual catalog HTTP route bounds explicit selection and forwards session, never backfills', async () => {
  const {registerInventoryRoutes} = await import('../src/routes/inventory');
  const app = new OpenAPIHono<any>();
  app.use('*', async (c,next)=>{c.set('accessToken','staff-token');await next();});
  let calls=0;
  registerInventoryRoutes(app, async(token,args)=>{calls++;assert.equal(token,'staff-token');assert.equal(args.action,'link');return {id:args.itemId};});
  const body={itemId:'item',expectedRevision:0,action:'link',gameId:'pokemon',cardId:'card',catalogueVersion:'1',language:'ja'};
  const post=(value:unknown)=>app.request('/stock/catalog-link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
  assert.equal((await post(body)).status,200);
  for(const invalid of [{...body,expectedRevision:-1},{...body,gameId:undefined},{...body,cardId:'x'.repeat(701)},{...body,action:'unlink'},{...body,quantity:8},{...body,expectedRevision:undefined}]) assert.equal((await post(invalid)).status,400);
  assert.equal((await app.request('/stock/catalog-link',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'})).status,400);
  assert.equal(calls,1);
});
test('manual catalog route returns conflict code without leaking backend details',async()=>{
  const {registerInventoryRoutes}=await import('../src/routes/inventory');
  const app=new OpenAPIHono<any>();app.use('*',async(c,next)=>{c.set('accessToken','staff-token');await next();});
  registerInventoryRoutes(app,async()=>{throw Error('Request details secret CATALOG_LINK_MISMATCH stack');});
  const result=await app.request('/stock/catalog-link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({itemId:'item',expectedRevision:1,action:'unlink'})});
  assert.equal(result.status,409);assert.deepEqual(await result.json(),{error:'CATALOG_LINK_MISMATCH'});
});
