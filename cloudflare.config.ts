export default {
  worker:{
    name:'afterlight-stellar',
    entrypoint:'./service/worker.mjs',
    compatibilityDate:'2026-06-01',
    assets:{runWorkerFirst:['/api/*','/console-tour*','/afterlight-payroll.webm','/afterlight-incident.webm','/freeze.webm','/freeze-phone.webm','/access.webm','/access-phone.webm']},
    env:{ASSETS:{type:'assets'},DB:{type:'d1',id:'c18ca35c-041e-4e51-8bdf-391df3e29756'}}
  }
};
