'use strict';
async function sendGatewayNotification(recipient, request=globalThis.fetch){
  const response=await request('http://127.0.0.1:2525/api/email/send', {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({to:[recipient],subject:'DPCIST: New contact message',text:'A new message was submitted through the DPCIST website. Sign in to the admin portal to read it.'}),signal:AbortSignal.timeout(30000)});
  const result=await response.json();
  if(!response.ok||!result.success||!result.messageId)throw Error('Email gateway rejected notification');
}
module.exports={sendGatewayNotification};
