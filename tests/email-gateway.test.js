'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {sendGatewayNotification}=require('../email-gateway');
test('uses the hosting gateway without visitor information or sender spoofing',async()=>{let payload;await sendGatewayNotification('admin@example.test',async (url,options)=>{assert.equal(url,'http://127.0.0.1:2525/api/email/send');payload=JSON.parse(options.body);return {ok:true,json:async()=>({success:true,messageId:'test'})}});assert.deepEqual(payload.to,['admin@example.test']);assert.equal(payload.from,undefined);assert.match(payload.text,/admin portal/)});
test('rejects gateway failures',async()=>{await assert.rejects(sendGatewayNotification('admin@example.test',async()=>({ok:false,json:async()=>({success:false})})));});
