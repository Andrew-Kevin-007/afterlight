// Public observations from drill/live-account.mjs on Stellar Testnet.
// Grants are signed locally. Ledger links refer only to included transactions.
export const accountRun = {
  "format": "afterlight-account-v1",
  "network": "Test SDF Network ; September 2015",
  "owner": "GBOCPFUUFHAZZHOOAEQKQGZCDVBPHZ47JGP7HRJVQ772OYKGAXG7RT22",
  "to": "GD4JENFTVQHUZT4TIAIYRYQAY2Z2ERH75EI4EIFMQPF7SAN2M6GNOXPE",
  "contract": "CBADTYLUZLCO22W4ZETQGTZERLNAOQSOVXR2LVEDVUAM5UCDTBCEZRW7",
  "asset": "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  "expires": 6394878,
  "exitHash": "40eee764de25f6108412c0a9a424e56353b8d5500c8e4333f7f2ece468c240e6",
  "complete": true,
  "transactions": [
    {
      "step": "Create disposable accounts",
      "result": "success",
      "hash": "18b23f3321bf99f0564632373c76946d041acc8f53cacd6360f2146810e5f4fb",
      "ledger": 6384878,
      "feeStroops": "400"
    },
    {
      "step": "Set the shared limit",
      "result": "success",
      "hash": "dc172168316def533bddf06f3e3f74e43e46cc18415453dfcb3aafc1777a1e54",
      "ledger": 6384879,
      "outcome": "AAAAEgAAAAFAOeF0ysTtatzJJwNPJIraB0JOreOl1IOtAM7QQ5hETAAAAAEAAAAAAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQAAAAAAAAAEAAAADwAAAAdhcHByb3ZlAAAAABIAAAAAAAAAAFwnlpQpwZydzgEgqBsiHULz559Jn/PFNYf/p2FGBc34AAAAEgAAAAFAOeF0ysTtatzJJwNPJIraB0JOreOl1IOtAM7QQ5hETAAAAA4AAAAGbmF0aXZlAAAAAAAQAAAAAQAAAAIAAAAKf////////////////////wAAAAMAYZP+"
    },
    {
      "step": "Disable the original key",
      "result": "success",
      "hash": "e2f67d6fe7a1c1ce18d8767e74cee2ffceb424d96eb3f2a601b5ee5e4d2eb1be",
      "ledger": 6384881,
      "feeStroops": "100"
    },
    {
      "step": "Try the disabled original key",
      "result": "rejected at submission",
      "attemptedHash": "7967d500b6184080102070d1b174babdf1a6cf4fa70e17e5c4c6018eebd870b3",
      "code": "tx_bad_auth"
    },
    {
      "step": "Daily key paid 10 XLM",
      "result": "success",
      "hash": "e29350a4b6c47622b287e0f4d8fab28f5b79e79ac2a17f149d4b4f43b13bef39",
      "ledger": 6384883,
      "outcome": "AAAAAQAAAAIAAAAAAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQAAAAAAAAAEAAAADwAAAAh0cmFuc2ZlcgAAABIAAAAAAAAAAFwnlpQpwZydzgEgqBsiHULz559Jn/PFNYf/p2FGBc34AAAAEgAAAAAAAAAA+JI0s6wPTM+TQBGI4gDGs6JE/+kRwiCsg8v5AbpnjNcAAAAOAAAABm5hdGl2ZQAAAAAACgAAAAAAAAAAAAAAAAX14QAAAAAAAAAAAUA54XTKxO1q3MknA08kitoHQk6t46XUg60AztBDmERMAAAAAQAAAAAAAAADAAAADwAAAARwYWlkAAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAABIAAAAAAAAAAPiSNLOsD0zPk0ARiOIAxrOiRP/pEcIgrIPL+QG6Z4zXAAAAEQAAAAEAAAABAAAADwAAAAZhbW91bnQAAAAAAAoAAAAAAAAAAAAAAAAF9eEA"
    },
    {
      "step": "Key 1 of 1,000 paid 1 XLM",
      "result": "success",
      "hash": "eb526b884e5379f11474ceb18a540c0b90e716f00da9c877b8e791c513199b54",
      "ledger": 6384885,
      "outcome": "AAAAAQAAAAIAAAAAAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQAAAAAAAAAEAAAADwAAAAh0cmFuc2ZlcgAAABIAAAAAAAAAAFwnlpQpwZydzgEgqBsiHULz559Jn/PFNYf/p2FGBc34AAAAEgAAAAAAAAAA+JI0s6wPTM+TQBGI4gDGs6JE/+kRwiCsg8v5AbpnjNcAAAAOAAAABm5hdGl2ZQAAAAAACgAAAAAAAAAAAAAAAACYloAAAAAAAAAAAUA54XTKxO1q3MknA08kitoHQk6t46XUg60AztBDmERMAAAAAQAAAAAAAAADAAAADwAAAARwYWlkAAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAABIAAAAAAAAAAPiSNLOsD0zPk0ARiOIAxrOiRP/pEcIgrIPL+QG6Z4zXAAAAEQAAAAEAAAACAAAADwAAAAZhbW91bnQAAAAAAAoAAAAAAAAAAAAAAAAAmJaAAAAADwAAAApwZXJtaXNzaW9uAAAAAAANAAAAIGrY87gnYI/uYQ0h66bRQjFLUrOhzLytzBfihB9swWNf"
    },
    {
      "step": "Queue 300 XLM",
      "result": "success",
      "hash": "f0d9aca803f0b050e168774e2262bc9873db448996880031faf063c511b223c6",
      "ledger": 6384887,
      "outcome": "AAAAAwAAAAAAAAABAAAAAAAAAAFAOeF0ysTtatzJJwNPJIraB0JOreOl1IOtAM7QQ5hETAAAAAEAAAAAAAAAAwAAAA8AAAAHd2FpdGluZwAAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAEgAAAAAAAAAA+JI0s6wPTM+TQBGI4gDGs6JE/+kRwiCsg8v5AbpnjNcAAAARAAAAAQAAAAQAAAAPAAAABmFtb3VudAAAAAAACgAAAAAAAAAAAAAAALLQXgAAAAAPAAAAAmlkAAAAAAADAAAAAAAAAA8AAAAMcmVhZHlfbGVkZ2VyAAAAAwBhbP0AAAAPAAAACnJlYWR5X3RpbWUAAAAAAAUAAAAAayqC+A=="
    },
    {
      "step": "Recover with one proof",
      "feeStroops": "457370392",
      "proofBytes": 96957,
      "writable": 1,
      "result": "success",
      "hash": "53a5bab3195e11e8afbf17fcc7760b2b7cecefa68a30f740c163774aae9596b1",
      "ledger": 6384890,
      "outcome": "AAAABQAAAABrKoMHAAAAAQAAAAAAAAABQDnhdMrE7WrcyScDTySK2gdCTq3jpdSDrQDO0EOYREwAAAABAAAAAAAAAAEAAAAPAAAACnJlY292ZXJpbmcAAAAAABEAAAABAAAABAAAAA8AAAAFZXBvY2gAAAAAAAADAAAAAQAAAA8AAAAIa2V5X2hhc2gAAAANAAAAIA7CM4iffABZlWKPzGiL4JmIpbVJytut2V30oHodEkEXAAAADwAAAAxyZWFkeV9sZWRnZXIAAAADAGFtAAAAAA8AAAAKcmVhZHlfdGltZQAAAAAABQAAAABrKoMH"
    },
    {
      "step": "Activate replacement key",
      "result": "success",
      "hash": "216e4ccb58d93e347423c8c88864b788447289acb6d3870d7c6c05d6858325ce",
      "ledger": 6384903,
      "outcome": "AAAAAQAAAAEAAAAAAAAAAUA54XTKxO1q3MknA08kitoHQk6t46XUg60AztBDmERMAAAAAQAAAAAAAAABAAAADwAAAAlyZWNvdmVyZWQAAAAAAAARAAAAAQAAAAEAAAAPAAAABWVwb2NoAAAAAAAAAwAAAAE="
    },
    {
      "step": "Old daily key refused",
      "result": "failed on ledger",
      "hash": "79eba1e4664af44ee36726abac5f75b3c83442301fec99a70278fb9186774b1e",
      "ledger": 6384904
    },
    {
      "step": "Unused key 1,000 refused",
      "result": "failed on ledger",
      "hash": "831ef6f244ce9bbf6e58cc4ced0dccbca6fe547e932a6a0d8cde759d03728c81",
      "ledger": 6384905
    },
    {
      "step": "Replacement key paid 1 XLM",
      "result": "success",
      "hash": "04c764c0f5d48a92e220d35df695611d3f0de46a63fbc3853b3d2a6f510938c6",
      "ledger": 6384906,
      "outcome": "AAAAAQAAAAIAAAAAAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAAQAAAAAAAAAEAAAADwAAAAh0cmFuc2ZlcgAAABIAAAAAAAAAAFwnlpQpwZydzgEgqBsiHULz559Jn/PFNYf/p2FGBc34AAAAEgAAAAAAAAAA+JI0s6wPTM+TQBGI4gDGs6JE/+kRwiCsg8v5AbpnjNcAAAAOAAAABm5hdGl2ZQAAAAAACgAAAAAAAAAAAAAAAACYloAAAAAAAAAAAUA54XTKxO1q3MknA08kitoHQk6t46XUg60AztBDmERMAAAAAQAAAAAAAAADAAAADwAAAARwYWlkAAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAABIAAAAAAAAAAPiSNLOsD0zPk0ARiOIAxrOiRP/pEcIgrIPL+QG6Z4zXAAAAEQAAAAEAAAABAAAADwAAAAZhbW91bnQAAAAAAAoAAAAAAAAAAAAAAAAAmJaA"
    }
  ],
  "snapshots": [
    {
      "action": "start",
      "next": "pay",
      "ledger": 6384881,
      "time": "1797948062",
      "epoch": 0,
      "atRisk": "1000000000",
      "left": "1000000000",
      "waiting": "0",
      "ready": "0",
      "daily": "1000000000",
      "balance": "10000000000",
      "settled": "0",
      "issued": 0,
      "active": 0,
      "recovery": "On"
    },
    {
      "action": "pay",
      "next": "grant",
      "ledger": 6384883,
      "time": "1797948072",
      "epoch": 0,
      "atRisk": "900000000",
      "left": "900000000",
      "waiting": "0",
      "ready": "0",
      "daily": "1000000000",
      "balance": "9900000000",
      "settled": "100000000",
      "issued": 0,
      "active": 0,
      "recovery": "On"
    },
    {
      "action": "grant",
      "next": "spend",
      "ledger": 6384883,
      "time": "1797948072",
      "epoch": 0,
      "atRisk": "900000000",
      "left": "900000000",
      "waiting": "0",
      "ready": "0",
      "daily": "1000000000",
      "balance": "9900000000",
      "settled": "100000000",
      "issued": 1000,
      "active": 1000,
      "recovery": "On"
    },
    {
      "action": "spend",
      "next": "queue",
      "ledger": 6384885,
      "time": "1797948082",
      "epoch": 0,
      "atRisk": "890000000",
      "left": "890000000",
      "waiting": "0",
      "ready": "0",
      "daily": "1000000000",
      "balance": "9890000000",
      "settled": "110000000",
      "issued": 1000,
      "active": 1000,
      "recovery": "On"
    },
    {
      "action": "queue",
      "next": "recover",
      "ledger": 6384887,
      "time": "1797948092",
      "epoch": 0,
      "atRisk": "890000000",
      "left": "890000000",
      "waiting": "3000000000",
      "ready": "0",
      "daily": "1000000000",
      "balance": "9890000000",
      "settled": "110000000",
      "issued": 1000,
      "active": 1000,
      "releaseAt": "1797948152",
      "recovery": "On"
    },
    {
      "action": "recover",
      "next": "finish",
      "ledger": 6384890,
      "time": "1797948107",
      "epoch": 1,
      "atRisk": "0",
      "left": "890000000",
      "waiting": "0",
      "ready": "0",
      "daily": "1000000000",
      "balance": "9890000000",
      "settled": "110000000",
      "issued": 1000,
      "active": 0,
      "recoveryAt": "1797948167",
      "recovery": "Pending"
    },
    {
      "action": "finish",
      "next": "retry",
      "ledger": 6384903,
      "time": "1797948172",
      "epoch": 1,
      "atRisk": "890000000",
      "left": "890000000",
      "waiting": "0",
      "ready": "0",
      "daily": "1000000000",
      "balance": "9890000000",
      "settled": "110000000",
      "issued": 1000,
      "active": 0,
      "recovery": "On"
    },
    {
      "action": "retry",
      "next": "restore",
      "ledger": 6384905,
      "time": "1797948182",
      "epoch": 1,
      "atRisk": "890000000",
      "left": "890000000",
      "waiting": "0",
      "ready": "0",
      "daily": "1000000000",
      "balance": "9890000000",
      "settled": "110000000",
      "issued": 1000,
      "active": 0,
      "recovery": "On"
    },
    {
      "action": "restore",
      "next": "done",
      "ledger": 6384906,
      "time": "1797948187",
      "epoch": 1,
      "atRisk": "880000000",
      "left": "880000000",
      "waiting": "0",
      "ready": "0",
      "daily": "1000000000",
      "balance": "9880000000",
      "settled": "120000000",
      "issued": 1000,
      "active": 0,
      "recovery": "On"
    }
  ]
};
