import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {meter} from '../../web/agent-meter.mjs';
export {quote,purchase} from '../../web/agent-meter.mjs';

export async function serve(identity,read){
  const access='Bearer '+randomUUID();
  const request=meter(identity,read);
  const server=createServer(async(req,res)=>{
    const send=({status,body})=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify(body));
    };
    const route=/^\/v1\/reports\/([01])$/.exec(req.url);
    if(!route||req.method!=='GET'||req.headers.authorization!==access)
      return send({status:404,body:{error:'Unavailable'}});
    send(await request(Number(route[1])));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  return {
    async request(row){
      const response=await fetch(base+'/v1/reports/'+row,{headers:{authorization:access},
        redirect:'error',signal:AbortSignal.timeout(60000)});
      return {status:response.status,body:await response.json()};
    },
    close:()=>new Promise(resolve=>server.close(resolve)),
  };
}
